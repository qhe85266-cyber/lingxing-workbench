import { useEffect, useState } from "react";
import { api, setCurrentUser, type Boot } from "./api";
import { CATALOG } from "./catalog";
import { Chat } from "./chat";
import { EnterpriseChat } from "./enterpriseChat";
import { Face, NavIcon, RedPanda } from "./icons";
import { Ctx, emptyDraft, CHARGER_FILES, DEFAULT_SKU, type Draft } from "./context";
import { Home } from "./home";
import { Connectors, Experts, Guide, Knowledge, Models, Report, Schedules, Skills, Team, Workbench } from "./other";

export function App() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [bootError, setBootError] = useState("");
  const [path, setPath] = useState(window.location.pathname);
  const [toastText, setToastText] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [userOpen, setUserOpen] = useState(false);
  const [more, setMore] = useState(true);
  const [pins, setPins] = useState(true);
  const [chats, setChats] = useState(true);
  const [enterpriseConvos, setEnterpriseConvos] = useState<{ id: string; title: string; linked_task: string | null }[]>([]);
  const [query, setQuery] = useState("");
  const [searchOn, setSearchOn] = useState(false);

  async function reload() {
    const next = await api.boot();
    setBoot(next);
    try { setEnterpriseConvos((await api.enterpriseList()).conversations); } catch { setEnterpriseConvos([]); }
  }

  async function openWorkbench() {
    setBootError("");
    try {
      await reload();
    } catch (error) {
      setBootError(error instanceof Error ? error.message : "后端没连上");
    }
  }

  useEffect(() => {
    void openWorkbench();
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        newChat();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (!toastText) return;
    const timer = window.setTimeout(() => setToastText(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toastText]);

  function go(next: string) {
    window.history.pushState({}, "", next);
    setPath(next);
  }

  function newChat() {
    setDraft(emptyDraft());
    go("/");
    setTimeout(() => document.getElementById("composer")?.focus(), 0);
  }

  if (!boot) {
    return <div className="page">
      {bootError ? <>
        <p role="alert">打开工作台失败。{bootError}</p>
        <button className="quiet" type="button" onClick={() => void openWorkbench()}>重试</button>
      </> : <p role="status">正在打开领星工作台…</p>}
    </div>;
  }

  const chatId = path.startsWith("/c/") ? path.slice(3) : "";
  const enterpriseId = path.startsWith("/e/") ? path.slice(3) : "";
  const convos = boot.tasks.filter((task) => task.title.includes(query));

  return (
    <Ctx.Provider value={{ boot, reload, go, toast: setToastText, draft, setDraft }}>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <RedPanda size={36} />
            </span>
            <b>Lingxing</b>
            <span className="tools">
              <button className="icon-btn" type="button" aria-label="搜索对话" onClick={() => setSearchOn((v) => !v)}><NavIcon name="search" /></button>
              <button className="icon-btn" type="button" aria-label="工作台" onClick={() => go("/workbench")}><NavIcon name="board" /></button>
            </span>
          </div>
          {searchOn && <input className="search" style={{ width: "100%", marginBottom: 8 }} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索对话" />}
          <button type="button" className={path === "/" ? "nav-item active" : "nav-item"} onClick={newChat}>
            <NavIcon name="chat" /> 新建对话 <span className="kbd">Ctrl K</span>
          </button>
          <button type="button" className={path === "/experts" ? "nav-item active" : "nav-item"} onClick={() => go("/experts")}>
            <NavIcon name="expert" /> 跨境专家
          </button>
          <button type="button" className="group-label" onClick={() => setMore((v) => !v)}>
            <NavIcon name="more" /> 更多 <span className="chev">{more ? "▾" : "▸"}</span>
          </button>
          {more && (
            <>
              <button type="button" className={path === "/team" ? "nav-item active" : "nav-item"} onClick={() => go("/team")}><NavIcon name="team" />我的专家团队</button>
              <button type="button" className={path === "/skills" ? "nav-item active" : "nav-item"} onClick={() => go("/skills")}><NavIcon name="skills" />跨境技能市场</button>
              <button type="button" className={path === "/connectors" ? "nav-item active" : "nav-item"} onClick={() => go("/connectors")}><NavIcon name="link" />连接器</button>
              <button type="button" className={path === "/schedules" ? "nav-item active" : "nav-item"} onClick={() => go("/schedules")}><NavIcon name="clock" />定时任务</button>
              <button type="button" className={path === "/knowledge" ? "nav-item active" : "nav-item"} onClick={() => go("/knowledge")}><NavIcon name="book" />跨境知识库</button>
              <button type="button" className={path === "/workbench" ? "nav-item active" : "nav-item"} onClick={() => go("/workbench")}><NavIcon name="board" />工作台</button>
            </>
          )}
          <div className="section-row">
            <button type="button" className="group-label" onClick={() => setPins((v) => !v)}>常用专家 <span className="chev">{pins ? "▾" : "▸"}</span></button>
            <button type="button" className="plus-mini" aria-label="添加常用专家" onClick={() => go("/experts")}>+</button>
          </div>
          {pins &&
            [
              ["title", "亚马逊搜索词与标题顾问"],
              ["design", "亚马逊商品主图与 A+ 设计师"],
              ["tiktok-title", "TikTok 商品标题顾问"],
              ["local", "多语种本地化顾问"],
            ].map(([id, name]) => (
              <button
                key={id}
                type="button"
                className="expert-mini"
                onClick={() => {
                  const item = CATALOG.find((expert) => expert.id === id);
                  if (!item) return;
                  setDraft({
                    ...draft,
                    text: item.prompt,
                    experts: item.experts,
                    sku: item.taskType === "localize" ? null : DEFAULT_SKU,
                    files: item.taskType === "localize" ? [] : CHARGER_FILES,
                    taskType: item.taskType || "new_listing",
                    sourceId: item.taskType === "localize" ? boot.sources[0]?.id ?? null : null,
                    designMode: Boolean(item.design),
                  });
                  go("/");
                }}
              >
                <Face id={id} size={22} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
              </button>
            ))}
          <div className="side-scroll">
            {!!enterpriseConvos.length && <div className="section-row"><span className="group-label">经营问答</span></div>}
            {enterpriseConvos.filter(item => item.title.includes(query)).map(item => <button key={item.id} type="button"
              className={enterpriseId === item.id ? "conv active" : "conv"} onClick={() => go(`/e/${item.id}`)}>
              {item.linked_task ? "↳ " : ""}{item.title}
            </button>)}
            <div className="section-row">
              <button type="button" className="group-label" onClick={() => setChats((v) => !v)}>对话记录 {convos.length ? convos.length : ""} <span className="chev">{chats ? "▾" : "▸"}</span></button>
              <button type="button" className="plus-mini" aria-label="新建对话" onClick={newChat}>+</button>
            </div>
            {chats && convos.length === 0 && <div className="muted" style={{ padding: "0 10px" }}>尚无对话</div>}
            {chats &&
              convos.slice(0, 8).map((task) => (
                <button key={task.id} type="button" className={chatId === task.id ? "conv active" : "conv"} onClick={() => go(`/c/${task.id}`)}>
                  {task.title}
                </button>
              ))}
          </div>
          <button type="button" className="user-btn" onClick={() => setUserOpen(true)}>
            <span className="avatar" style={{ background: "#6d3c86" }}>L</span>
            <span>
              Lingxing
              <small>个人空间 · {boot.me.name}</small>
            </span>
          </button>
        </aside>
        <button type="button" className="guide-link" onClick={() => go("/guide")}>产品使用指南</button>
        <main className="main">
          {path === "/" && <Home />}
          {path === "/experts" && <Experts />}
          {chatId && <Chat key={chatId} id={chatId} />}
          {enterpriseId && <EnterpriseChat key={enterpriseId} id={enterpriseId} />}
          {path === "/models" && <Models />}
          {path === "/connectors" && <Connectors />}
          {path === "/knowledge" && <Knowledge />}
          {path === "/workbench" && <Workbench />}
          {path === "/skills" && <Skills />}
          {path === "/team" && <Team />}
          {path === "/schedules" && <Schedules />}
          {path === "/report" && <Report />}
          {path === "/guide" && <Guide />}
        </main>
        {userOpen && boot && (
          <div className="modal-back" role="dialog" aria-label="设置" onMouseDown={(event) => { if (event.target === event.currentTarget) setUserOpen(false); }}>
            <div className="modal settings-dialog" onMouseDown={(event) => event.stopPropagation()}>
              <div className="settings-head">
                <h3>设置</h3>
                <button type="button" className="quiet" onClick={() => setUserOpen(false)} aria-label="关闭">关闭</button>
              </div>
              <div className="acct">
                <b>{boot.me.name}</b>
                <small>{boot.me.title} · {boot.workspace.name}</small>
              </div>
              <button type="button" className="settings-row" onClick={() => { setUserOpen(false); go("/models"); }}>模型设置</button>
              <button type="button" className="settings-row" onClick={() => { setUserOpen(false); go("/report"); }}>使用报告</button>
              <div className="sec">切换成员</div>
              {boot.roles.map((role) => (
                <button
                  key={role.id}
                  type="button"
                  className={boot.me.id === role.id ? "settings-row on" : "settings-row"}
                  onClick={() => {
                    setCurrentUser(role.id);
                    setUserOpen(false);
                    reload();
                  }}
                >
                  {role.name}
                  <span className="chev">{role.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {toastText && <div className="toast">{toastText}</div>}
    </Ctx.Provider>
  );
}
