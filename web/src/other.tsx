import { useEffect, useState } from "react";
import { api, type Report, type TaskBrief } from "./api";
import { catalogByPlatform, type CatalogExpert } from "./catalog";
import { CHARGER_FILES, DEFAULT_SKU, useApp } from "./context";
import { AppTile, Face, KnowledgeScene, NavIcon } from "./icons";
import { nodeNames, tierNames } from "./taskContent";
import "./report.css";

const FILTERS = [
  ["all", "全部"],
  ["video", "AI视频生成"],
  ["amazon", "亚马逊电商运营"],
  ["tiktok", "TikTok电商运营"],
  ["other", "其他电商运营"],
  ["service", "电商专业客服"],
];

const EXPERT_LINE: Record<string, string> = {
  fact: "对照领星 ERP 和规格书，标出冲突和缺失，参数由人确认。",
  copy: "按已确认的参数，写亚马逊标题和五点。",
  design: "保留商品主体，出主图和场景图，卖点文字后期贴上。",
  review: "核对参数、禁用词，以及图片是不是这件商品。",
  local: "按目标站点改写标题和五点，不逐句直译。",
  "tiktok-video": "把商品做成 TikTok 短视频的脚本和画面。",
  "select-research": "看竞品和关键词，判断这款值不值得做。",
  creator: "找达人合作，整理寄样和内容要求。",
};

function expertLine(id: string, duties: string[]) {
  return EXPERT_LINE[id] || duties[0] || "";
}

const SKILL_LINE: Record<string, string> = {
  erp: "按 SKU 调取商品规格、功率和接口信息。",
  confirm: "把人选的参数写回这套商品，之后文案只能用这些。",
  bullets: "只用已确认的参数写标题和五点。",
  rewrite: "只改其中一条卖点，其余不动。",
  subject: "对照参考图复核机身、接口数量和类型。",
  image_edit: "切换同款商品的场景、视角或贴字，已通过的文案保持不变。",
  review: "检查禁用词、参数，以及图片是否对得上商品。",
  export: "导出 Excel，或模拟推送到领星 ERP 草稿。",
};

function skillLine(id: string, detail: string) {
  return SKILL_LINE[id] || detail;
}

const STORE_LINE: Record<string, string> = {
  lingxing: "商品资料和 Listing 草稿从领星进出。",
  amazon: "美国站和德国站的 Listing 经领星同步。",
  tiktok: "TikTok Shop 的标题和卖点经领星同步。",
  walmart: "接上之后，可以按沃尔玛的字段出内容。",
  shopify: "接上之后，可以把定稿同步到独立站。",
};

export function Experts() {
  const { boot, draft, setDraft, go, toast, reload } = useApp();
  const [filter, setFilter] = useState("amazon");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", duties: "核对卖点顺序", sop: "快充必须放在第一条。" });
  const list = catalogByPlatform(filter, q);

  function toggle(id: string) {
    setPicked((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 4) {
        toast("一条任务最多四位专家");
        return prev;
      }
      return [...prev, id];
    });
  }

  function handoff() {
    if (picked.length === 0) {
      toast("先点选下面的专家");
      return;
    }
    const chosen = list.length ? picked : picked;
    const items = chosen.map((id) => list.find((item) => item.id === id) || catalogByPlatform("all", "").find((item) => item.id === id)).filter(Boolean) as CatalogExpert[];
    const experts = [...new Set(items.flatMap((item) => item.experts))].slice(0, 4);
    const first = items[0];
    setDraft({
      ...draft,
      text: first.prompt,
      experts,
      sku: first.taskType === "localize" ? null : DEFAULT_SKU,
      files: first.taskType === "localize" ? [] : CHARGER_FILES,
      designMode: items.some((item) => item.design),
      taskType: first.taskType || "new_listing",
      sourceId: first.taskType === "localize" ? boot.sources[0]?.id ?? null : null,
    });
    go("/");
  }

  return (
    <div className="page">
      <h2 className="page-title">跨境专家</h2>
      <div className="hero-banner">
        <div className="intro">
          <h3>把任务交给专职专家</h3>
          <p className="card-desc">按平台和专长选人，把这套商品交给对应的人做。</p>
        </div>
        <button type="button" className="mini-card" onClick={() => setOpen(true)}>
          <b>✦ AI 创建</b>
          <span className="card-desc">按岗位职责组一个自己的专家。</span>
        </button>
        <button type="button" className="mini-card" onClick={handoff}>
          <b>◎ 精选专家</b>
          <span className="card-desc">把选中的专家和商品资料带回对话。</span>
        </button>
      </div>
      <div className="filters">
        {FILTERS.map(([id, label]) => (
          <button key={id} className={filter === id ? "filter active" : "filter"} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
        <input className="search" placeholder="搜索专家名称或描述" value={q} onChange={(event) => setQ(event.target.value)} />
      </div>
      <div className="cards-3">
        {list.map((expert) => (
          <button key={expert.id} type="button" className={picked.includes(expert.id) ? "expert-card selected" : "expert-card"} onClick={() => toggle(expert.id)}>
            <div className="who">
              <Face id={expert.id} />
              <b>{expert.name}</b>
            </div>
            <p className="card-desc">{expertLine(expert.id, expert.duties)}</p>
            <div className="uses">{expert.uses}</div>
          </button>
        ))}
        {list.length === 0 && <p className="muted">没有匹配的专家</p>}
      </div>
      {open && (
        <div className="modal-back">
          <div className="modal">
            <h3>AI 创建</h3>
            <div className="form">
              <input placeholder="专家名称" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
              <textarea placeholder="职责，一行一条，最多三条" value={form.duties} onChange={(event) => setForm({ ...form, duties: event.target.value })} />
              <textarea placeholder="工作方法 / SOP" value={form.sop} onChange={(event) => setForm({ ...form, sop: event.target.value })} />
            </div>
            <div className="modal-foot">
              <button className="quiet" onClick={() => setOpen(false)}>
                关闭
              </button>
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await api.expert({ name: form.name, duties: form.duties.split("\n"), sop: form.sop, platform: "amazon" });
                    await reload();
                    setOpen(false);
                    toast("已出现在本空间专家列表。生成类任务仍会保留资料校验。");
                  } catch (error) {
                    toast(error instanceof Error ? error.message : "没有保存");
                  }
                }}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const LOCAL_MODELS = [
  { id: "local-qwen", name: "本机模型", detail: "Qwen2.5 0.5B · 本机", current: true },
  { id: "ollama", name: "Ollama", detail: "接入本机已安装的模型", current: false },
];

const CLOUD_GROUPS = [
  {
    vendor: "OpenAI",
    models: [
      { id: "gpt-6-2-sol", name: "GPT-6.2 Sol", code: "gpt-6.2-sol" },
      { id: "gpt-6-2-astra", name: "GPT-6.2 Astra", code: "gpt-6.2-astra" },
      { id: "gpt-6-1-terra", name: "GPT-6.1 Terra", code: "gpt-6.1-terra" },
      { id: "gpt-5-3-codex", name: "GPT-5.3-Codex", code: "gpt-5.3-codex" },
    ],
  },
  {
    vendor: "DeepSeek",
    models: [
      { id: "ds-v41-flash", name: "DeepSeek V4.1 Flash", code: "deepseek-v4-flash" },
      { id: "ds-v4-pro", name: "DeepSeek V4 Pro", code: "deepseek-v4-pro" },
    ],
  },
];

export function Models() {
  const { boot, toast, reload } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const [endpoint, setEndpoint] = useState("");

  function configure(id: string) {
    const found = boot.providers.find((item) => item.id === id);
    setEndpoint(found?.endpoint || "");
    setOpen(id);
  }

  return (
    <div className="page model-page">
      <div className="model-head">
        <div>
          <h2>模型设置</h2>
          <p>选择本机模型，或填入服务商的 API 密钥并测试连接。</p>
        </div>
        <button className="primary" type="button" onClick={() => configure("gpt-6-2-sol")}>
          + 添加 API 模型
        </button>
      </div>
      <section className="model-card">
        <h3><span className="spark">✧</span> 当前与本机模型</h3>
        {LOCAL_MODELS.map((item) => (
          <div className="model-row" key={item.id}>
            <div className="grow">
              <b>{item.name}</b>
              <small>{item.detail}</small>
            </div>
            {item.current ? <span className="tag-now">当前模型</span> : <button className="cfg-btn" type="button" onClick={() => configure(item.id)}>配置</button>}
          </div>
        ))}
      </section>
      <h3 className="model-section">可接入的第三方模型</h3>
      <p className="model-note">预设提供模型 ID 和接口地址。配置成功后即可在对话中切换。</p>
      <div className="cards-2">
        {CLOUD_GROUPS.map((group) => (
          <section className="model-card" key={group.vendor}>
            <h3>{group.vendor}</h3>
            {group.models.map((item) => (
              <div className="model-row" key={item.id}>
                <div className="grow">
                  <b>{item.name}</b>
                  <small>{item.code}</small>
                </div>
                <button className="cfg-btn" type="button" onClick={() => configure(item.id)}>配置</button>
              </div>
            ))}
          </section>
        ))}
      </div>
      {open && (
        <div className="modal-back">
          <div className="modal">
            <h3>配置</h3>
            <div className="form">
              <input value={endpoint} onChange={(event) => setEndpoint(event.target.value)} placeholder="接口地址" />
              <input value={secret} onChange={(event) => setSecret(event.target.value)} placeholder="密钥，保存后只留后四位" />
            </div>
            <div className="modal-foot">
              <button className="quiet" onClick={() => setOpen(null)}>
                关闭
              </button>
              <button
                className="primary"
                onClick={async () => {
                  try {
                    const res = await api.testModel(open, { endpoint, secret });
                    toast(res.message);
                    setSecret("");
                    setOpen(null);
                    reload();
                  } catch (error) {
                    toast(error instanceof Error ? error.message : "测试没通过");
                  }
                }}
              >
                测试连接
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const STORES = [
  { id: "lingxing", tile: "shop", name: "领星 ERP", state: "已连接", scene: "brand" },
  { id: "amazon", tile: "amazon", name: "Amazon", state: "经领星同步", scene: "rule" },
  { id: "tiktok", tile: "tiktok", name: "TikTok Shop", state: "经领星同步", scene: "example" },
  { id: "walmart", tile: "rule", name: "Walmart", state: "未连接", scene: "glossary" },
  { id: "shopify", tile: "brand", name: "Shopify", state: "未连接", scene: "banned" },
];

export function Connectors() {
  const { boot, go, setDraft, draft } = useApp();
  const [active, setActive] = useState(STORES[0]);
  return (
    <div className="page">
      <h2 className="page-title">连接器</h2>
      <p className="page-lead">连接店铺和领星 ERP，商品参数从这里调出。</p>
      <div className="kb-row">
        {STORES.map((store) => (
          <button key={store.id} type="button" className={active.id === store.id ? "kb-tile on" : "kb-tile"} onClick={() => setActive(store)}>
            {store.id === "lingxing" ? <AppTile name="shop" /> : <img className="brand-logo" src={`/agents/${store.id === "tiktok" ? "tiktok" : store.id}.png`} alt="" />}
            <span>{store.name}</span>
            <small className="muted">{store.state}</small>
          </button>
        ))}
      </div>
      <div className="kb-stage">
        <KnowledgeScene kind={active.scene} />
        <div>
          <b>{active.name}</b>
          <p className="kb-line">{active.id === "lingxing" ? `${boot.workspace.name} 已授权` : active.state}</p>
          <p className="card-desc">{STORE_LINE[active.id]}</p>
          <button
            className="primary"
            type="button"
            onClick={() => {
              setDraft({
                ...draft,
                text: active.id === "tiktok" ? "把这个 SKU 写成 TikTok 商品标题和三条卖点。先校验资料。" : "从领星导入这个 SKU，先校验资料，再写标题和五点。",
                sku: DEFAULT_SKU,
                files: CHARGER_FILES,
                experts: ["fact", "copy", "review"],
                taskType: "new_listing",
              });
              go("/");
            }}
          >
            用这个连接导入商品
          </button>
        </div>
      </div>
    </div>
  );
}

const KB_KINDS = [
  { kind: "tone", tile: "brand", scene: "brand", title: "品牌语气", line: "快充优先，不写夸张比较" },
  { kind: "banned", tile: "banned", scene: "banned", title: "禁用词", line: "best、#1、未经确认的认证" },
  { kind: "glossary", tile: "glossary", scene: "glossary", title: "术语表", line: "德国站用 Ladegerät 表示充电器，保留单口使用条件" },
  { kind: "site_rule", tile: "rule", scene: "rule", title: "站点规则", line: "美国站五点，每条不超过 200 字" },
  { kind: "example", tile: "example", scene: "example", title: "优秀样例", line: "最高功率与对应接口、使用条件一起表述" },
];

export function Knowledge() {
  const { boot, toast, reload } = useApp();
  const [body, setBody] = useState("");
  const [active, setActive] = useState("tone");
  const canEdit = boot.me.role === "implementer";
  const current = KB_KINDS.find((item) => item.kind === active) || KB_KINDS[0];
  const record = boot.knowledge.find((item) => item.kind === active);
  return (
    <div className="page">
      <h2 className="page-title">跨境知识库</h2>
      <p className="page-lead">品牌语气、禁用词、术语和站点规则，生成时自动带上。</p>
      <div className="kb-row">
        {KB_KINDS.map((item) => (
          <button key={item.kind} type="button" className={active === item.kind ? "kb-tile on" : "kb-tile"} onClick={() => setActive(item.kind)}>
            <AppTile name={item.tile} />
            <span>{item.title}</span>
          </button>
        ))}
      </div>
      <div className="kb-stage">
        <KnowledgeScene kind={current.scene} />
        <div>
          <div className="who">
            <AppTile name={current.tile} size={36} />
            <div>
              <b>{record?.title || current.title}</b>
            </div>
          </div>
          <p className="kb-line">{current.line}</p>
        </div>
      </div>
      <h3>模板四层</h3>
      <div className="kb-layers">
        {boot.layers.map((layer, index) => (
          <div key={layer.id} className="kb-layer">
            <AppTile name={index === 3 ? "shop" : index === 2 ? "amazon" : index === 1 ? "tiktok" : "layer"} size={40} />
            <div>
              <b>0{index + 1} {layer.name}</b>
              <div className="card-desc">{layer.body}</div>
            </div>
          </div>
        ))}
      </div>
      {canEdit && (
        <div className="plain-card" style={{ marginTop: 14 }}>
          <b>补充禁用词</b>
          <div className="form">
            <input value={body} placeholder="例如 compact" onChange={(event) => setBody(event.target.value)} />
            <button
              className="primary"
              type="button"
              onClick={async () => {
                try {
                  await api.knowledge({ kind: "banned", title: "补充禁用词", body });
                  setBody("");
                  setActive("banned");
                  await reload();
                  toast("已发布。下一次生成会把它算进规则引擎。");
                } catch (error) {
                  toast(error instanceof Error ? error.message : "没有发布");
                }
              }}
            >
              发布到客户层
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Workbench() {
  const { go } = useApp();
  const [tasks, setTasks] = useState<TaskBrief[]>([]);
  useEffect(() => {
    api.tasks().then((res) => setTasks(res.tasks));
  }, []);
  const cols = [
    ["待确认事实", tasks.filter((task) => task.status === "draft" || task.status === "awaiting_facts")],
    ["生成与修改", tasks.filter((task) => ["generating", "ready_to_edit", "failed"].includes(task.status))],
    ["待审核或定稿", tasks.filter((task) => ["in_review", "approved"].includes(task.status))],
    ["已定稿", tasks.filter((task) => ["finalized", "exported"].includes(task.status))],
  ] as const;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">工作台</h2>
          <p className="page-lead">按校验、生成、审核、定稿看每套内容走到哪一步。</p>
        </div>
        <button className="primary" type="button" onClick={() => go("/report")}>月度报告</button>
      </div>
      <div className="stats">
        {cols.map(([label, rows], index) => (
          <button key={label} type="button" className="stat stat-btn" onClick={() => go(rows[0] ? `/c/${rows[0].id}` : "/report")}>
            <AppTile name={["rule", "amazon", "banned", "shop"][index]} size={36} />
            <span className="muted">{label}</span>
            <b>{rows.length}</b>
          </button>
        ))}
      </div>
      <div className="schedule-list" style={{ marginTop: 16 }}>
        {tasks.slice(0, 8).map((task) => (
          <button key={task.id} type="button" className="schedule-row" onClick={() => go(`/c/${task.id}`)}>
            <Face id={task.site === "amazon_de" ? "local" : "copy"} size={36} />
            <div>
              <b>{task.title}</b>
              <div className="muted">{task.sku} · {task.site === "amazon_de" ? "德国站" : "美国站"}</div>
            </div>
            <span className="pill">{task.status_label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const SKILL_TILE: Record<string, string> = {
  erp: "shop",
  confirm: "rule",
  bullets: "amazon",
  rewrite: "brand",
  subject: "example",
  image_edit: "tiktok",
  review: "banned",
  export: "layer",
};

export function Skills() {
  const { boot, go, setDraft, draft } = useApp();
  return (
    <div className="page">
      <h2 className="page-title">跨境技能市场</h2>
      <p className="page-lead">把重复的 Listing 动作收成技能，生成时直接调用。</p>
      <div className="skill-grid">
        {boot.skills.map((skill) => (
          <button
            key={skill.id}
            type="button"
            className="skill-card"
            onClick={() => {
              setDraft({
                ...draft,
                text: skill.detail,
                experts: skill.id.includes("image") || skill.id === "subject" ? ["fact", "design", "review"] : ["fact", "copy", "review"],
                sku: DEFAULT_SKU,
                files: CHARGER_FILES,
                designMode: skill.id === "image_edit" || skill.id === "subject",
                taskType: "new_listing",
              });
              go("/");
            }}
          >
            <AppTile name={SKILL_TILE[skill.id] || "book"} size={48} />
            <b>{skill.name}</b>
            <span className="card-desc">{skillLine(skill.id, skill.detail)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Team() {
  const { boot, go, setDraft, draft } = useApp();
  const ids = ["fact", "copy", "design", "review"];
  return (
    <div className="page">
      <h2 className="page-title">我的专家团队</h2>
      <p className="page-lead">校验、文案、出图、审核四位接力，完成一套 Listing。</p>
      <div className="cards-2">
        {boot.experts
          .filter((expert) => ids.includes(expert.id) || expert.custom)
          .map((expert) => (
            <div key={expert.id} className="plain-card team-card">
              <div className="feature-head">
                <Face id={expert.id} size={36} />
                <b>{expert.name}</b>
                <button
                className="ghost"
                type="button"
                onClick={() => {
                  const experts = expert.id === "design" ? ["fact", "design", "review"] : expert.id === "copy" ? ["fact", "copy", "review"] : ["fact", "copy", "design", "review"];
                  setDraft({
                    ...draft,
                    text: "给这个 SKU 做一套美国站 Listing。先校验资料。",
                    experts,
                    sku: DEFAULT_SKU,
                    files: CHARGER_FILES,
                    taskType: "new_listing",
                    designMode: expert.id === "design",
                  });
                  go("/");
                }}
              >
                交给这位
              </button>
              </div>
              <p className="card-desc">{expertLine(expert.id, expert.duties)}</p>
            </div>
          ))}
      </div>
    </div>
  );
}

export function Schedules() {
  const [items, setItems] = useState([
    { id: 1, name: "每周一复盘驳回原因", when: "周一 09:30", on: true },
    { id: 2, name: "每月 1 日生成使用报告", when: "每月 1 日 10:00", on: true },
  ]);
  const [name, setName] = useState("大促前检查禁用词");
  return (
    <div className="page">
      <h2 className="page-title">定时任务</h2>
      <p className="page-lead">到点提醒复盘和出月报，不改动已经定稿的内容。</p>
      <div className="schedule-list">
        {items.map((item) => (
          <div key={item.id} className="schedule-row">
            <AppTile name="rule" size={40} />
            <div>
              <b>{item.name}</b>
              <div className="muted">{item.when}</div>
            </div>
            <button type="button" className={item.on ? "switch on" : "switch"} onClick={() => setItems((prev) => prev.map((row) => row.id === item.id ? { ...row, on: !row.on } : row))} aria-label="开关">
              <span />
            </button>
            <button type="button" className="quiet" onClick={() => setItems((prev) => prev.filter((row) => row.id !== item.id))}>删除</button>
          </div>
        ))}
      </div>
      <div className="plain-card" style={{ marginTop: 14, maxWidth: 520 }}>
        <div className="form">
          <input value={name} onChange={(event) => setName(event.target.value)} />
          <button
            className="primary"
            type="button"
            onClick={() => {
              if (!name.trim()) return;
              setItems((prev) => [...prev, { id: Date.now(), name: name.trim(), when: "明天 09:00", on: true }]);
              setName("");
            }}
          >
            新建定时任务
          </button>
        </div>
      </div>
    </div>
  );
}

function ReportEntry({ task }: { task: Report["session"]["tasks"][number] }) {
  const { go } = useApp();
  const first = task.first_pass == null ? "首轮待判定" : task.first_pass ? "首轮可用" : "首轮未通过";
  const changed = task.initial !== task.latest;
  return (
    <details className="report-task">
      <summary>
        <span>{task.title}</span>
        <span className="report-status">{task.status_label} · {first}</span>
        <b>¥{task.cost.toFixed(2)}</b>
      </summary>
      {task.rejections.map((reason, i) => (
        <p className="status-wait" key={i}>第 {i + 1} 次驳回 · {reason}</p>
      ))}
      {changed && (
        <div className="report-diff">
          <div><b>首稿</b><p>{task.initial}</p></div>
          <div><b>当前版本</b><p>{task.latest}</p></div>
        </div>
      )}
      {task.calls.length > 0 && (
        <table className="table">
          <thead><tr><th>步骤</th><th>模型档位</th><th>执行情况</th><th>模拟费用</th></tr></thead>
          <tbody>
            {task.calls.map((call, i) => (
              <tr key={i}>
                <td>{nodeNames[call.node] || call.node}</td>
                <td>{tierNames[call.tier] || call.tier}</td>
                <td>
                  {call.retry_index > 0 ? `重试 ${call.retry_index}` : "执行"}
                  {call.escalated && " · 升档"}
                </td>
                <td>¥{call.cost.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row-actions">
        <button type="button" className="ghost" onClick={() => go(`/c/${task.id}`)}>查看任务详情</button>
      </div>
    </details>
  );
}

export function Report() {
  const { boot, toast, reload } = useApp();
  const [report, setReport] = useState<Report | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const result = await api.report();
        if (live) {
          setReport(result);
          setError("");
        }
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "无法加载使用报告");
      }
    };
    load();
    window.addEventListener("focus", load);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
    };
  }, [boot.members.length]);
  if (!report) return <div className="page">{error || "正在汇总使用数据…"}</div>;
  const max = Math.max(1, ...report.reasons.map((item) => item.count));
  const canInvite = boot.me.role === "implementer";
  const { session } = report;
  return (
    <div className="page report-page">
      <h2 className="page-title">使用报告 · {boot.workspace.name}</h2>
      <p className="page-lead">工作区自上次重置以来的生成任务，按演示单价计算模型费用。</p>
      {error && <p role="alert" className="status-wait">{error}</p>}
      <div className="stats">
        <div className="stat">
          <span className="muted">已定稿</span>
          <b>{session.qualified} 套</b>
          共 {session.generated} 套进入生成
        </div>
        <div className="stat">
          <span className="muted">首轮可用率</span>
          <b>{session.first_pass_rate == null ? "—" : `${Number((session.first_pass_rate * 100).toFixed(1))}%`}</b>
          {session.first_pass_count} 套可用{session.pending > 0 && ` · ${session.pending} 套待判定`}
        </div>
        <div className="stat">
          <span className="muted">累计模型费</span>
          <b>¥{session.total_cost.toFixed(2)}</b>
          含重试 {session.retry_count} 次
        </div>
        <div className="stat">
          <span className="muted">每套合格内容模型费</span>
          <b>{session.cost_per_qualified == null ? "—" : `¥${session.cost_per_qualified.toFixed(2)}`}</b>
          累计模型费 ÷ 已定稿套数
        </div>
      </div>
      <div className="plain-card report-list">
        <h3>任务明细</h3>
        {session.generated === 0 ? (
          <p>首次生成后，这里会显示各步骤费用、文案修订和人工驳回记录。</p>
        ) : (
          <>
            <p>首轮纳入生成失败的任务。仅修正格式和句末标点可计为小改，重试成功仍保留首轮结果。</p>
            {session.tasks.map((task) => <ReportEntry key={task.id} task={task} />)}
          </>
        )}
      </div>
      <div className="plain-card report-project">
        <h3>项目验收口径</h3>
        <p>项目结果 · 单套制作从 90 分钟降至 20 分钟，合格内容综合成本降低 30%，单位合格内容模型成本较初始 AI 版本降低 35%。</p>
        <p>项目目标 · 首轮生成可用率 80%。</p>
      </div>
      <div className="split" style={{ marginTop: 16 }}>
        <div className="plain-card">
          <h3>预置样例 · 驳回原因</h3>
          <p>{report.note}</p>
          {report.reasons.filter((item) => item.count > 0).map((item) => (
            <div key={item.id} style={{ marginTop: 10 }}>
              <div className="bullet">
                <span>{item.label}</span>
                <span>{item.count}</span>
              </div>
              <div className="bar">
                <span style={{ width: `${(item.count / max) * 100}%` }} />
              </div>
            </div>
          ))}
          <p>{report.advice}</p>
          <p>样例平均用时 {report.avg_minutes} 分钟，平均模型费 ¥{report.avg_model_cost.toFixed(2)}，定稿后导出或推送比例 {Math.round(report.adoption * 100)}%。</p>
        </div>
        <div className="plain-card">
          <h3>成员与额度</h3>
          <p>
            已用额度 {report.quota.used} / {report.quota.total} 套（含预置样例）
          </p>
          {report.members.map((member) => (
            <div key={member.id} className="bullet">
              <span>{member.name}</span>
              <span className="muted">{boot.roles.find((role) => role.id === member.id)?.title || member.role}</span>
            </div>
          ))}
          {canInvite && (
            <div className="form">
              <input value={name} placeholder="邀请成员姓名" onChange={(event) => setName(event.target.value)} />
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await api.member({ name, role: "operator" });
                    setName("");
                    await reload();
                    toast("已加入这个工作空间");
                  } catch (error) {
                    toast(error instanceof Error ? error.message : "没有邀请成功");
                  }
                }}
              >
                邀请
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function Guide() {
  const { toast, go, reload } = useApp();
  return (
    <div className="page report-guide">
      <h2 className="page-title">产品使用指南</h2>
      <p className="page-lead">以下演示使用预置商品、模拟模型调用和 ERP 草稿。Excel 文件可下载。</p>
      <div className="plain-card">
        <h3>用 {DEFAULT_SKU} 黑色三口充电器完成一次美国站上新</h3>
        <ol>
          <li><b>准备资料。</b>陈予安在首页点「调取参数」和「用这组参数」，采用预填的美国站图文需求，保留四位顾问和 Auto，点击发送。</li>
          <li><b>核对功率。</b>在顾问的回复下点「打开校验单」，对照 ERP 的 45W 和规格书的 65W。选规格书，核实 USB-C1 单独使用的条件，点「缺失项全部不提及」。也可以回复「按规格书 65W，缺失项不提及」。在校验单中点「确认并开始生成」。</li>
          <li><b>查看复核记录。</b>对比首稿与修订稿，核对功率条件，检查赠线承诺是否移除。对照参考图确认两个 USB-C 和一个 USB-A。</li>
          <li><b>局部修改。</b>在同一个对话框发送「精简第 1 条」或「换成假日出行场景」。核对顾问的回复，再发送「提交审核」。</li>
          <li><b>人工审核。</b>发送「切换到林审」，核对事实、外观和图文一致性。发送「驳回」后在对话中选择原因，或发送「通过」继续。切换到陈予安后发送「确认定稿」。</li>
          <li><b>交付与复盘。</b>导出 Excel 或模拟推送到 ERP。做德国站时再次核对单口使用条件。在使用报告中展开本次任务，查看重试成本与返工记录。</li>
        </ol>
        <div className="row-actions">
          <button className="primary" onClick={() => go("/")}>
            回到首页
          </button>
          <button
            className="ghost"
            onClick={async () => {
              if (!window.confirm("重置将清除工作区中创建的任务和配置，恢复初始演示数据。确认重置？")) return;
              try {
                await api.reset();
                await reload();
                toast("演示数据已重置");
                go("/");
              } catch (e) {
                toast(e instanceof Error ? e.message : "重置失败");
              }
            }}
          >
            重置演示数据
          </button>
        </div>
      </div>
    </div>
  );
}
