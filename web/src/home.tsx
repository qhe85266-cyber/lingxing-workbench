import { useState } from "react";
import { api } from "./api";
import { CATALOG } from "./catalog";
import { emptyDraft, useApp, type Draft } from "./context";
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
      experts: item.experts.slice(0, 4),
      sku: item.taskType === "localize" ? null : "VL-PB10K",
      files: item.taskType === "localize" ? [] : ["岚川规格书.pdf", "白底参考图.png"],
      designMode: Boolean(item.design),
      taskType: item.taskType || "new_listing",
      sourceId: item.taskType === "localize" ? boot.sources[0]?.id ?? null : null,
    });
  }

  async function send() {
    if (!draft.text.trim()) {
      toast("先写一句要交给专家的话，或点下面的卡片");
      return;
    }
    if (draft.taskType === "localize" && !draft.sourceId) {
      toast("还没有已定稿的美国站内容，请先做完一套再本地化");
      return;
    }
    if (draft.taskType !== "localize" && !draft.sku) {
      apply({ sku: "VL-PB10K", files: ["岚川规格书.pdf", "白底参考图.png"] });
      toast("已挂上 VL-PB10K，再点一次发送");
      return;
    }
    try {
      const view = await api.createTask({
        text: draft.text,
        sku: draft.taskType === "new_listing" ? draft.sku : undefined,
        task_type: draft.taskType,
        source_task_id: draft.sourceId,
        expert_ids: draft.experts,
        model_override: draft.override,
      });
      setDraft(emptyDraft());
      await reload();
      go(`/c/${view.task.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "没有创建成功");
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
          <textarea
            id="composer"
            value={draft.text}
            placeholder="今天帮你处理哪些电商活儿？ @引用文件，/调用技能"
            onChange={(event) => {
              const text = event.target.value;
              setDraft({ ...draft, text });
              setAt(text.endsWith("@"));
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send();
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
                    调取 VL-PB10K 商品参数
                  </button>
                  <button type="button" onClick={() => apply({ files: [...draft.files, "岚川规格书.pdf"] })}>
                    上传规格书
                  </button>
                  <button type="button" onClick={() => apply({ files: [...draft.files, "白底参考图.png"] })}>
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
              <button className="send" type="button" onClick={send} aria-label="发送">
                ↑
              </button>
            </div>
          </div>
        </div>
        <div className="tabs">
          {TABS.map((item) => (
            <button key={item.id} type="button" className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)}>
              {item.name}
            </button>
          ))}
        </div>
        <div className="shortcuts">
          {TAB_CARDS[tab].map((id) => {
            const item = CATALOG.find((expert) => expert.id === id)!;
            const label = tab === "ops" ? HOME_LABEL[id] : item.name;
            const photo = id === "design" || id === "tiktok-video" ? "/photos/scene.jpg" : "/photos/hero.jpg";
            return (
              <button key={id} type="button" className="shortcut" onClick={() => useCard(id)}>
                <img src={photo} alt="" />
                <span>{label}</span>
                <span className="arrow">›</span>
              </button>
            );
          })}
        </div>
      </div>
      {paramsOpen && <SkuParams onClose={() => setParamsOpen(false)} onUse={() => { apply({ sku: "VL-PB10K", files: ["岚川规格书.pdf", "白底参考图.png"] }); setParamsOpen(false); toast("已从领星 ERP 调出 VL-PB10K，发送后去校验单确认功率"); }} />}
    </div>
  );
}

const SKU_PARAMS = [
  ["品类", "移动电源", "ERP 与规格书一致"],
  ["容量", "10000mAh", "ERP 与规格书一致"],
  ["最大输出", "ERP 20W / 规格书 30W", "冲突，要人确认，不能让模型选"],
  ["重量", "180g", "ERP 与规格书一致"],
  ["尺寸", "10.2×6.8×1.6cm", "ERP 与规格书一致"],
  ["接口", "1×USB-C（输入/输出），1×USB-A", "ERP 与规格书一致"],
  ["材质", "阻燃 PC", "ERP 与规格书一致"],
  ["认证", "空", "缺失。正文禁止写认证"],
  ["包装清单", "移动电源×1，C to C 线×1，说明书×1", "ERP 与规格书一致"],
  ["适用场景", "通勤、出行", "ERP 与规格书一致"],
];

function SkuParams(props: { onClose: () => void; onUse: () => void }) {
  return (
    <div className="modal-back" role="dialog" aria-label="商品参数" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <h3>VL-PB10K 岚川 10000mAh 移动电源</h3>
        <table className="table">
          <thead>
            <tr>
              <th>参数</th>
              <th>调出的值</th>
              <th>对照</th>
            </tr>
          </thead>
          <tbody>
            {SKU_PARAMS.map(([label, value, note]) => (
              <tr key={label} className={note.startsWith("冲突") || note.startsWith("缺失") ? "bad" : ""}>
                <td>{label}</td>
                <td>{value}</td>
                <td>{note}</td>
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
