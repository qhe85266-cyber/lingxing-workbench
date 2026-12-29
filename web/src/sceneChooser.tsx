import { useEffect, useRef, useState } from "react";
import { api, type SceneOption, type SceneOptions } from "./api";

export function SceneChooser({ taskId, cardId, excluded, busy, error, onOptions, onSelect, onClose }: {
  taskId: string;
  cardId: string;
  excluded: number[];
  busy: boolean;
  error: string;
  onOptions: (options: SceneOptions) => void;
  onSelect: (choice: SceneOption) => void;
  onClose: () => void;
}) {
  const [options, setOptions] = useState<SceneOptions>();
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<SceneOption>();
  const chooser = useRef<HTMLElement>(null);
  const closePreview = useRef<HTMLButtonElement>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api.sceneOptions(taskId, cardId, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setOptions(result);
        onOptions(result);
      }
    }).catch(cause => {
      if (!controller.signal.aborted) {
        setLoadError(cause instanceof Error ? cause.message : "暂时无法载入场景图。");
      }
    });
    return () => controller.abort();
  }, [taskId, cardId, attempt, onOptions]);

  useEffect(() => {
    if (options) chooser.current?.scrollIntoView({ block: "nearest" });
  }, [options]);

  useEffect(() => {
    if (!preview) return;
    closePreview.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPreview(undefined);
        previewTrigger.current?.focus();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [preview]);

  const visible = options?.options.filter(option => !excluded.includes(option.variant)) || [];
  return (
    <section ref={chooser} className="lx-panel lx-scene-chooser" aria-label="本地场景示意图">
      <div className="lx-heading">
        <h3>选择同款场景图</h3>
        <button className="quiet" onClick={onClose} disabled={busy}>收起候选</button>
      </div>
      {(error || loadError) && <p className="lx-error" role="alert">{error || loadError}</p>}
      {loadError ? <button className="quiet" onClick={() => {
        setLoadError("");
        setAttempt(n => n + 1);
      }}>重试加载</button>
        : options ? (
          <>
            {visible.length ? <div className="lx-scene-options">
              {visible.map((option, index) => {
                const current = option.variant === options.current_variant;
                return (
                  <div key={option.variant} className="lx-scene-option" data-current={current ? "true" : undefined}>
                    <button className="lx-scene-preview-btn" type="button" aria-label={`预览第${index + 1}张${option.label}场景`}
                      onClick={event => { previewTrigger.current = event.currentTarget; setPreview(option); }}>
                      <img src={option.url} alt="" width={600} height={600} />
                      <span><b>{index + 1}. {option.label}</b><small>{current ? "当前使用" : "预览大图"}</small></span>
                    </button>
                    {!current && <button type="button" className="quiet lx-scene-use" disabled={busy}
                      onClick={() => onSelect(option)}>使用此图</button>}
                  </div>
                );
              })}
            </div> : <p className="lx-muted" role="status">已排除全部候选。请收起后重新选择，或说「换个场景」清除筛选。</p>}
            {visible.length === 1 && <p className="lx-muted">只剩一张候选，仍需明确选择才会应用。</p>}
            <small className="lx-scene-source">本地场景示意图 · 预览不会修改内容</small>
            {preview && <div className="lx-scene-preview-backdrop" role="presentation" onClick={() => setPreview(undefined)}>
              <div className="lx-scene-preview" role="dialog" aria-modal="true" aria-label={`预览${preview.label}场景图`}
                onClick={event => event.stopPropagation()}>
                <div className="lx-heading">
                  <h3>{preview.label}{preview.variant === options.current_variant ? " · 当前使用" : ""}</h3>
                  <button ref={closePreview} type="button" className="quiet" onClick={() => {
                    setPreview(undefined);
                    previewTrigger.current?.focus();
                  }}>关闭预览</button>
                </div>
                <img src={preview.url} alt={`${preview.label}场景图，含已确认叠字`} />
                {preview.variant !== options.current_variant && <button type="button" className="primary" disabled={busy}
                  onClick={() => { setPreview(undefined); onSelect(preview); }}>使用此图</button>}
              </div>
            </div>}
          </>
        ) : <p className="lx-muted" role="status">正在载入同款场景图…</p>}
    </section>
  );
}
