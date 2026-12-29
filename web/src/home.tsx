import { useState } from "react";
import { api } from "./api";
import { CATALOG } from "./catalog";
import { CHARGER_FILES, DEFAULT_SKU, emptyDraft, useApp, type Draft } from "./context";
import { Face, RedPanda } from "./icons";

const TABS = [
  { id: "ops", name: "商品运营" },
  { id: "pick", name: "选品与竞品" },
  { id: "video", name: "短视频制作" },
  { id: "creator", name: "达人合作" },
] as const;

const TAB_CARDS: Record<string, string[]> = {
  ops: ["title", "design", "tiktok-title"],
  pick: ["research", "pick", "promo"],
  video: ["video", "tiktok-video", "design"],
  creator: ["service", "local", "title"],
};

export function Home() {
  const { boot, draft, setDraft, go, toast, reload } = useApp();
  const [sending, setSending] = useState(false);
  const [clarify, setClarify] = useState(false);
  const [tab, setTab] = useState<string>("ops");
  const [plus, setPlus] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [spaceOpen, setSpaceOpen] = useState(false);
  const [at, setAt] = useState(false);

  function apply(partial: Partial<Draft>) {
    setDraft({ ...draft, ...partial });
    setPlus(false);
    setAutoOpen(false);
    setSpaceOpen(false);
    setTimeout(() => document.getElementById("composer")?.focus(), 0);
  }

  function useCard(id: string) {
    const item = CATALOG.find((expert) => expert.id === id);
    if (!item) return;
    apply({
      text: item.prompt,
      enterpriseMode: false,
      experts: item.experts.slice(0, 4),
      sku: item.taskType === "localize" ? null : DEFAULT_SKU,
      files: item.taskType === "localize" ? [] : CHARGER_FILES,
      designMode: Boolean(item.design),
      taskType: item.taskType || "new_listing",
      sourceId: item.taskType === "localize" ? boot.sources[0]?.id ?? null : null,
    });
  }

  async function send(forceEnterprise = false) {
    if (sending) return;
    if (!draft.text.trim()) {
      toast("先写一句要交给专家的话，或点下面的卡片");
      return;
    }
    let route: "enterprise" | "product" | "clarify";
    try { route = (await api.enterpriseRoute(draft.text)).route; }
    catch { toast("暂时无法判断问题类型，请稍后重试"); return; }
    if (route === "clarify" && !forceEnterprise) { setClarify(true); return; }
    if (forceEnterprise || draft.enterpriseMode || route === "enterprise") {
      setSending(true);
      try {
        const view = await api.enterpriseCreate(draft.text);
        setDraft(emptyDraft()); setClarify(false);
        go(`/e/${view.conversation.id}`);
        void reload();
      } catch (error) { toast(error instanceof Error ? error.message : "经营问答暂不可用"); }
      finally { setSending(false); }
      return;
    }
    const localize = draft.taskType === "localize" || /德国站|德语|amazon\.de/i.test(draft.text);
    const refresh = /老品换图|只换(?:图|背景|场景)|保留文案|换(?:个|成)?.{0,8}背景/.test(draft.text);
    const kind = localize ? "localize" : refresh ? "refresh_image" : "new_listing";
    const source = kind === "new_listing" ? null
      : draft.sourceId || boot.sources.find(s => s.sku === (draft.sku || DEFAULT_SKU))?.id;
    if (kind !== "new_listing" && !source) {
      toast("请先定稿这款商品的美国站内容");
      return;
    }
    const experts = localize ? ["fact", "local", "review"]
      : draft.designMode && !draft.experts.includes("design") ? [...draft.experts, "design"] : draft.experts;
    setSending(true);
    try {
      const view = await api.createTask({
        text: draft.text,
        sku: source ? undefined : draft.sku || DEFAULT_SKU,
        task_type: kind,
        source_task_id: source,
        expert_ids: experts,
        model_override: draft.override,
      });
      setDraft(emptyDraft());
      toast("");
      go(`/c/${view.task.id}`);
      void reload().catch(() => toast("任务已创建，侧栏暂未刷新"));
    } catch (error) {
      toast(error instanceof Error ? error.message : "没有创建成功");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="page home-page">
      <div className="center-page">
        <div className="hero">
          <h1>今天先做哪件事？</h1>
          <RedPanda size={148} />
        </div>
        <div className="composer">
          <ChipRow />
          {draft.enterpriseMode && <div className="pill">经营问答 · A 店 · 按当前成员权限</div>}
          <textarea
            id="composer"
            value={draft.text}
            placeholder="今天帮你处理哪些电商活儿？ @引用文件，/调用技能"
            onChange={(event) => {
              const text = event.target.value;
              setDraft({ ...draft, text });
              setClarify(false);
              setAt(text.endsWith("@"));
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send();
            }}
          />
          {at && (
            <div className="menu mention">
              {boot.knowledge.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setDraft({ ...draft, text: draft.text.replace(/@$/, `已引用「${item.title}」。`) });
                    setAt(false);
                  }}
                >
                  {item.title}
                </button>
              ))}
            </div>
          )}
          <div className="composer-bar">
            <button className="pill-btn" type="button" onClick={() => { setParamsOpen(true); setPlus(false); setAutoOpen(false); setSpaceOpen(false); }}>
              调取参数
            </button>
            <div className="pop-anchor">
              <button className="circle-btn" type="button" aria-label="添加资料" onClick={() => { setPlus((v) => !v); setAutoOpen(false); setSpaceOpen(false); }}>
                +
              </button>
              {plus && (
                <div className="menu">
                  <button type="button" onClick={() => { setPlus(false); setParamsOpen(true); }}>
                    调取 {DEFAULT_SKU} 商品参数
                  </button>
                  <button type="button" onClick={() => apply({ files: [...draft.files, CHARGER_FILES[0]] })}>
                    上传规格书
                  </button>
                  <button type="button" onClick={() => apply({ files: [...draft.files, CHARGER_FILES[1]] })}>
                    上传白底图
                  </button>
                </div>
              )}
            </div>
            <div className="pop-anchor">
              <button className="pill-btn" type="button" onClick={() => { setSpaceOpen((v) => !v); setPlus(false); setAutoOpen(false); }}>
                <GridIcon /> 工作空间
              </button>
              {spaceOpen && (
                <div className="menu">
                  <button type="button" onClick={() => { setSpaceOpen(false); toast("当前空间：岚川 Voltline"); }}>
                    岚川 Voltline
                  </button>
                  <button type="button" onClick={() => { setSpaceOpen(false); go("/report"); }}>
                    查看额度与成员
                  </button>
                </div>
              )}
            </div>
            <div className="bar-right">
              <div className="pop-anchor">
                <button className="text-tool" type="button" onClick={() => { setAutoOpen((v) => !v); setPlus(false); setSpaceOpen(false); }}>
                  ✦ {draft.override === "strong" ? "强模型" : draft.override === "medium" ? "中等档" : "Auto"}
                </button>
                {autoOpen && (
                  <div className="menu menu-right">
                    <button type="button" onClick={() => apply({ override: null })}>自动（按路由表）</button>
                    <button type="button" onClick={() => apply({ override: "medium" })}>指定中等档</button>
                    <button type="button" onClick={() => apply({ override: "strong" })}>指定强模型档</button>
                    <button type="button" onClick={() => { setAutoOpen(false); go("/models"); }}>模型设置</button>
                  </div>
                )}
              </div>
              <button className={draft.designMode ? "text-tool on" : "text-tool"} type="button" onClick={() => apply({ designMode: !draft.designMode })}>
                ✦ 设计模式
              </button>
              <button className="send" type="button" disabled={sending} onClick={() => void send()} aria-label="发送">
                ↑
              </button>
            </div>
          </div>
        </div>
        {clarify && <div className="lx-inline-actions" role="status">你想查退款制度，还是写售后话术？
          <button className="quiet" onClick={() => void send(true)}>查退款制度</button>
          <button className="quiet" onClick={() => { setClarify(false); toast("本批仅支持制度与查数，售后话术尚未开放"); }}>写售后话术（暂未开放）</button>
        </div>}
        <div className="tabs">
          {TABS.map((item) => (
            <button key={item.id} type="button" className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}>
              {item.name}
            </button>
          ))}
        </div>
        <div className="shortcuts">
          {tab === "ops" && <button type="button" className="shortcut" onClick={() => { apply({ text: "A 店昨天成功退款多少单？", enterpriseMode: true, sku: null, files: [], experts: [] }); setClarify(false); }}>
            <img src="/v1/illustrations/charger-office.jpg" alt="" /><span>经营问答 · 制度与查数</span><span className="arrow">›</span>
          </button>}
          {TAB_CARDS[tab].map((id) => {
            const item = CATALOG.find((expert) => expert.id === id)!;
            const label = tab === "ops" ? HOME_LABEL[id] : item.name;
            const photo = id === "design" || id === "tiktok-video" ? "scene" : id === "tiktok-title" ? "travel" : "hero";
            return (
              <button key={id} type="button" className="shortcut" onClick={() => useCard(id)}>
                <img src={`/v1/illustrations/charger-${photo}.jpg`} style={{ objectPosition: photo === "hero" ? "center" : "bottom" }} alt="" />
                <span>{label}</span>
                <span className="arrow">›</span>
              </button>
            );
          })}
        </div>
      </div>
      {paramsOpen && <SkuParams onClose={() => setParamsOpen(false)} onUse={() => {
        apply({
          sku: DEFAULT_SKU,
          files: CHARGER_FILES,
          text: draft.text || "给这款三口充电器做一套亚马逊美国站 Listing，生成标题、五点、长描述和场景图，核对功率和接口。",
        });
        setParamsOpen(false);
        toast("已调取 " + DEFAULT_SKU + " 的商品资料");
      }} />}
    </div>
  );
}

function SkuParams(props: { onClose: () => void; onUse: () => void }) {
  const { boot } = useApp();
  const product = boot.product;
  return (
    <div className="modal-back" role="dialog" aria-label="商品参数" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <h3>{product.sku} · {product.name}</h3>
        <table className="table">
          <thead>
            <tr>
              <th>参数</th>
              <th>调出的值</th>
              <th>对照</th>
            </tr>
          </thead>
          <tbody>
            {product.facts.map(fact => (
              <tr key={fact.name} className={fact.kind === "matched" ? "" : "bad"}>
                <td>{fact.label}</td>
                <td>{fact.kind === "conflict" ? `ERP ${fact.erp} / 规格书 ${fact.spec}` : fact.value || "未提供"}</td>
                <td>{{ conflict: "需核对资料版本", missing: "补充或不提及", matched: "资料一致" }[fact.kind]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="modal-foot">
          <button className="quiet" type="button" onClick={props.onClose}>关闭</button>
          <button className="primary" type="button" onClick={props.onUse}>用这组参数</button>
        </div>
      </div>
    </div>
  );
}

const HOME_LABEL: Record<string, string> = {
  title: "优化亚马逊商品标题",
  design: "设计亚马逊 A+ 商品图",
  "tiktok-title": "优化 TikTok 商品标题",
};

function ChipRow() {
  const { draft, setDraft } = useApp();
  if (!draft.experts.length && !draft.sku && draft.files.length === 0) return null;
  return (
    <div className="chips">
      {draft.experts.map((id) => (
        <span className="expert-chip" key={id}>
          <Face id={id} size={18} />
          {nameOf(id)}
          <button
            type="button"
            aria-label={`移除${nameOf(id)}`}
            onClick={() => setDraft({ ...draft, experts: draft.experts.filter((item) => item !== id) })}
          >
            ×
          </button>
        </span>
      ))}
      {draft.sku && (
        <span className="file-chip">
          {draft.sku}.sku
          <button type="button" aria-label="移除 SKU" onClick={() => setDraft({ ...draft, sku: null })}>
            ×
          </button>
        </span>
      )}
      {draft.files.map((file) => (
        <span className="file-chip" key={file}>
          {file}
          <button type="button" aria-label="移除文件" onClick={() => setDraft({ ...draft, files: draft.files.filter((item) => item !== file) })}>
            ×
          </button>
        </span>
      ))}
    </div>
  );
}

function nameOf(id: string) {
  const map: Record<string, string> = {
    fact: "商品资料校验顾问",
    copy: "亚马逊文案顾问",
    design: "亚马逊商品主图与 A+ 设计师",
    review: "内容审核顾问",
    local: "多语种本地化顾问",
  };
  return map[id] || id;
}

function GridIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1" y="1" width="6" height="6" rx="1" fill="none" stroke="currentColor" />
      <rect x="9" y="1" width="6" height="6" rx="1" fill="none" stroke="currentColor" />
      <rect x="1" y="9" width="6" height="6" rx="1" fill="none" stroke="currentColor" />
      <rect x="9" y="9" width="6" height="6" rx="1" fill="none" stroke="currentColor" />
    </svg>
  );
}

export function toastSpace() {
  return null;
}
