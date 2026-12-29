import type { Card, Fact, TaskView } from "./api";
import { useApp } from "./context";
import { Face } from "./icons";
import { fieldName } from "./taskContent";
import "./flowHistory.css";

type FlowEvent = NonNullable<TaskView["flow_events"]>[number];
type LinkedCard = Card & { parent_card_id?: string | null };
type CopyChange = { before?: string; after: string; evidence?: Fact[] };
type SceneVersion = { fileId: string; name?: string; version: number };
type SceneChange = { before?: SceneVersion; after: SceneVersion };
type Receipt = {
  face: string;
  title: string;
  summary: string;
  detail?: string;
  version?: number;
  copy?: CopyChange;
  scene?: SceneChange;
};

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function property(value: unknown, key: string) {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

function field(value: unknown, key: string) {
  return text(property(value, key));
}

const actions: Record<string, string> = {
  generate_retry: "已重新开始生成。",
  review_submit: "已提交本版内容，等待品牌审核。",
  review_withdraw: "已撤回审核申请，可以继续修改。",
  review_reopen: "已退回修改，需要重新提交品牌审核。",
  finalize_revoke: "已撤回定稿，可以继续修改。",
  export_reopen: "已回到定稿阶段，可以再次导出。",
  content_finalize: "本版已定稿，可以导出 Excel 或生成 ERP 草稿。",
};

function editedCard(cards: LinkedCard[], event: FlowEvent, type: "copy" | "image") {
  const cardId = text(event.payload.card_id);
  if (cardId) return cards.find(card => card.id === cardId && card.type === type);
  // Older events follow the saved version immediately and don't store its ID.
  return cards.filter(card => card.type === type && card.version > 1 && card.created_at <= event.created_at)
    .at(-1);
}

function originalCard(cards: LinkedCard[], event: FlowEvent, card: LinkedCard) {
  const previousId = text(event.payload.previous_card_id) || card.parent_card_id;
  const adjacent = cards.filter(candidate => candidate.type === card.type
    && candidate.version === card.version - 1 && candidate.created_at <= card.created_at);
  if (previousId) return adjacent.find(candidate => candidate.id === previousId);
  return adjacent.length === 1 ? adjacent[0] : undefined;
}

function targetBullet(card: Card | undefined, target: string) {
  const selection = /^bullet:([1-5])$/.exec(target);
  const bullets = card?.payload.bullets;
  if (!selection || !Array.isArray(bullets)) return;
  return bullets.find(item => property(item, "index") === Number(selection[1]));
}

function copyField(card: Card | undefined, target: string) {
  const value = target === "title" || target === "description"
    ? card?.payload[target]
    : property(targetBullet(card, target), "text");
  return typeof value === "string" ? value : undefined;
}

function copyChange(data: TaskView, card: Card, original: Card | undefined, target: string): CopyChange | undefined {
  const after = copyField(card, target);
  if (!after) return;
  const diff = card.payload.diff;
  const recordedBefore = property(diff, "before");
  const before = field(diff, "target") === target && field(diff, "after") === after.trim()
    && typeof recordedBefore === "string" ? recordedBefore : copyField(original, target);
  const bullet = targetBullet(card, target);
  const sources = property(bullet, "used_facts");
  const evidence = bullet && Array.isArray(sources)
    ? data.facts.filter(fact => sources.includes(fact.name) && fact.acknowledged && !fact.forbid && !!fact.value)
    : bullet ? [] : undefined;
  return { before, after, evidence };
}

const sceneNames = ["桌面设备", "假日出行", "办公桌"];

function sceneVersion(card: Card | undefined, sku: string): SceneVersion | undefined {
  if (!card) return;
  const fileId = field(card.payload.scene, "file_id");
  if (!fileId) return;
  const variant = card.payload.variant;
  const name = sku === "CH-03-BK" && typeof variant === "number" ? sceneNames[variant] : undefined;
  return { fileId, name, version: card.version };
}

function receipt(event: FlowEvent, data: TaskView, reasonLabel: (id: string) => string | undefined): Receipt | null {
  const { name, payload } = event;
  if (name === "partial_edit") {
    const action = text(payload.action);
    const isCopy = action === "rewrite";
    const card = editedCard(data.cards, event, isCopy ? "copy" : "image");
    const target = text(payload.target);
    const original = card && originalCard(data.cards, event, card);
    const note = text(card?.payload.note);
    const caption = field(card?.payload.scene, "overlay");
    const subject = isCopy ? fieldName(target) : "场景图";
    const summary = isCopy
      ? `本次仅修改${subject}。`
      : note || "本次仅更新场景图。";
    const copy = isCopy && card ? copyChange(data, card, original, target) : undefined;
    const afterScene = isCopy ? undefined : sceneVersion(card, data.task.sku);
    return {
      face: card?.expert_id || (isCopy ? "copy" : "design"),
      title: card?.expert_name || (isCopy ? "商品文案顾问" : "商品图设计师"),
      summary,
      detail: action === "overlay" ? caption : undefined,
      version: card?.version,
      copy,
      scene: afterScene ? { before: sceneVersion(original, data.task.sku), after: afterScene } : undefined,
    };
  }
  if (name === "review_action") {
    const action = text(payload.action);
    if (action === "reject") {
      const reason = text(payload.reason);
      const label = reasonLabel(reason);
      return {
        face: "review",
        title: "品牌审核",
        summary: label ? `审核退回，原因是${label}。` : "审核退回，等待修改。",
        detail: text(payload.note),
      };
    }
    if (action === "pass") return { face: "review", title: "品牌审核", summary: "审核通过，可以定稿。" };
    if (action === "revise_pass") return {
      face: "review", title: "品牌审核", summary: "审核员修改文案后通过，可以定稿。", detail: text(payload.diff),
    };
    return null;
  }
  if (name === "content_export") {
    const channel = text(payload.channel);
    if (channel === "xlsx") return { face: "review", title: "交付", summary: "已导出 Excel。" };
    if (channel === "erp") {
      const draft = text(payload.draft_id);
      return { face: "review", title: "交付", summary: draft ? `已生成模拟 ERP 草稿 ${draft}。` : "已生成模拟 ERP 草稿。" };
    }
    return null;
  }
  const summary = actions[name];
  if (!summary) return null;
  const title = name === "generate_retry" ? "生成进度"
    : ["content_finalize", "export_reopen", "finalize_revoke"].includes(name) ? "定稿与交付" : "任务进度";
  return { face: "review", title, summary };
}

function CopyComparison({ before, after, evidence }: CopyChange) {
  return (
    <>
      <div className="lx-receipt-comparison lx-receipt-copy" role="group" aria-label={before !== undefined ? "文案前后对照" : "修改后的文案"}>
        {before !== undefined && <div className="lx-receipt-before">
          <small>修改前</small><p>{before || "原文为空"}</p>
        </div>}
        <div className="lx-receipt-after">
          <small>修改后</small><p>{after}</p>
        </div>
      </div>
      {evidence && <div className="lx-receipt-evidence">
        {evidence.length ? (
          <>
            <b>引用的商品依据</b>
            <dl>
              {evidence.map(fact => <div key={fact.name}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
            </dl>
          </>
        ) : <span>该条未记录引用依据</span>}
      </div>}
    </>
  );
}

function ScenePhoto({ scene, heading }: { scene: SceneVersion; heading: string }) {
  const url = `/v1/files/${encodeURIComponent(scene.fileId)}`;
  const name = scene.name || "场景图";
  return (
    <figure>
      <figcaption><b>{heading}</b><span>{name} · v{scene.version}</span></figcaption>
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`查看${heading}的${name}大图`}>
        <img src={url} alt={`${heading}的${name}`} loading="lazy" />
      </a>
    </figure>
  );
}

function SceneComparison({ before, after }: SceneChange) {
  return (
    <div className="lx-receipt-comparison lx-receipt-scenes" role="group" aria-label={before ? "场景图前后对照" : "修改后的场景图"}>
      {before && <ScenePhoto heading="修改前" scene={before} />}
      <ScenePhoto heading="修改后" scene={after} />
    </div>
  );
}

const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" });

export function FlowHistory({ data }: { data: TaskView }) {
  const { boot } = useApp();
  return (data.flow_events || []).map(event => {
    const reply = receipt(event, data, id => boot.reasons.find(reason => reason.id === id)?.label);
    if (!reply) return null;
    const message = text(event.payload.message);
    const actor = boot.roles.find(role => role.id === text(event.payload.user))?.name;
    const stamp = new Date(event.created_at * 1000);
    const validTime = Number.isFinite(stamp.getTime());
    return (
      <article key={event.id} className="lx-turn" aria-label={reply.title}>
        {message && <div className="bubble lx-user-turn">
          <div>{message}</div>
          {actor && <small>{actor}</small>}
        </div>}
        <div className="who">
          <Face id={reply.face} size={28} />
          <b>{reply.title}</b>
          {!message && actor && <small>{actor}</small>}
          {validTime && <time dateTime={stamp.toISOString()}>{clock.format(stamp)}</time>}
        </div>
        <div id={event.name === "partial_edit" ? `lx-edit-receipt-${event.id}` : undefined} className={`lx-answer lx-action-note${reply.copy || reply.scene ? " lx-edit-receipt" : ""}`}>
          <p>{reply.summary}{reply.version ? ` · v${reply.version}` : ""}</p>
          {event.name === "partial_edit" && typeof event.payload.cost === "number" && (
            <small className="lx-muted">本次模拟费用 ¥{event.payload.cost.toFixed(2)}</small>
          )}
          {reply.scene && !reply.scene.before && <p className="lx-muted">旧图记录不可用，仅展示修改后图片。</p>}
          {reply.detail && <p>{reply.detail}</p>}
          {reply.copy && <CopyComparison {...reply.copy} />}
          {reply.scene && <SceneComparison {...reply.scene} />}
        </div>
      </article>
    );
  });
}
