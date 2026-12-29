import type { ReactNode } from "react";
import type { Card, Fact, TaskView } from "./api";
import { Face } from "./icons";
import { useApp } from "./context";

type Issue = { type: string; text: string; suggest: string; target?: string };
type Bullet = { index: number; text: string; used_facts?: string[] };
type Draft = { title: string; description?: string; bullets: Bullet[] };
type Retry = { target: string; from: string; to: string; reason: string };
type Copy = Draft & {
  tier?: string;
  template?: string;
  retries?: Retry[];
  first_draft?: Draft & { issues: Issue[] };
  edited?: string;
};
type Picture = { file_id: string; overlay?: string };
type Images = {
  hero: Picture;
  scene: Picture;
  retries?: Retry[];
  first_draft?: { url: string; issues: Issue[] };
  variant?: number;
  note?: string;
};
type Review = { passed: boolean; issues: Issue[]; must_check?: string[] };
type Decision = { result?: string; reason?: string; note?: string; diff?: string };
type Final = Partial<Draft> & { exports?: { channel: string; draft_id: string }[]; note?: string };
type TypedCard<T> = Omit<Card, "payload"> & { payload: T };
export type Edit = { target: string; text: string };

export const fieldName = (target: string) => {
  if (target.startsWith("bullet:")) return `第 ${target.split(":")[1]} 条`;
  if (target === "title") return "商品标题";
  if (target === "description") return "长描述";
  return "场景图文字";
};

export function content(data: TaskView) {
  const newest = [...data.cards].reverse();
  function current<T>(type: string) {
    return newest.find(c => c.type === type && c.status === "ready") as TypedCard<T> | undefined;
  }
  const review = current<Review>("auto_review");
  const issues = data.blocking_issues ?? review?.payload.issues ?? [];
  return {
    copy: current<Copy>("copy"),
    image: current<Images>("image"),
    decision: current<Decision>("human_review")?.payload,
    final: current<Final>("finalize")?.payload,
    running: newest.filter(c => c.status === "running").reverse(),
    error: newest.find(c => c.status === "error" || c.type === "error")?.payload,
    review: review?.payload,
    issues,
    blocked: issues.length > 0 || review?.payload.passed === false,
  };
}

type Output = ReturnType<typeof content>;
type Confirm = (name: string, choice: string, value?: string) => void;

export function reference(sku: string) {
  if (sku === "CH-03-BK") return "/v1/illustrations/charger-hero.jpg";
  if (sku === "VL-PB10K") return "/photos/hero.jpg";
}

function factValue(fact: Fact) {
  if (!fact.acknowledged) return "待确认";
  if (fact.forbid) return "本次不提及";
  return fact.value || fact.spec || fact.erp;
}

function FactRows({ facts, bullets = [] }: { facts: Fact[]; bullets?: Bullet[] }) {
  return (
    <dl className="lx-facts">
      {facts.map(f => {
        const used = bullets.filter(b => b.used_facts?.includes(f.name)).map(b => b.index);
        return (
          <div key={f.name}>
            <dt>{f.label}</dt>
            <dd>
              {factValue(f)}
              {f.erp && f.spec && f.erp !== f.spec && <small>ERP {f.erp} · 规格书 {f.spec}</small>}
              {!!used.length && <small>第 {used.join("、")} 条引用</small>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function factsBySource(facts: Fact[]) {
  const conflict = facts.filter(f => f.erp && f.spec && f.erp !== f.spec);
  const missing = facts.filter(f => !f.erp && !f.spec);
  const matched = facts.filter(f => !conflict.includes(f) && !missing.includes(f));
  return { conflict, missing, matched };
}

export function Facts({ data, confirm, bullets, fills, setFills }: {
  data: TaskView;
  confirm?: Confirm;
  bullets?: Bullet[];
  fills: Record<string, string>;
  setFills: (next: Record<string, string>) => void;
}) {
  const { conflict, missing, matched } = factsBySource(data.facts);
  const pendingMissing = missing.filter(f => !f.acknowledged);
  const hasUnwritten = pendingMissing.some(f => fills[f.name]?.trim());
  if (!data.facts.length) return <p className="lx-muted">这条记录没有附带商品资料。</p>;
  if (!confirm) return <FactRows facts={data.facts} bullets={bullets} />;
  return (
    <div className="lx-fact-editor">
      {conflict.map(f => (
        <section key={f.name}>
          <div className="lx-heading">
            <h3>{f.label}</h3>
            {f.acknowledged ? <span className="lx-ok">已确认 {f.value}</span> : <span className="lx-bad">两份资料不一致</span>}
          </div>
          {f.name === "power" && data.task.sku === "CH-03-BK" && <p className="lx-muted">功率仅适用于 USB-C1 单独使用的情况。</p>}
          <div className="lx-choice">
            {(["erp", "spec"] as const).map(source => {
              const selected = !!f.acknowledged && f.value === f[source];
              return (
                <button key={source} aria-pressed={selected} aria-label={`确认此值 ${f[source]}`} onClick={() => !selected && confirm(f.name, source)}>
                  <span>{source === "erp" ? "领星 ERP" : "商品规格书"}</span>
                  <strong>{f[source]}</strong>
                  <span className="lx-radio" aria-hidden="true">{selected ? "✓" : ""}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {missing.length > 0 && (
        <section>
          <div className="lx-heading">
            <h3>缺少资料</h3>
            {pendingMissing.length > 1 && <button className="quiet" disabled={hasUnwritten} onClick={() => confirm("missing", "omit")}>缺失项全部不提及</button>}
          </div>
          {missing.map(f => (
            <div className="lx-fill" key={f.name}>
              <span>{f.label}</span>
              <div>
                <input aria-label={`补充${f.label}`} placeholder={f.acknowledged && f.forbid ? "已排除，可重新补充" : "补充已核实的资料"} value={fills[f.name] ?? (f.forbid ? "" : f.value)}
                  onChange={e => setFills({ ...fills, [f.name]: e.target.value })}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && fills[f.name]?.trim() && fills[f.name].trim() !== f.value) {
                      e.preventDefault();
                      confirm(f.name, "fill", fills[f.name].trim());
                    }
                  }} />
                {fills[f.name]?.trim() && fills[f.name].trim() !== f.value && (
                  <button className="quiet" aria-label={`写入${f.label}`} onClick={() => confirm(f.name, "fill", fills[f.name].trim())}>写入</button>
                )}
              </div>
              {fills[f.name] !== undefined && fills[f.name].trim() !== f.value ?
                <button className="step-link" onClick={() => setFills({ ...fills, [f.name]: f.value })}>取消编辑</button> :
                f.acknowledged && f.forbid ? <span className="lx-ok">✓ 已排除</span> :
                <button className="quiet" onClick={() => confirm(f.name, "omit")}>确认不提及</button>}
            </div>
          ))}
        </section>
      )}
      {matched.length > 0 && <details className="lx-matched">
        <summary>已核对一致的资料 · {matched.length} 项</summary>
        <FactRows facts={matched} />
      </details>}
    </div>
  );
}

export function ProblemList({ issues, restore }: { issues: Issue[]; restore?: (target: string) => void }) {
  const targets = [...new Set(issues.map(i => i.target).filter((t): t is string =>
    !!t && /^(title|description|bullet:[1-5]|scene|overlay)$/.test(t)
  ))];
  return (
    <div className="lx-problems">
      {issues.map((issue, i) => (
        <p key={i}><b>{issue.type}</b> {issue.text} · {issue.suggest}</p>
      ))}
      {restore && targets.map(t => (
        <button key={t} className="quiet" onClick={() => restore(t)}>恢复{fieldName(t)}事实稿</button>
      ))}
    </div>
  );
}

const photoPath = (photo: Picture) => `/v1/files/${photo.file_id}`;

export function PhotoPair({ left, right, leftLabel, rightLabel, preview }: {
  left: string;
  right: string;
  leftLabel: string;
  rightLabel: string;
  preview?: () => void;
}) {
  return (
    <div className="lx-photos">
      {[[left, leftLabel], [right, rightLabel]].map(([src, label]) => (
        <figure key={label}>
          {preview ? (
            <button className="lx-zoom" onClick={preview} aria-label={`放大${label}`}><img src={src} alt={label} /></button>
          ) : <img src={src} alt={label} />}
          <figcaption>{label}{preview && <a href={src} download>下载</a>}</figcaption>
        </figure>
      ))}
    </div>
  );
}

export function ProductPhotos({ sku, image, preview }: { sku: string; image: Images; preview?: () => void }) {
  const charger = sku === "CH-03-BK";
  const scene = charger && ["桌面设备", "假日出行", "办公桌"][image.variant ?? 0];
  return (
    <>
      <PhotoPair left={photoPath(image.hero)} right={photoPath(image.scene)} leftLabel="白底主图"
        rightLabel={scene ? `场景图 · ${scene}` : "场景图"} preview={preview} />
      {charger && !preview && (
        <p className="lx-muted lx-photo-source">
          <span>本地绘制的充电器示意图，参数以本次确认值为准。</span>
        </p>
      )}
    </>
  );
}

function fields(copy: Draft) {
  return [
    { target: "title", text: copy.title },
    ...copy.bullets.map(b => ({ target: `bullet:${b.index}`, text: b.text })),
    ...(copy.description ? [{ target: "description", text: copy.description }] : []),
  ];
}

export function Listing({ copy, facts, edit, renderEditor }: {
  copy: Draft;
  facts: Fact[];
  edit?: (value: Edit) => void;
  renderEditor?: (value: Edit) => ReactNode;
}) {
  const { toast } = useApp();
  async function copyTitle() {
    try {
      await navigator.clipboard.writeText(copy.title);
      toast("已复制标题");
    } catch {
      toast("请选中标题手动复制");
    }
  }
  return (
    <div className="lx-listing">
      {fields(copy).map(item => {
        const bullet = copy.bullets.find(b => item.target === `bullet:${b.index}`);
        const sources = facts.filter(f => bullet?.used_facts?.includes(f.name) && !f.forbid);
        return (
          <section key={item.target} data-field={item.target}>
            <div className="lx-heading">
              <span>{fieldName(item.target)}</span>
              <div className="lx-links">
                {item.target === "title" && <button onClick={copyTitle}>复制标题</button>}
                {edit && <button onClick={() => edit(item)}>重写这条</button>}
              </div>
            </div>
            {item.target === "title" ? <h3>{item.text}</h3> : <p>{item.text}</p>}
            {sources.length > 0 && (
              <details className="lx-evidence">
                <summary>依据 · {sources.map(f => f.label).join("、")}</summary>
                <FactRows facts={sources} />
              </details>
            )}
            {renderEditor?.(item)}
          </section>
        );
      })}
    </div>
  );
}

export const tierNames: Record<string, string> = {
  small: "轻量档", medium: "中等档", strong: "强模型档", image_std: "标准出图", image_hi: "高清出图",
};
export const nodeNames: Record<string, string> = {
  copy: "生成文案", image: "场景图", review: "自动复核", local: "本地化",
  change_bg: "换场景", inpaint: "换视角", overlay: "改文字", rewrite: "文案改写",
};

export function Costs({ data }: { data: TaskView }) {
  const { task } = data;
  return (
    <>
      <div className="lx-heading"><span>含重试与局部修改</span><b>¥{task.model_cost.toFixed(2)}</b></div>
      <div className="lx-costs">
        {data.usages?.map((u, i) => (
          <div key={i}><span>{nodeNames[u.node] || u.node}{u.retry_index > 0 && " · 重试"}</span>
            <span>{tierNames[u.tier] || u.tier}</span><b>¥{u.cost.toFixed(2)}</b>
          </div>
        ))}
      </div>
      <p className="lx-muted">操作时长 {Math.floor(task.active_seconds / 60)} 分 {Math.floor(task.active_seconds % 60)} 秒 · 局部修改 {task.partial_edit_count} 次</p>
      <p>首轮可用性 · {task.first_pass == null ? "尚未判定" : task.first_pass ? "可用" : "未通过"}</p>
      {task.template_label && <p className="lx-muted">{task.template_label}</p>}
      <p className="lx-muted">任务编号 {task.id}</p>
    </>
  );
}

function Diff({ before, after }: { before: string; after: string }) {
  return <div className="lx-diff"><del>{before}</del><ins>{after}</ins></div>;
}

function DraftDiff({ before, after }: { before: Draft; after: Draft }) {
  const original = fields(before);
  return <>{fields(after).map(f => {
    const old = original.find(p => p.target === f.target);
    if (!old || old.text === f.text) return null;
    return <Diff key={f.target} before={old.text} after={f.text} />;
  })}</>;
}

export function Versions({ data }: { data: TaskView }) {
  const revisions = data.cards.filter(c => ["image", "copy"].includes(c.type) && ["ready", "superseded"].includes(c.status));
  const edits = revisions.flatMap((card, i) => {
    const older = revisions.slice(0, i).reverse().find(item => item.type === card.type);
    if (!older) return [];
    return [(
      <section key={card.id}>
        <h3>{card.type === "copy" ? "文案" : "图片"} · v{older.version} → v{card.version}</h3>
        {card.type === "copy"
          ? <DraftDiff before={older.payload as Copy} after={card.payload as Copy} />
          : <PhotoPair left={photoPath((older.payload as Images).scene)} right={photoPath((card.payload as Images).scene)}
              leftLabel="修改前" rightLabel="修改后" />}
      </section>
    )];
  });
  return <div className="lx-history">
    {edits.length ? edits.reverse() : <p className="lx-muted">这次任务没有保留可对照的修改版本。</p>}
  </div>;
}

export function FirstDraft({ data, output }: { data: TaskView; output: Output }) {
  const initial = data.cards.find(c => c.type === "copy" && c.payload.title)?.payload as Copy | undefined;
  const { image } = output;
  const first = initial?.first_draft;
  const failedImage = image?.payload.first_draft;
  const originalImage = data.cards.find(c => c.type === "image" && c.payload.scene)?.payload as Images | undefined;
  return (
    <div className="lx-history">
      {!!first?.issues?.length && initial && (
        <section>
          <h3>文案 · 首稿与修订稿</h3>
          <DraftDiff before={first} after={initial} />
          <ProblemList issues={first.issues} />
        </section>
      )}
      {failedImage && originalImage && (
        <section>
          <h3>图片 · 款式核对</h3>
          <PhotoPair left={failedImage.url} right={photoPath(originalImage.hero)} leftLabel="误选 · 单口款" rightLabel="保留 · 2 个 USB-C 和 1 个 USB-A" />
          <ProblemList issues={failedImage.issues} />
        </section>
      )}
    </div>
  );
}

function RetrySummary({ retry }: { retry: Retry }) {
  return (
    <div className="lx-retry">
      <span>{tierNames[retry.from] || retry.from} → {tierNames[retry.to] || retry.to}</span>
      <p>{retry.reason}</p>
    </div>
  );
}

export function Trace({ data, output, compare, versions, inspectFacts }: {
  data: TaskView;
  output: Output;
  compare: () => void;
  versions: () => void;
  inspectFacts: () => void;
}) {
  const { task } = data;
  const { copy, image, review } = output;
  const power = data.facts.find(f => f.name === "power");
  const omitted = data.facts.filter(f => f.forbid && f.acknowledged);
  const firstDraft = copy?.payload.first_draft;
  const hasFirst = !!firstDraft?.issues?.length || !!image?.payload.first_draft;
  const stages = [
    { id: "copy", title: task.task_type === "refresh_image" ? "沿用已审文案" : task.site === "amazon_de" ? "德语本地化" : "文案生成", card: copy },
    { id: "design", title: "场景图选配", card: image },
  ];
  return (
    <div className="lx-trace">
      <div className="lx-heading"><h3>Agent 执行记录</h3><span className="lx-muted">离线演示</span></div>
      <div className="lx-node">
        <Face id="fact" size={26} />
        <div>
          <div className="lx-heading"><b>商品事实</b><button className="step-link" onClick={inspectFacts}>查看依据</button></div>
          {power && <p>{power.label} {factValue(power)}{task.sku === "CH-03-BK" && " · 仅 USB-C1 单独使用"}</p>}
          {!!omitted.length && <p>已排除{omitted.map(f => f.label).join("、")}</p>}
        </div>
      </div>
      {stages.map(({ card, title, id }) => {
        if (!card) return null;
        const { retries } = card.payload;
        return (
          <div className="lx-node" key={id}>
            <Face id={card.expert_id} size={26} />
            <div>
              <div className="lx-heading"><b>{title}</b><span className="lx-muted">v{card.version}</span></div>
              {Array.isArray(retries) && retries.length
                ? retries.map((r, i) => <RetrySummary key={i} retry={r} />)
                : id === "copy" && copy?.payload.tier && task.task_type !== "refresh_image" && <p>{tierNames[copy.payload.tier] || copy.payload.tier}</p>}
              {id === "copy" && !!firstDraft?.issues?.length && (
                <p className="lx-bad">首稿拦截 · {firstDraft.bullets.find(b => `bullet:${b.index}` === firstDraft.issues[0].target)?.text || firstDraft.issues[0].text}</p>
              )}
            </div>
          </div>
        );
      })}
      {hasFirst && <button className="quiet lx-compare" onClick={compare}>对比首稿与修订稿</button>}
      {data.cards.filter(c => c.type === "sop" && c.status === "ready").map(c => (
        <div key={c.id} className="lx-node">
          <Face id={c.expert_id} size={26} />
          <div><b>{c.expert_name}</b><p>{String(c.payload.sop ?? "")}</p></div>
        </div>
      ))}
      {review && (
        <div className="lx-node">
          <Face id="review" size={26} />
          <div>
            <b>自动复核</b>
            <p className={output.blocked ? "lx-bad" : "lx-ok"}>{output.blocked ? "待处理问题" : "规则检查通过"}</p>
            {review.must_check?.map(t => <p key={t}>{t}</p>)}
          </div>
        </div>
      )}
      {data.cards.some(c => c.status === "superseded" && (c.type === "copy" || c.type === "image"))
        && <button className="quiet lx-compare" onClick={versions}>查看修改记录</button>}
    </div>
  );
}
