import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { api, type EnterpriseDocument, type EnterpriseResult, type EnterpriseView } from "./api";
import { useApp } from "./context";
import "./task.css";

export function EnterpriseChat({ id }: { id: string }) {
  const { boot, go, reload } = useApp();
  const [view, setView] = useState<EnterpriseView>();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [analysisId, setAnalysisId] = useState<string>();
  const end = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const analysis = view?.messages.find(message => message.id === analysisId)?.payload;

  function suggest(text: string) {
    setInput(text);
    composer.current?.focus();
  }
  useEffect(() => {
    setView(undefined);
    setAnalysisId(undefined);
    let active = true;
    api.enterpriseView(id).then(data => { if (active) { setView(data); setError(""); } })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : "无权读取此会话"); });
    return () => { active = false; };
  }, [id, boot.me.id]);
  const lastMessage = view?.messages.slice(-1)[0]?.id;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [lastMessage]);

  async function send(text = input) {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const next = await api.enterpriseAsk(id, text.trim());
      setView(next); setInput(""); setError("");
      const reply = next.messages[next.messages.length - 1];
      if (reply?.payload.chart) setAnalysisId(current => current ? reply.id : undefined);
      void reload();
    } catch (err) { setError(err instanceof Error ? err.message : "查询失败"); }
    finally { setBusy(false); }
  }
  if (!view) return <div className="page">{error || "正在打开经营问答…"}</div>;
  return <div className="lx-task enterprise-chat">
    <header className="lx-top"><div className="lx-width lx-heading">
      <div className="lx-identity"><h2>{view.conversation.title}</h2><span>经营问答 · {view.conversation.store} · 本地样例</span></div>
      {view.conversation.linked_task && <button className="quiet" onClick={() => go(`/c/${view.conversation.linked_task}`)}>返回关联商品任务</button>}
    </div></header>
    <div className={analysis ? "enterprise-workspace has-analysis" : "enterprise-workspace"}>
    <section className="enterprise-conversation" aria-label="经营问答">
    <div className="lx-scroll"><div className="lx-thread" aria-label="经营问答对话">
      {view.messages.map(msg => <div className={msg.speaker === "user" ? "enterprise-user" : "enterprise-answer"} key={msg.id}>
        {msg.speaker === "user" ? msg.text : <>
          <Answer result={msg.payload} store={view.conversation.store} />
          {msg.payload.chart && <button type="button" className="enterprise-analysis-link"
            aria-expanded={analysisId === msg.id} onClick={() => setAnalysisId(current => current === msg.id ? undefined : msg.id)}>
            <span>查看分析 <small>{msg.payload.metric === "flows" ? "成功退款流水" : "成功退款订单"}</small></span><span aria-hidden="true">↗</span>
          </button>}
          {msg.payload.clarify?.map(choice => <button className="quiet" key={choice} onClick={() => void send(choice)}>{choice}</button>)}
        </>}
      </div>)}
      <div ref={end} />
    </div></div>
    <footer className="lx-bottom lx-thread-dock"><div className="lx-width">
      {error && <p role="alert">{error}</p>}
      <div className="lx-suggestions"><button className="quiet" onClick={() => suggest("只看成功流水呢")}>只看成功流水呢</button>
        <button className="quiet" onClick={() => suggest("德国站退款怎么算")}>德国站退款怎么算</button></div>
      <form className="lx-compose" onSubmit={e => { e.preventDefault(); void send(); }}><textarea ref={composer} aria-label="回复经营问答" onKeyDown={event => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          void send();
        }
      }} value={input} onChange={e => setInput(e.target.value)}
        placeholder="继续问指标、日期或统计口径" rows={2} disabled={busy} /><button type="submit" className="send" disabled={busy || !input.trim()}>↑</button></form>
    </div></footer>
    </section>
    {analysis && <Analysis result={analysis} store={view.conversation.store}
      close={() => setAnalysisId(undefined)} suggest={suggest} />}
    </div>
  </div>;
}

function Answer({ result, store }: { result: EnterpriseResult; store: string }) {
  const current = result.chart?.find(row => row.day === result.day);
  const previous = result.chart?.find(row => row.day !== result.day);
  const unit = result.metric === "flows" ? "条成功退款流水" : "笔成功退款订单";
  const rule = result.citations?.find(doc => doc.id === (result.metric === "flows" ? "refund-ledger" : "ops-daily"));

  if (current && current.value !== null) {
    const difference = previous?.value == null ? null : current.value - previous.value;
    const row = (item: typeof current) => <li key={item.day}>{item.day} <strong>{item.value} {unit}</strong></li>;
    return <div className="enterprise-bubble enterprise-metric">
      <p className="enterprise-metric-scope">{store} · {current.day}</p>
      <p className="enterprise-conclusion"><strong>{current.value}</strong> {unit}
        <Citation number={1} label="本日数据" evidence={<ul className="enterprise-evidence-rows">{row(current)}</ul>} />
      </p>
      {previous && difference !== null && <p>较前一日{difference === 0 ? "持平" : `${difference > 0 ? "增加" : "减少"} ${Math.abs(difference)} ${result.metric === "flows" ? "条" : "笔"}`}
        <Citation number={2} label="两日对比" evidence={<ul className="enterprise-evidence-rows">{row(previous)}{row(current)}</ul>} />
      </p>}
      {rule && <p className="enterprise-result-meta">{result.metric === "flows" ? "按店铺当地成功时间逐笔统计" : "按店铺当地成功日统计，同一订单当日去重"}
        <Citation number={difference !== null ? 3 : 2} label="统计口径" document={rule} />
      </p>}
    </div>;
  }

  const documents = result.citations ?? [];
  const conflict = result.answer.includes("生效版本不明");
  if (!current && documents.length && !result.clarify && !result.answer.startsWith("请")) {
    return <div className="enterprise-bubble">
      {conflict && <p className="enterprise-conclusion">{result.answer}</p>}
      {documents.map((doc, index) => <p key={`${doc.id}-${doc.version}`} className={index === 0 && !conflict ? "enterprise-conclusion" : undefined}>
        {conflict ? `${doc.title} · ${doc.version}` : doc.body.split("。")[0] + "。"}
        <Citation number={index + 1} label={doc.title} document={doc} />
      </p>)}
      {!conflict && result.answer.includes("现有证据未说明德国站专项差异") && <p className="enterprise-result-meta">当前资料没有说明德国站专项差异。</p>}
    </div>;
  }
  return <div className="enterprise-bubble"><p className="enterprise-conclusion">{result.answer}
    {current && <Citation number={1} label="数据同步状态" evidence={<p>{current.day} · {current.state}{result.watermark && ` · 最近更新 ${result.watermark}`}</p>} />}
  </p></div>;
}

function Analysis({ result, store, close, suggest }: {
  result: EnterpriseResult; store: string; close: () => void; suggest: (text: string) => void;
}) {
  const rows = result.chart ?? [];
  const max = Math.max(1, ...rows.map(row => row.value ?? 0));
  const title = result.metric === "flows" ? "成功退款流水" : "成功退款订单";
  return <aside className="enterprise-analysis" aria-label="数据分析">
    <header className="enterprise-analysis-header">
      <div><small>{store} · 数据分析</small><h2>{title}</h2></div>
      <button className="quiet" type="button" onClick={close}>收起分析</button>
    </header>
    <div className="enterprise-analysis-content">
      <section className="enterprise-chart" aria-label="按日对比">
        <h3>按日对比</h3>
        {rows.map(row => <div className="enterprise-chart-row" key={row.day}>
          <time dateTime={row.day}>{row.day.slice(5)}</time>
          <div className="enterprise-chart-track" aria-hidden="true"><span style={{ width: `${(row.value ?? 0) / max * 100}%` }} /></div>
          <strong>{row.value ?? row.state}</strong>
        </div>)}
        {result.watermark && <small>数据更新于 {result.watermark}</small>}
      </section>
      {result.definition && <p className="enterprise-analysis-rule">{result.definition}</p>}
      {!!result.details?.length && <section className="enterprise-analysis-table">
        <h3>授权流水明细</h3>
        <table className="table"><thead><tr><th>退款流水</th><th>订单号</th><th>成功时间</th></tr></thead>
        <tbody>{result.details.map(row => <tr key={row.refund_id}><td>{row.refund_id}</td><td>{row.order_id}</td><td>{row.success_at}</td></tr>)}</tbody></table>
      </section>}
      <div className="lx-suggestions"><button type="button" className="quiet" onClick={() => suggest(
        result.metric === "flows" ? "仍按订单数看呢？" : "只看成功流水呢？",
      )}>{result.metric === "flows" ? "改看订单数" : "改看流水数"}</button>
      <button type="button" className="quiet" onClick={() => suggest("那前天呢？")}>看前天</button></div>
    </div>
  </aside>;
}

function Citation({ number, label, document, evidence }: {
  number: number; label: string; document?: EnterpriseDocument; evidence?: ReactNode;
}) {
  const id = useId();
  const panel = useRef<HTMLSpanElement>(null);
  const [source, setSource] = useState<EnterpriseDocument>();
  const [error, setError] = useState(false);

  return <span className="enterprise-citation">
    <button type="button" className="enterprise-citation-mark" {...{ popovertarget: id }}
      aria-label={`引用 ${number} · ${label}`} onClick={event => {
        const target = panel.current;
        if (!target || target.matches(":popover-open")) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const width = Math.min(340, window.innerWidth - 24);
        target.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
        const above = window.innerHeight - rect.bottom < 200 && rect.top > 200;
        target.style.top = above ? "auto" : `${rect.bottom + 8}px`;
        target.style.bottom = above ? `${window.innerHeight - rect.top + 8}px` : "auto";
        if (document) {
          setSource(undefined);
          setError(false);
          void api.enterpriseSource(document).then(setSource).catch(() => setError(true));
        }
      }}>{number}</button>
    <span ref={panel} id={id} {...{ popover: "auto" }} className="enterprise-citation-panel" aria-label={label}>
      {evidence ? <><strong>{label}</strong>{evidence}</> : source ? <>
        <strong>{source.title}</strong><small>第 {source.section} 节 · {source.version}</small>
        <span className="enterprise-excerpt">{source.body.split("。")[0]}。</span>
      </> : error ? <span role="alert">暂时无法查看这条引用。</span> : <span role="status">正在加载引用…</span>}
    </span>
  </span>;
}
