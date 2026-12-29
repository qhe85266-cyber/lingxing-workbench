import type { Fact, TaskView } from "./api";
import { Face } from "./icons";
import { factsBySource, reference } from "./taskContent";

export type FactChoice = { name: string; choice: "spec" | "erp" | "omit" };

export function RequestBubbles({ data }: { data: TaskView }) {
  return <>{data.messages.map(m => (
    <div className="bubble lx-user-turn" key={m.id}>
      <div>{m.text}</div>
      <time>{new Date(m.created_at * 1000).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</time>
    </div>
  ))}</>;
}

export function FactReplies({ data }: { data: TaskView }) {
  const replies = data.flow_events?.filter(e => e.name === "fact_conflict_confirm") || [];
  return <>{replies.map(e => typeof e.payload.message === "string" && (
    <div className="bubble lx-user-turn" key={e.id}>{e.payload.message}</div>
  ))}</>;
}

function summary(data: TaskView) {
  const { conflict, missing } = factsBySource(data.facts);
  const condition = data.facts.find(f => f.name === "power_condition" && f.acknowledged && !f.forbid);
  const lines = conflict.filter(f => f.acknowledged).map(f => {
    const note = f.name === "power" && condition?.value ? `（${condition.value}）` : "";
    return `${f.label}采用${f.value === f.spec ? "规格书" : "ERP"} ${f.value}${note}`;
  });
  const excluded = missing.filter(f => f.acknowledged && f.forbid).map(f => f.label);
  const filled = missing.filter(f => f.acknowledged && !f.forbid).map(f => f.label);
  if (filled.length) lines.push(`已补充${filled.join("、")}`);
  if (excluded.length) lines.push(`本次不提及${excluded.join("、")}`);
  return lines.join("，");
}

export function FactChat({ data, open, seeSource, operator }: {
  data: TaskView; open: () => void; seeSource: () => void; operator: boolean;
}) {
  const { task, facts, pending_facts: count } = data;
  const { conflict, missing } = factsBySource(facts);
  const pending = missing.filter(f => !f.acknowledged);
  const src = reference(task.sku);
  const confirmed = summary(data);
  const inherited = !!task.source_task_id;
  const readyText = task.task_type === "refresh_image" ? "已沿用定稿文案和商品资料，这次只换场景图。"
    : inherited ? "已沿用美国站的商品资料和禁写项，确认后生成德国站文案。"
    : "资料已核对完毕，可以开始生成了。";
  return (
    <article className="lx-fact-reply">
        <div className="who"><Face id="fact" size={30} /><b>商品资料校验顾问</b></div>
        <div className="lx-answer">
          <p aria-live="polite">{count ? `我已核对 ERP 和规格书，还有 ${count} 项需要${operator ? "你" : "运营"}确认。` : readyText}</p>
          <section className="lx-panel lx-check-request">
            <div className="lx-heading">
              {src && <img className="lx-item-image" src={src} alt="商品参考图" />}
              <div>
                <h3>{task.product_name || task.sku}</h3>
                <small>{[task.sku, facts.find(f => f.name === "ports")?.value].filter(Boolean).join(" · ")}</small>
              </div>
              {inherited && <button className="step-link" onClick={seeSource}>查看来源任务</button>}
            </div>
            {conflict.filter(f => !f.acknowledged).map(f => (
              <div className="lx-pending-row" key={f.name}>
                <b>{f.label}</b><span>ERP <strong>{f.erp}</strong>，规格书 <strong>{f.spec}</strong></span>
              </div>
            ))}
            {!!pending.length && <div className="lx-pending-row">
              <b>缺少资料</b><span>{pending.map(f => f.label).join("、")}</span>
            </div>}
            {confirmed && <p className="lx-confirmed-line">{confirmed}。</p>}
            <div className="lx-heading lx-open-sheet">
              <small>{count ? "缺少的资料可以补充，也可以选择不提及。" : "已保存本次选择"}</small>
              <button className="primary" onClick={open}>{!operator ? "查看校验单" : count ? "打开校验单" : "核对并继续"}</button>
            </div>
          </section>
        </div>
    </article>
  );
}

export function FactReceipt({ data, open }: { data: TaskView; open: () => void }) {
  const note = data.task.source_task_id ? "沿用来源任务的已确认资料。" : summary(data);
  if (!note) return null;
  return (
    <article className="lx-turn">
      <div className="who"><Face id="fact" size={30} /><b>商品资料校验顾问</b></div>
      <div className="lx-answer">
        <p>{note} {data.task.source_task_id ? "" : "已保存为本次任务的商品依据。"}</p>
        <button className="step-link" onClick={open}>查看商品依据</button>
      </div>
    </article>
  );
}

// Only match unambiguous choices for the current SKU. Open questions, negations
// and conflicting values must be resolved in the dialog.
export function parseFactReply(text: string, facts: Fact[]): FactChoice[] {
  const { conflict, missing } = factsBySource(facts);
  const power = conflict.find(f => f.name === "power");
  const command = text.toLowerCase().replace(/\s+/g, "").replace(/[。！!]+$/, "");
  const choices: FactChoice[] = [];
  for (const part of command.split(/[，,；;、]/)) {
    if (/^(?:缺失项|缺少的资料|缺失的资料|其余|其他)(?:全部|都|先)?(?:不提及|不写|略过|跳过)$/.test(part)
        && missing.length) {
      if (missing.some(f => !f.acknowledged) && !choices.some(c => c.name === "missing")) choices.push({ name: "missing", choice: "omit" });
      continue;
    }
    const value = part.replace(/^(?:最高输出|功率)?(?:就用|采用|按照|按|选择|选|用|确认)?/, "").replace(/为准$/, "");
    if (!power || choices.some(c => c.name === "power")) return [];
    const source = (["spec", "erp"] as const).find(key => {
      const label = key === "spec" ? "规格书" : "erp";
      const watts = power[key].toLowerCase();
      return [watts, label, label + watts, label + "的" + watts].includes(value);
    });
    if (!source) return [];
    choices.push({ name: power.name, choice: source });
  }
  return choices;
}
