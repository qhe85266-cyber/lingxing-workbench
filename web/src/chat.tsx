import { useEffect, useState } from "react";
import { api, setCurrentUser, type Card, type Fact, type TaskView } from "./api";
import { useApp } from "./context";
import { Face } from "./icons";

export function Chat({ id }: { id: string }) {
  const { boot, toast, reload, go } = useApp();
  const [data, setData] = useState<TaskView | null>(null);
  const [factOpen, setFactOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reason, setReason] = useState("fact_error");
  const [note, setNote] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [revise, setRevise] = useState("");
  const [rewriteAt, setRewriteAt] = useState<number | null>(null);
  const [rewriteText, setRewriteText] = useState("");
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [overlayText, setOverlayText] = useState("30W Fast Charging");
  const [text, setText] = useState("");
  const [designOn, setDesignOn] = useState(false);
  const [spaceOpen, setSpaceOpen] = useState(false);

  async function load() {
    const next = await api.task(id);
    setData(next);
    return next;
  }

  useEffect(() => {
    let live = true;
    const tick = async () => {
      try {
        const next = await api.task(id);
        if (live) setData(next);
      } catch (error) {
        if (live) toast(error instanceof Error ? error.message : "加载失败");
      }
    };
    tick();
    const timer = window.setInterval(tick, 800);
    const beat = window.setInterval(() => {
      api.activity(id).catch(() => undefined);
    }, 15000);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.clearInterval(beat);
    };
  }, [id]);

  async function act(work: () => Promise<TaskView>, ok?: string) {
    try {
      const next = await work();
      setData(next);
      if (ok) toast(ok);
      reload();
    } catch (error) {
      toast(error instanceof Error ? error.message : "没有完成");
    }
  }

  if (!data) return <div className="page">正在打开这套内容…</div>;
  const { task, cards, messages, facts } = data;
  const visible = cards.filter((card) => card.status !== "superseded");
  const me = boot.me;
  const editable = task.status === "ready_to_edit";

  async function onSend() {
    const value = text.trim();
    if (!value && !designOn) {
      toast("先写一句要交给专家的话");
      return;
    }
    if (task.status === "generating") {
      toast("正在生成，这一步还不能发送");
      return;
    }
    if (task.status === "awaiting_facts" || task.status === "draft") {
      setFactOpen(true);
      toast("先在校验单里确认冲突，再开始生成");
      return;
    }
    if (!editable) {
      try {
        const view = await api.createTask({
          text: value || "继续做一套美国站 Listing",
          sku: "VL-PB10K",
          task_type: "new_listing",
          expert_ids: ["fact", "copy", "design", "review"],
        });
        setText("");
        await reload();
        go(`/c/${view.task.id}`);
      } catch (error) {
        toast(error instanceof Error ? error.message : "没有创建成功");
      }
      return;
    }
    if (designOn || value.includes("换背景") || value.startsWith("/换背景")) {
      await act(() => api.partial(id, { action: "change_bg", target: "scene" }));
    } else if (value.startsWith("/改文字") || value.startsWith("改文字")) {
      await act(() => api.partial(id, { action: "overlay", target: "scene", instruction: value.replace(/\/?改文字/, "").trim() || "30W Fast Charging" }));
    } else if (value.startsWith("/局部")) {
      await act(() => api.partial(id, { action: "inpaint", target: "scene" }));
    } else {
      await act(() => api.partial(id, { action: "rewrite", target: "bullet:3", instruction: value.replace("/重写", "").trim() }));
    }
    setText("");
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h2>{task.title}</h2>
          <span className="pill">{task.status_label}</span>
        </div>
        <div style={{ marginLeft: "auto", position: "relative" }}>
          <button className="ghost" onClick={() => setMenu((v) => !v)}>
            ···
          </button>
          {menu && (
            <div className="menu" style={{ right: 0 }}>
              <div style={{ padding: "8px 10px", fontSize: 13, lineHeight: 1.6 }}>
                编号 {task.id}
                <br />
                本次操作 {formatSeconds(task.active_seconds)}
                <br />
                模型费 ¥{task.model_cost.toFixed(2)}（含重试）
                <br />
                小改 {task.partial_edit_count} 次
                <br />
                {task.first_pass == null ? "提交审核后才计算首轮可用" : task.first_pass ? "计入首轮可用" : "不计入首轮可用"}
              </div>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(task.id);
                  toast("已复制任务编号");
                }}
              >
                复制任务编号
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="page chat-scroll">
        <div className="thread">
          {messages.map((message) => (
            <div className="bubble" key={message.id}>
              <div>{message.text}</div>
              <time>{clock(message.created_at)}</time>
            </div>
          ))}
          {visible.map((card) => (
            <CardView
              key={card.id}
              card={card}
              editable={editable}
              role={me.role}
              facts={facts}
              bullets={( [...cards].reverse().find((item) => item.type === "copy" && item.status === "ready")?.payload.bullets as { index: number; text: string; used_facts?: string[] }[]) || []}
              onFact={() => setFactOpen(true)}
              onRewrite={(index, current) => {
                setRewriteAt(index);
                setRewriteText(current);
              }}
              rewriteAt={rewriteAt}
              rewriteText={rewriteText}
              setRewriteText={setRewriteText}
              onRewriteSave={() =>
                act(() => api.partial(id, { action: "rewrite", target: `bullet:${rewriteAt}`, instruction: rewriteText }), "只重写了这一条").then(() => setRewriteAt(null))
              }
              onImage={(action) => {
                if (action === "overlay") setOverlayOpen(true);
                else act(() => api.partial(id, { action, target: "scene" }));
              }}
              onSubmit={() => act(() => api.submit(id), "已提交审核")}
              onPass={() => act(() => api.review(id, { action: "pass" }), "已通过")}
              onRevise={() => {
                const copy = [...cards].reverse().find((item) => item.type === "copy" && item.status === "ready");
                const bullets = (copy?.payload.bullets as { index: number; text: string }[]) || [];
                setRevise(bullets.find((item) => item.index === 3)?.text || bullets[0]?.text || "");
              }}
              revise={revise}
              setRevise={setRevise}
              onReviseSave={() => act(() => api.review(id, { action: "revise_pass", bullet_index: 3, text: revise }), "修改后通过").then(() => setRevise(""))}
              rejectOpen={rejectOpen}
              setRejectOpen={setRejectOpen}
              reason={reason}
              setReason={setReason}
              note={note}
              setNote={setNote}
              reasons={boot.reasons}
              onReject={() => act(() => api.review(id, { action: "reject", reason_code: reason, note }), "已驳回")}
              onFinalize={() => act(() => api.finalize(id), "已定稿")}
              onRevoke={() => act(() => api.revoke(id), "已撤回定稿，不再计入首轮可用")}
              onXlsx={async () => {
                try {
                  const blob = await api.exportXlsx(id);
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = `listing-${task.sku || "draft"}.xlsx`;
                  link.click();
                  URL.revokeObjectURL(url);
                  toast("已导出 Excel");
                  load();
                } catch (error) {
                  toast(error instanceof Error ? error.message : "导出失败");
                }
              }}
              onErp={() => act(() => api.exportErp(id).then(() => api.task(id)), "已推送到领星 ERP")}
              toast={toast}
            />
          ))}
          {["in_review", "approved", "finalized"].includes(task.status) && (
            <FactCheck
              facts={facts}
              bullets={( [...cards].reverse().find((item) => item.type === "copy" && item.status === "ready")?.payload.bullets as Bullet[]) || []}
              title=""
              hero={( [...cards].reverse().find((item) => item.type === "image" && item.status === "ready")?.payload.hero as { file_id?: string } | undefined)?.file_id}
              scene={( [...cards].reverse().find((item) => item.type === "image" && item.status === "ready")?.payload.scene as { file_id?: string } | undefined)?.file_id}
              overlay={( [...cards].reverse().find((item) => item.type === "image" && item.status === "ready")?.payload.scene as { overlay?: string } | undefined)?.overlay}
            />
          )}
        </div>
      </div>
      <div className="dock">
        <StepBar
          task={task}
          role={me.role}
          pending={data.pending_facts}
          rejectOpen={rejectOpen}
          reason={reason}
          note={note}
          reasons={boot.reasons}
          setReason={setReason}
          setNote={setNote}
          setRejectOpen={setRejectOpen}
          onFact={() => setFactOpen(true)}
          onGenerate={() => act(() => api.generate(id), "开始生成。完成后进入修改。")}
          onSubmit={() => act(() => api.submit(id), "已提交审核。下一步由林审通过或驳回。")}
          onBack={() => act(() => api.back(id), "已退回上一步")}
          onPass={() => act(() => api.review(id, { action: "pass" }), "已通过。下一步可以定稿。")}
          onReject={() => act(() => api.review(id, { action: "reject", reason_code: reason, note }), "已驳回，回到修改")}
          onFinalize={() => act(() => api.finalize(id), "已定稿。下一步可以导出或推送。")}
          onXlsx={async () => {
            try {
              const blob = await api.exportXlsx(id);
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = `listing-${task.sku || "draft"}.xlsx`;
              link.click();
              URL.revokeObjectURL(url);
              toast("已导出 Excel");
              load();
            } catch (error) {
              toast(error instanceof Error ? error.message : "导出失败");
            }
          }}
          onErp={() => act(() => api.exportErp(id).then(() => api.task(id)), "已推送到领星，草稿不会直接上架")}
          onLocalize={async () => {
            try {
              const view = await api.createTask({
                text: "把已定稿的内容按德国站本地化，不要直译。",
                task_type: "localize",
                source_task_id: id,
                expert_ids: ["fact", "local", "review"],
              });
              await reload();
              go(`/c/${view.task.id}`);
            } catch (error) {
              toast(error instanceof Error ? error.message : "还不能本地化");
            }
          }}
          onSwitchReviewer={() => {
            setCurrentUser("lin");
            reload();
            toast("已切换到林审，可以点通过或驳回");
          }}
        />
      <div className="chat-compose">
        <div className="composer">
          <div className="chips">
            {task.expert_ids.map((expertId) => (
              <span className="expert-chip" key={expertId}>
                <Face id={expertId} size={18} />
                {expertName(expertId)}
                <button type="button" aria-label="移除" onClick={() => toast(expertId === "fact" ? "资料没确认前，校验顾问会留在这套任务里" : "已从输入区拿开，本轮已交付的内容还在")}>×</button>
              </span>
            ))}
          </div>
          <textarea value={text} placeholder="告诉专家你的商品、目标和需要交付的内容..." onChange={(event) => setText(event.target.value)} />
          <div className="composer-bar">
            <button type="button" className="pill-btn" onClick={() => setFactOpen(true)}>商品参数</button>
            <div className="pop-anchor">
              <button type="button" className="pill-btn" onClick={() => setSpaceOpen((v) => !v)}>工作空间</button>
              {spaceOpen && (
                <div className="menu">
                  <button type="button" onClick={() => { setSpaceOpen(false); toast("当前空间：岚川 Voltline"); }}>岚川 Voltline</button>
                  <button type="button" onClick={() => { setSpaceOpen(false); go("/report"); }}>月度使用报告</button>
                </div>
              )}
            </div>
            <div className="bar-right">
              <button type="button" className="text-tool" onClick={() => go("/models")}>✦ Auto</button>
              <button type="button" className={designOn ? "text-tool on" : "text-tool"} onClick={() => setDesignOn((v) => !v)}>✦ 设计模式</button>
              <button className="send" type="button" onClick={onSend} aria-label="发送">↑</button>
            </div>
          </div>
        </div>
      </div>
      </div>
      {factOpen && (
        <FactModal
          task={task}
          facts={facts}
          pending={data.pending_facts}
          onClose={() => setFactOpen(false)}
          onConfirm={(name, choice, value) => act(() => api.confirm(id, name, choice, value))}
          onGenerate={() => act(() => api.generate(id), "开始生成").then(() => setFactOpen(false))}
        />
      )}
      {overlayOpen && (
        <div className="modal-back">
          <div className="modal">
            <h3>改文字</h3>
            <input value={overlayText} onChange={(event) => setOverlayText(event.target.value)} />
            <div className="modal-foot">
              <button className="quiet" onClick={() => setOverlayOpen(false)}>
                关闭
              </button>
              <button
                className="primary"
                onClick={() =>
                  act(() => api.partial(id, { action: "overlay", target: "scene", instruction: overlayText })).then(() => setOverlayOpen(false))
                }
              >
                贴上
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

type Bullet = { index: number; text: string; used_facts?: string[] };

function factGap(fact: Fact) {
  if (!fact.erp && !fact.spec) return "都没有";
  if (fact.erp && fact.spec && fact.erp !== fact.spec) return "不一致";
  return "无";
}

function factValue(fact: Fact) {
  if (fact.forbid || fact.name === "certification") return "空。禁止写进标题和五点";
  if (fact.erp && fact.spec && fact.erp !== fact.spec) {
    return `ERP ${fact.erp}，规格书 ${fact.spec}。采用 ${fact.acknowledged ? fact.value : "还没确认"}`;
  }
  return fact.value || fact.erp || fact.spec || "空";
}

function factUsage(fact: Fact, bullets: Bullet[]) {
  if (fact.forbid || fact.name === "certification") {
    const leaked = bullets.some((item) => /certified|FDA|认证/i.test(item.text));
    return leaked ? "文案写了认证，不能过" : "文案没有写认证";
  }
  const hit = bullets.filter((item) => (item.used_facts || []).includes(fact.name));
  if (!hit.length) return "文案没引用";
  const other = [fact.erp, fact.spec].find((item) => item && item !== fact.value);
  if (other && fact.value && hit.some((item) => item.text.includes(other) && !item.text.includes(fact.value))) {
    return `文案写成了 ${other}`;
  }
  return `用在第 ${hit.map((item) => item.index).join("、")} 条`;
}

function factMismatch(fact: Fact, bullets: Bullet[]) {
  const usage = factUsage(fact, bullets);
  return {
    value: factGap(fact) === "不一致",
    usage: usage.startsWith("文案写了") || usage.startsWith("文案写成了"),
  };
}

function FactLines(props: { facts: Fact[] }) {
  return (
    <div className="fact-lines">
      {props.facts.map((fact) => (
        <div className="fact-line" key={fact.name}>
          <b>{fact.label}</b>
          <span>{factValue(fact)}</span>
        </div>
      ))}
    </div>
  );
}

function FactCheck(props: { facts: Fact[]; bullets: Bullet[]; title: string; hero?: string; scene?: string; overlay?: string }) {
  const power = props.facts.find((fact) => fact.name === "power");
  const otherPower = [power?.erp, power?.spec].find((item) => item && item !== power?.value);
  const imageBad = Boolean(props.overlay && power?.value && otherPower && props.overlay.includes(otherPower) && !props.overlay.includes(power.value));
  return (
    <div className="check-sheet">
      {props.title && <h4>{props.title}</h4>}
      {(props.hero || props.scene) && (
        <div className="check-shots">
          {props.hero && (
            <figure>
              <img src={`/v1/files/${props.hero}?v=4`} alt="主图" />
              <figcaption>主图</figcaption>
            </figure>
          )}
          {props.scene && (
            <figure className={imageBad ? "bad" : ""}>
              <img src={`/v1/files/${props.scene}?v=4`} alt="场景图" />
              <figcaption>{imageBad ? `场景图贴字与确认功率不符` : "场景图"}</figcaption>
            </figure>
          )}
        </div>
      )}
      {props.facts.map((fact) => {
        const bad = factMismatch(fact, props.bullets);
        return (
          <div className={bad.value || bad.usage ? "check-line bad" : "check-line"} key={fact.name}>
            <b>{fact.label}</b>
            <span className={bad.value ? "bad" : ""}>{factValue(fact)}</span>
            <span className={bad.usage ? "bad" : ""}>{factUsage(fact, props.bullets)}</span>
          </div>
        );
      })}
    </div>
  );
}

function CardView(props: {
  card: Card;
  editable: boolean;
  role: string;
  facts: Fact[];
  bullets: Bullet[];
  onFact: () => void;
  onRewrite: (index: number, text: string) => void;
  rewriteAt: number | null;
  rewriteText: string;
  setRewriteText: (value: string) => void;
  onRewriteSave: () => void;
  onImage: (action: string) => void;
  onSubmit: () => void;
  onPass: () => void;
  onRevise: () => void;
  revise: string;
  setRevise: (value: string) => void;
  onReviseSave: () => void;
  rejectOpen: boolean;
  setRejectOpen: (value: boolean) => void;
  reason: string;
  setReason: (value: string) => void;
  note: string;
  setNote: (value: string) => void;
  reasons: { id: string; label: string }[];
  onReject: () => void;
  onFinalize: () => void;
  onRevoke: () => void;
  onXlsx: () => void;
  onErp: () => void;
  toast: (text: string) => void;
}) {
  const { card } = props;
  const payload = card.payload as Record<string, any>;
  return (
    <div>
      <div className="who">
        <Face id={card.expert_id} size={28} />
        <b>{card.expert_name}</b>
        <time>{clock(card.created_at)}</time>
      </div>
      <div className="doc">
        {card.status === "running" && <p>{payload.message || "正在处理"}</p>}
        {card.type === "error" && (
          <p className="status-wait">
            {payload.message}
          </p>
        )}
        {card.type === "fact" && card.status !== "running" && (
          <>
            <h3>商品参数</h3>
            <FactLines facts={props.facts} />
            <div className="row-actions">
              <button className="primary" onClick={props.onFact}>
                商品参数
              </button>
            </div>
          </>
        )}
        {card.type === "copy" && payload.title && (
          <>
            <h3>{payload.title}</h3>
            <button className="quiet" onClick={() => navigator.clipboard.writeText(payload.title).then(() => props.toast("已复制标题"))}>
              复制标题
            </button>
            {(payload.bullets || []).map((bullet: { index: number; text: string; used_facts: string[] }) => (
              <div key={bullet.index}>
                <div className="bullet">
                  <span>
                    {bullet.index}. {bullet.text}
                  </span>
                  {props.editable && props.role !== "designer" && props.role !== "reviewer" && props.role !== "owner" && (
                    <button className="rewrite-btn" type="button" onClick={() => props.onRewrite(bullet.index, bullet.text)}>
                      重写这条
                    </button>
                  )}
                </div>
                {props.rewriteAt === bullet.index && (
                  <div className="form">
                    <textarea value={props.rewriteText} onChange={(event) => props.setRewriteText(event.target.value)} />
                    <button className="primary" onClick={props.onRewriteSave}>
                      只重跑这一条
                    </button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}
        {card.type === "image" && payload.hero && (
          <>
            <div className="shots">
              <figure className="shot">
                <img src={`/v1/files/${payload.hero.file_id}?v=4`} alt="主图" />
                <figcaption>
                  <span>主图</span>
                  <a href={`/v1/files/${payload.hero.file_id}`} download>
                    下载
                  </a>
                </figcaption>
              </figure>
              <figure className="shot">
                <img src={`/v1/files/${payload.scene.file_id}?v=4`} alt="场景图" />
                <figcaption>
                  <span>场景图</span>
                  <a href={`/v1/files/${payload.scene.file_id}`} download>
                    下载
                  </a>
                </figcaption>
              </figure>
            </div>
            {props.editable && props.role !== "reviewer" && props.role !== "owner" && (
              <div className="row-actions">
                <button className="ghost" onClick={() => props.onImage("inpaint")}>
                  局部重绘
                </button>
                <button className="ghost" onClick={() => props.onImage("change_bg")}>
                  换背景
                </button>
                <button className="ghost" onClick={() => props.onImage("overlay")}>
                  改文字
                </button>
              </div>
            )}
          </>
        )}
        {card.type === "auto_review" && (
          <>
            <h3>{payload.passed ? "自动审核通过" : "自动审核未通过"}</h3>
            {props.editable && (props.role === "operator" || props.role === "implementer") && (
              <button className="primary" onClick={props.onSubmit}>
                提交审核
              </button>
            )}
          </>
        )}
        {card.type === "human_review" && (
          <>
            <h3>人工审核</h3>
            {payload.waiting && (props.role === "operator" || props.role === "reviewer" || props.role === "implementer") && (
              <div className="row-actions">
                <button className="primary" onClick={props.onPass}>
                  通过
                </button>
                <button className="ghost" onClick={props.onRevise}>
                  修改后通过
                </button>
                <button className="ghost" onClick={() => props.setRejectOpen(true)}>
                  驳回
                </button>
              </div>
            )}
            {props.revise && payload.waiting && (
              <div className="form">
                <textarea value={props.revise} onChange={(event) => props.setRevise(event.target.value)} />
                <button className="primary" onClick={props.onReviseSave}>
                  确认修改后通过
                </button>
              </div>
            )}
            {props.rejectOpen && (
              <ReasonPick
                reasons={props.reasons}
                reason={props.reason}
                note={props.note}
                setReason={props.setReason}
                setNote={props.setNote}
                onConfirm={props.onReject}
                onCancel={() => props.setRejectOpen(false)}
                confirm="提交驳回"
              />
            )}
            {payload.result === "reject" && (
              <p className="status-wait">
                已驳回：{payload.reason} {payload.note}
              </p>
            )}
            {payload.result === "pass" && <p>审核通过。</p>}
            {payload.result === "revise_pass" && <p>修改后通过。{payload.diff}</p>}
          </>
        )}
        {card.type === "finalize" && (
          <>
            <h3>{payload.locked ? "已定稿" : "等待定稿"}</h3>
            {payload.title && <p>{payload.title}</p>}
            {!payload.locked && (props.role === "operator" || props.role === "reviewer" || props.role === "implementer") && (
              <button className="primary" onClick={props.onFinalize}>
                确认定稿
              </button>
            )}
            {payload.locked && (props.role === "operator" || props.role === "reviewer" || props.role === "implementer") && (
              <div className="row-actions">
                <button className="primary" onClick={props.onXlsx}>
                  导出 Excel
                </button>
                <button className="ghost" onClick={props.onErp}>
                  推送到 ERP
                </button>
                <button className="quiet" onClick={props.onRevoke}>
                  撤回定稿
                </button>
              </div>
            )}
          </>
        )}
        {card.type === "sop" && (
          <>
            <h3>{payload.name}</h3>
          </>
        )}
      </div>
    </div>
  );
}

function FactModal(props: {
  task: TaskView["task"];
  facts: Fact[];
  pending: number;
  onClose: () => void;
  onConfirm: (name: string, choice: string, value?: string) => void;
  onGenerate: () => void;
}) {
  const [fills, setFills] = useState<Record<string, string>>({});
  return (
    <div className="modal-back" role="dialog" aria-label="商品事实校验单" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <h3>{props.task.sku}</h3>
        <table className="table">
          <thead>
            <tr>
              <th>字段</th>
              <th>ERP</th>
              <th>规格书</th>
              <th>缺失</th>
              <th>运营补全</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {props.facts.map((fact) => (
              <tr key={fact.name} className={factGap(fact) === "无" ? "" : "bad"}>
                <td>{fact.label}</td>
                <td>{fact.erp || "空"}</td>
                <td>{fact.spec || "空"}</td>
                <td>{factGap(fact)}</td>
                <td>
                  {!fact.erp && !fact.spec ? (
                    <div className="fill-cell">
                      <input
                        value={fills[fact.name] ?? ""}
                        placeholder={fact.forbid ? "不提及，可改成实际值" : "补上这一项"}
                        onChange={(event) => setFills({ ...fills, [fact.name]: event.target.value })}
                      />
                      <button type="button" className="primary" onClick={() => props.onConfirm(fact.name, "fill", fills[fact.name] || "")}>
                        写入
                      </button>
                    </div>
                  ) : fact.acknowledged ? (
                    fact.forbid ? "不提及" : fact.value || fact.erp || fact.spec
                  ) : (
                    "待选定"
                  )}
                </td>
                <td>
                  {fact.acknowledged ? (
                    <span className="muted">{fact.forbid ? "已确认不提及" : `已确认 ${fact.value}`}</span>
                  ) : fact.kind === "conflict" ? (
                    <div className="row-actions">
                      <button className="ghost" onClick={() => props.onConfirm(fact.name, "erp")}>
                        确认此值 {fact.erp}
                      </button>
                      <button className="primary" onClick={() => props.onConfirm(fact.name, "spec")}>
                        确认此值 {fact.spec}
                      </button>
                    </div>
                  ) : (
                    <button className="ghost" onClick={() => props.onConfirm(fact.name, "omit")}>
                      确认不提及
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="modal-foot">
          <button className="quiet" onClick={props.onClose}>
            关闭
          </button>
          <button className="primary" disabled={props.pending > 0 || props.task.status !== "awaiting_facts"} onClick={props.onGenerate}>
            {props.pending > 0 ? "还有冲突未确认" : "确认并开始生成"}
          </button>
        </div>
      </div>
    </div>
  );
}

const FLOW = ["校验", "生成", "修改", "审核", "定稿", "导出"] as const;

function stepIndex(status: string) {
  if (status === "draft" || status === "awaiting_facts") return 0;
  if (status === "generating") return 1;
  if (status === "ready_to_edit") return 2;
  if (status === "in_review") return 3;
  if (status === "approved" || status === "finalized") return 4;
  return 5;
}

function StepBar(props: {
  task: TaskView["task"];
  role: string;
  pending: number;
  rejectOpen: boolean;
  reason: string;
  note: string;
  reasons: { id: string; label: string }[];
  setReason: (value: string) => void;
  setNote: (value: string) => void;
  setRejectOpen: (value: boolean) => void;
  onFact: () => void;
  onGenerate: () => void;
  onSubmit: () => void;
  onBack: () => void;
  onPass: () => void;
  onReject: () => void;
  onFinalize: () => void;
  onXlsx: () => void;
  onErp: () => void;
  onLocalize: () => void;
  onSwitchReviewer: () => void;
}) {
  const index = stepIndex(props.task.status);
  const ops = props.role === "operator" || props.role === "implementer";
  const reviewer = props.role === "reviewer" || props.role === "implementer";
  const staff = ops || reviewer;
  const backLabel =
    props.task.status === "in_review" ? "撤回提交" : props.task.status === "approved" ? "退回修改" : props.task.status === "finalized" ? "撤回定稿" : "返回定稿";
  return (
    <div className="stepbar">
      <div className="steps">
        {FLOW.map((label, i) => (
          <span key={label} className={i < index ? "step-chip done" : i === index ? "step-chip now" : "step-chip"}>
            {label}
          </span>
        ))}
      </div>
      <div className="step-actions">
          {props.task.status === "ready_to_edit" && (
            <button type="button" className="step-link" onClick={props.onFact}>返回校验</button>
          )}
          {["in_review", "approved", "finalized", "exported"].includes(props.task.status) && staff && (
            <button type="button" className="step-link" onClick={props.onBack}>{backLabel}</button>
          )}
          {(props.task.status === "draft" || props.task.status === "awaiting_facts") && (
            <button type="button" className="primary" onClick={props.pending > 0 || props.task.status === "draft" ? props.onFact : props.onGenerate}>
              {props.pending > 0 || props.task.status === "draft" ? "打开校验单" : "确认并开始生成"}
            </button>
          )}
          {props.task.status === "generating" && <button type="button" className="primary" disabled>生成中</button>}
          {props.task.status === "ready_to_edit" && staff && (
            <button type="button" className="primary" onClick={props.onSubmit}>提交审核</button>
          )}
          {props.task.status === "in_review" && (ops || reviewer) && (
            <>
              <button type="button" className="primary" onClick={props.onPass}>通过</button>
              <button type="button" className="step-link" onClick={() => props.setRejectOpen(true)}>驳回</button>
            </>
          )}
          {props.task.status === "approved" && staff && (
            <button type="button" className="primary" onClick={props.onFinalize}>确认定稿</button>
          )}
          {(props.task.status === "finalized" || props.task.status === "exported") && staff && (
            <>
              <button type="button" className="primary" onClick={props.onXlsx}>导出 Excel</button>
              <button type="button" className="step-link" onClick={props.onErp}>推送到 ERP</button>
            </>
          )}
          {props.task.status === "exported" && staff && props.task.site === "amazon_us" && (
            <button type="button" className="step-link" onClick={props.onLocalize}>做德国站</button>
          )}
        </div>
      {props.rejectOpen && props.task.status === "in_review" && (
        <ReasonPick
          reasons={props.reasons}
          reason={props.reason}
          note={props.note}
          setReason={props.setReason}
          setNote={props.setNote}
          onConfirm={props.onReject}
          onCancel={() => props.setRejectOpen(false)}
          confirm="确认驳回"
        />
      )}
    </div>
  );
}

function ReasonPick(props: {
  reasons: { id: string; label: string }[];
  reason: string;
  note: string;
  setReason: (value: string) => void;
  setNote: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  confirm: string;
}) {
  return (
    <div className="reject-sheet">
      <div className="reason-chips">
        {props.reasons.map((item) => (
          <button type="button" key={item.id} className={props.reason === item.id ? "on" : ""} onClick={() => props.setReason(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <input
        value={props.note}
        placeholder={props.reason === "other" ? "其他原因要写一句" : "可以再补一句"}
        onChange={(event) => props.setNote(event.target.value)}
      />
      <div className="step-actions">
        <button type="button" className="step-link" onClick={props.onCancel}>取消</button>
        <button type="button" className="primary" onClick={props.onConfirm}>{props.confirm}</button>
      </div>
    </div>
  );
}

function expertName(id: string) {
  const map: Record<string, string> = {
    fact: "商品资料校验顾问",
    copy: "亚马逊文案顾问",
    design: "亚马逊商品主图与 A+ 设计师",
    review: "内容审核顾问",
    local: "多语种本地化顾问",
  };
  return map[id] || id;
}

function clock(stamp: number) {
  const date = new Date(stamp * 1000);
  return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
}

function formatSeconds(value: number) {
  if (!value) return "不到 1 分钟";
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  if (minutes <= 0) return `${seconds} 秒`;
  return `${minutes} 分 ${seconds} 秒`;
}
