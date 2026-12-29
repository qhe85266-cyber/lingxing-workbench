import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, currentUser, setCurrentUser, type TaskView, type SceneOptions } from "./api";
import { DEFAULT_SKU, useApp } from "./context";
import { Face } from "./icons";
import { FactChat, FactReceipt, FactReplies, parseFactReply, RequestBubbles, type FactChoice } from "./factChat";
import { editCommand, flowCommand, sceneIntent, type PartialEdit, type WorkflowCommand } from "./chatCommands";
import { FlowHistory } from "./flowHistory";
import { SceneChooser } from "./sceneChooser";
import {
  content, Costs, Facts, fieldName, FirstDraft, Listing, ProblemList, ProductPhotos,
  reference, Trace, Versions, type Edit,
} from "./taskContent";
import "./task.css";

type Panel = "facts" | "compare" | "versions" | "photos" | "cost";
type Output = ReturnType<typeof content>;

export function Chat({ id }: { id: string }) {
  // 切换任务时让未提交的草稿、弹窗和异步请求随上一条任务一起卸载。
  return <Task key={id} id={id} />;
}

function Task({ id }: { id: string }) {
  const { boot, toast, reload, go } = useApp();
  const [data, setData] = useState<TaskView | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [fills, setFills] = useState<Record<string, string>>({});
  const [replyHint, setReplyHint] = useState("");
  const [editing, setEditing] = useState<Edit>();
  const [sceneSelection, setSceneSelection] = useState<{ message: string; excluded: number[]; cardId: string }>();
  const [sceneOptions, setSceneOptions] = useState<SceneOptions>();
  const [reviewForm, setReviewForm] = useState<"reject" | "revise">();
  const [commandHint, setCommandHint] = useState("");
  const [enterprisePending, setEnterprisePending] = useState("");
  const [menu, setMenu] = useState(false);
  const locked = useRef(false);
  const revision = useRef(0);
  const latestReply = useRef<HTMLDivElement>(null);
  const moveToReply = useRef(false);
  const pendingReceipt = useRef<number>();
  const latestEdit = data?.flow_events?.slice().reverse().find(event => event.name === "partial_edit");

  function jumpToEdit(eventId: number) {
    document.getElementById(`lx-edit-receipt-${eventId}`)?.scrollIntoView({ block: "center" });
  }
  const status = data?.task.status;
  const member = boot.me;

  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      const stamp = revision.current;
      try {
        if (!locked.current) {
          const next = await api.task(id);
          // A read started before an edit must never overwrite its result.
          if (active && !locked.current && stamp === revision.current) {
            setData(next);
            setLoadError("");
          }
        }
      } catch (e) {
        if (active) setLoadError(e instanceof Error ? e.message : "暂时无法连接，正在重试");
      } finally {
        if (active) timer = window.setTimeout(poll, status === "generating" ? 550 : 4000);
      }
    }
    poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [id, status, member.id]);

  useEffect(() => {
    const beat = window.setInterval(() => {
      if (!document.hidden) api.activity(id).catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(beat);
  }, [id]);

  useEffect(() => {
    setPanel(null);
    setMenu(false);
    setFills({});
    setReplyHint("");
    setEditing(undefined);
    setSceneSelection(undefined);
    setSceneOptions(undefined);
    setReviewForm(undefined);
    setCommandHint("");
    setEnterprisePending("");
  }, [status, member.id]);

  useEffect(() => {
    if (pendingReceipt.current !== undefined && !panel) {
      jumpToEdit(pendingReceipt.current);
      pendingReceipt.current = undefined;
      moveToReply.current = false;
      return;
    }
    if (!moveToReply.current || !latestReply.current || panel) return;
    moveToReply.current = false;
    latestReply.current.scrollIntoView({ block: "nearest" });
  }, [data, panel, member.id, reviewForm, sceneSelection]);

  if (!data) return <div className="page">{loadError || "正在打开这套内容…"}</div>;

  const { task, facts, messages } = data;
  const output = content(data);
  const { copy, image, decision, final, blocked } = output;
  const isArchive = task.cohort === "pilot";
  const operator = ["operator", "implementer"].includes(member.role) && !isArchive;
  const reviewer = ["reviewer", "implementer"].includes(member.role) && member.id !== task.submitted_by;
  const before = status === "awaiting_facts";
  const canConfirm = before && operator && !task.source_task_id;
  const editable = status === "ready_to_edit";
  const canRewrite = editable && operator && !!copy && task.task_type !== "refresh_image";
  const canDesign = editable && (operator || member.role === "designer") && !!image;
  const canChooseScene = canDesign && task.sku === DEFAULT_SKU;
  const exported = status === "exported";
  const finalized = status === "finalized" || exported;
  const thumb = reference(task.sku);
  const factCount = data.pending_facts;
  const unwritten = canConfirm && facts.some(f => fills[f.name] !== undefined && fills[f.name].trim() !== f.value);
  const draft = status === "draft";
  const showProblems = !isArchive && blocked && !before && status !== "generating";
  const isDE = task.site === "amazon_de";

  async function perform(work: () => Promise<TaskView>, success = "", keepPanel = false) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    revision.current++;
    try {
      const next = await work();
      setError("");
      setLoadError("");
      if (next.task.id !== id) go(`/c/${next.task.id}`);
      else setData(next);
      if (!keepPanel) setPanel(null);
      if (success) toast(success);
      void reload().catch(() => toast("任务已保存，侧栏暂未刷新"));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败，请重试");
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function openSheet() {
    setReplyHint("");
    setPanel("facts");
  }

  async function confirm(name: string, choice: string, value = "") {
    if (await perform(() => api.confirm(id, name, choice, value), "", true)) {
      setReplyHint("");
      setFills(previous => {
        const next = { ...previous };
        delete next[name];
        return next;
      });
    }
  }

  async function reply(choices: FactChoice[], message: string) {
    if (!choices.length || unwritten) {
      setReplyHint(unwritten ? "请先写入或取消正在编辑的资料。" : "请在下面核对选择。只有明确的功率值或来源才能直接采用。");
      setPanel("facts");
      return false;
    }
    const saved = await perform(async () => {
      let next = data!;
      for (const [index, { name, choice }] of choices.entries()) {
        next = await api.confirm(id, name, choice, "", index === choices.length - 1 ? message : undefined);
        setData(next);
      }
      return next;
    });
    if (saved) {
      setReplyHint("已按你的回复更新选择，请核对后再开始生成。");
      setPanel("facts");
    }
    return saved;
  }

  async function advance(work: () => Promise<TaskView>, success = "") {
    return perform(async () => {
      const next = await work();
      if (next.task.id === id) moveToReply.current = true;
      return next;
    }, success);
  }

  async function change(item: PartialEdit, message?: string) {
    const kind = item.action === "rewrite" ? "copy" : "image";
    const baseId = item.base_card_id ?? output[kind]?.id;
    let changed = false;
    const saved = await advance(async () => {
      const next = await api.partial(id, { ...item, message, base_card_id: baseId });
      const newCard = content(next)[kind]?.id;
      changed = newCard !== baseId;
      if (changed) pendingReceipt.current = next.flow_events?.find(event =>
        event.name === "partial_edit" && event.payload.card_id === newCard)?.id;
      return next;
    });
    if (saved) {
      setEditing(undefined);
      if (kind === "image") { setSceneSelection(undefined); setSceneOptions(undefined); }
      if (!changed) toast(item.action === "change_bg" ? "这张场景图已在使用" : "这段内容已是当前版本");
    }
    return saved;
  }

  function chooseScene(message = "换个场景", excluded: number[] = []) {
    if (!canChooseScene || locked.current || !image) return false;
    setError("");
    setCommandHint("");
    setEditing(undefined);
    if (!sceneSelection || sceneSelection.cardId !== image.id) setSceneOptions(undefined);
    moveToReply.current = true;
    setSceneSelection({ message, excluded, cardId: image.id });
    return true;
  }

  function selectScene(variant: number, message: string) {
    if (!image) return false;
    const option = sceneOptions?.options.find(item => item.variant === variant);
    if (sceneSelection && (!option || sceneSelection.excluded.includes(variant))) {
      setCommandHint("请从当前可见的候选中明确选择，或收起后重新选图。");
      return false;
    }
    const base_card_id = sceneSelection?.cardId || image.id;
    const label = option?.label || ["桌面设备", "假日出行", "办公桌"][variant];
    return change({ action: "change_bg", target: "scene", instruction: label, variant, base_card_id }, message);
  }

  function changeScene() {
    if (canChooseScene) chooseScene();
    else void change({ action: "change_bg", target: "scene", instruction: "" });
  }

  function restore(target: string) {
    const scene = target === "scene" || target === "overlay";
    if (scene ? !canDesign : !canRewrite) return;
    void change({ action: scene ? "overlay" : "rewrite", target: scene ? "scene" : target, instruction: "" });
  }

  function edit(item: Edit) {
    setError("");
    setEditing(previous => previous?.target === item.target ? undefined : item);
  }

  function editHere(item: Edit) {
    return editing?.target === item.target && (
      <Editor key={item.target} item={editing} busy={busy} error={error}
        close={() => { setEditing(undefined); setError(""); }} submit={change} />
    );
  }

  function showReviewForm(form: "reject" | "revise") {
    setError("");
    moveToReply.current = true;
    setReviewForm(form);
  }

  async function saveReview(body: object) {
    if (await advance(() => api.review(id, body))) setReviewForm(undefined);
  }

  async function swapRole(user: string) {
    if (locked.current) return false;
    const old = currentUser();
    locked.current = true;
    setBusy(true);
    setCurrentUser(user);
    moveToReply.current = true;
    try {
      await reload();
      return true;
    } catch {
      setCurrentUser(old);
      setError("切换成员失败，请重试");
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function createFollowUp(type: "localize" | "refresh_image") {
    const local = type === "localize";
    const background = image?.payload.variant === 1 ? "日常" : "假日出行";
    return perform(() => api.createTask({
      task_type: type,
      text: local ? "沿用已确认的商品事实，生成德国站文案。" : `沿用已审文案，给这款商品更换${background}场景图。`,
      source_task_id: id,
      expert_ids: local ? ["fact", "local", "review"] : ["fact", "design", "review"],
    }));
  }

  async function download() {
    const file = await api.exportXlsx(id);
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = `listing-${task.sku || "draft"}-${isDE ? "DE" : "US"}.xlsx`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return api.task(id);
  }

  const askOperator = <button className="primary" onClick={() => swapRole("chen")}>切换到陈予安</button>;
  const generate = <button className="primary" disabled={busy || factCount > 0 || unwritten} onClick={() => advance(() => api.generate(id))}>
    {unwritten ? "请先写入补充资料" : factCount ? `还有 ${factCount} 项待确认` : "确认并开始生成"}
  </button>;

  const nextStep: WorkflowCommand | undefined =
    before ? "generate" : status === "failed" ? "retry" :
    editable ? (operator ? "submit" : member.role === "reviewer" ? "operator" : undefined) :
    status === "in_review" ? (reviewer ? undefined : "reviewer") :
    status === "approved" ? (operator ? "finalize" : "operator") :
    finalized && operator ? "xlsx" : undefined;

  async function runFlow(action: WorkflowCommand): Promise<boolean> {
    switch (action) {
      case "next":
        if (nextStep) return runFlow(nextStep);
        break;
      case "facts":
        if (facts.length) { openSheet(); return true; }
        break;
      case "generate":
        if (before && operator) {
          if (factCount || unwritten) { openSheet(); return true; }
          return advance(() => api.generate(id));
        }
        break;
      case "retry":
        if (status === "failed" && operator) return advance(() => api.retry(id));
        break;
      case "submit":
        if (editable && operator && !blocked) return advance(() => api.submit(id));
        break;
      case "reviewer":
        if (status === "in_review" && !reviewer) return swapRole("lin");
        break;
      case "operator":
        if (!operator && !isArchive) return swapRole("chen");
        break;
      case "pass":
        if (status === "in_review" && reviewer && !blocked) return advance(() => api.review(id, { action: "pass" }));
        break;
      case "reject":
        if (status === "in_review" && reviewer) { showReviewForm("reject"); return true; }
        break;
      case "revise":
        if (status === "in_review" && reviewer && !!copy?.payload.bullets.length && task.task_type !== "refresh_image") {
          showReviewForm("revise");
          return true;
        }
        break;
      case "finalize":
        if (status === "approved" && operator && !blocked) return advance(() => api.finalize(id));
        break;
      case "xlsx":
        if (finalized && operator && !blocked) return advance(download, "已导出 Excel");
        break;
      case "erp":
        if (finalized && operator && !blocked) return advance(() => api.exportErp(id).then(() => api.task(id)), "已生成模拟 ERP 草稿");
        break;
      case "localize":
      case "refresh":
        if (finalized && operator && !isDE) return createFollowUp(action === "localize" ? "localize" : "refresh_image");
        break;
      case "compare":
        if (copy?.payload.first_draft?.issues.length || image?.payload.first_draft) {
          setPanel("compare");
          return true;
        }
        break;
      case "versions":
        if (copy || image) { setPanel("versions"); return true; }
        break;
    }
    setCommandHint(blocked && editable ? "先处理复核问题，再提交审核。" : "这一步暂不能执行，请按对话中的提示继续。");
    return false;
  }

  async function send(text: string, selection: string) {
    if (locked.current) return false;
    setCommandHint("");
    let route: "product" | "enterprise" | "clarify";
    try { route = (await api.enterpriseRoute(text)).route; }
    catch { setCommandHint("暂时无法判断问题类型，请稍后重试。"); return false; }
    if (route === "enterprise" || route === "clarify") {
      setEnterprisePending(text);
      setCommandHint(route === "clarify" ? "你想写售后话术，还是查退款制度？本批不支持售后话术。" : "这属于经营问答。确认后另开关联会话，保留此商品任务。 ");
      return true;
    }
    const action = flowCommand(text);
    if (sceneSelection && action === "next") {
      setCommandHint("请先明确选择一张图，或收起候选；提交审核请明确发送「提交审核」。");
      return true;
    }
    if (action) return runFlow(action);
    if (canConfirm) return reply(parseFactReply(text, facts), text);
    if (canDesign || canRewrite) {
      if (canChooseScene) {
        const intent = sceneIntent(text, !!sceneSelection, selection);
        if (intent?.type === "open") {
          const excluded = intent.excluded.length
            ? [...new Set([...(sceneSelection?.excluded || []), ...intent.excluded])]
            : [];
          return chooseScene(text, excluded);
        }
        if (intent?.type === "clarify") {
          setCommandHint("有多种或相互冲突的场景要求，请明确选一张；筛选条件不会自动应用。 ");
          return true;
        }
        if (intent?.type === "number") {
          const visible = sceneOptions?.options.filter(option => !sceneSelection?.excluded.includes(option.variant));
          if (!visible) {
            setCommandHint("候选仍在加载，请稍后选择。");
            return false;
          }
          const option = visible[intent.index];
          if (option) return selectScene(option.variant, text);
          setCommandHint("这个编号不在当前可见候选中，请按屏幕上的序号选择。");
          return true;
        }
        if (intent?.type === "select") return selectScene(intent.variant, text);
      }
      const item = editCommand(text, selection);
      if (canChooseScene && (item?.action === "choose_scene" || item?.action === "change_bg")) {
        setCommandHint("请直接回复候选编号或场景名称。");
        return false;
      }
      if (item?.action === "choose_scene" && canDesign) {
        if (canChooseScene) return chooseScene(text);
        return change({ action: "change_bg", target: "scene", instruction: item.instruction }, text);
      }
      if (item && item.action !== "choose_scene" && (item.target === "scene" ? canDesign : canRewrite)) {
        return change(canChooseScene ? item : { ...item, variant: undefined }, text);
      }
      setCommandHint("请说清楚要改哪一项，例如「精简第 1 条」或「换成假日出行场景」。");
      return false;
    }
    setCommandHint("请按顾问的回复继续，例如输入当前步骤的操作名称。");
    return false;
  }

  function actions() {
    if (draft) return <button className="primary" onClick={() => go("/")}>返回新建对话</button>;
    if (status === "generating") return null;
    if (member.role === "owner" || isArchive) return <button className="quiet" onClick={() => go("/report")}>使用报告</button>;
    if (status === "in_review") {
      if (!reviewer) return (
        <>
          {operator && <button className="quiet" onClick={() => advance(() => api.back(id))}>撤回提交</button>}
          <button className="primary" onClick={() => swapRole("lin")}>切换到林审</button>
        </>
      );
      return (
        <>
          <button className="quiet lx-bad" onClick={() => showReviewForm("reject")}>驳回</button>
          {task.task_type !== "refresh_image" && !!copy?.payload.bullets.length &&
            <button className="quiet" onClick={() => showReviewForm("revise")}>修改后通过</button>}
          <button className="primary" disabled={blocked} onClick={() => runFlow("pass")}>通过</button>
        </>
      );
    }
    if (!operator) return askOperator;
    if (before) return <button className="step-link" onClick={openSheet}>{factCount ? "核对商品参数" : "查看确认结果"}</button>;
    if (status === "failed") return <button className="primary" onClick={() => runFlow("retry")}>重试生成</button>;
    if (editable) return (
      <>
        <button className="quiet" onClick={openSheet}>查看校验单</button>
        <button className="primary" disabled={blocked} onClick={() => runFlow("submit")}>提交审核</button>
      </>
    );
    if (status === "approved") return (
      <>
        <button className="quiet" onClick={() => advance(() => api.back(id))}>退回修改</button>
        <button className="primary" disabled={blocked} onClick={() => runFlow("finalize")}>确认定稿</button>
      </>
    );
    if (finalized) return (
      <>
        <button className="step-link" onClick={() => advance(() => exported ? api.back(id) : api.revoke(id))}>{exported ? "返回定稿" : "撤回定稿"}</button>
        {!isDE && (
          <>
            <button className="quiet" onClick={() => createFollowUp("refresh_image")}>老品换图</button>
            <button className="quiet" onClick={() => createFollowUp("localize")}>做德国站</button>
          </>
        )}
        <button className="quiet" disabled={blocked} onClick={() => runFlow("erp")}>推送到 ERP</button>
        <button className="primary" disabled={blocked} onClick={() => runFlow("xlsx")}>导出 Excel</button>
      </>
    );
  }

  const handoff = status === "in_review" && !reviewer;
  const canType = !isArchive && !draft && status !== "generating" &&
    (operator || canDesign || (status === "in_review" && reviewer) ||
      ((status === "approved" || editable) && member.role === "reviewer"));
  const currentPrompt =
    status === "failed" ? "这次生成中断了。你可以从失败的步骤重试。" :
    editable ? blocked ? "这版还有复核问题，请先处理再送审。" :
      decision?.result === "reject" ? "请根据审核意见修改，再提交审核。" : "图文已准备好，可以继续修改或提交品牌审核。" :
    status === "in_review" ? handoff ? "已送品牌审核。演示时可以切换到林审继续。" : "请核对规格、文案和图片，再给出审核意见。" :
    status === "approved" ? "品牌审核已通过。请由运营确认定稿。" :
    finalized ? isDE ? "德语 Listing 已定稿，可以导出交付。" : "美国站 Listing 已定稿，可以导出或发起后续任务。" : "";
  const power = facts.find(f => f.name === "power" && f.erp !== f.spec);
  const factExample = power && !power.acknowledged ? `按规格书 ${power.spec}，缺失项不提及` : "缺失项不提及";
  const suggestions = before ? [
    ...(canConfirm && factCount ? [factExample] : []),
    factCount ? "打开校验单" : "确认并开始生成",
  ] : editable ? [
    ...(canRewrite ? ["精简第 1 条"] : []),
    ...(canChooseScene ? ["换个场景"] : canDesign ? ["换成假日出行场景"] : []),
    ...(operator && !blocked ? ["提交审核"] : []),
    ...(member.role === "reviewer" ? ["切换到陈予安"] : []),
  ] : status === "in_review" ? handoff ? ["切换到林审"] : ["通过", "驳回"] :
    status === "approved" ? [operator ? "确认定稿" : "切换到陈予安"] :
    status === "failed" ? ["重试生成"] :
    finalized ? ["导出 Excel", ...(!isDE ? ["做德国站"] : [])] : [];
  return (
    <div className="lx-task">
      <header className="lx-top">
        <div className="lx-width lx-heading">
          {thumb && <img className="lx-thumb" src={thumb} alt="" />}
          <div className="lx-identity"><h2>{task.title}</h2><span>{task.sku} · {member.name} / {member.title}</span></div>
          <span className="pill">{before && !factCount ? "待生成" : task.status_label}</span>
          <div className="lx-tools">
            {!!facts.length && !before && <button className="quiet" onClick={openSheet}>商品参数</button>}
            <button className="quiet" onClick={() => { setEnterprisePending("A 店昨天成功退款多少单？"); setCommandHint("确认后打开关联经营问答，当前商品任务保留。"); }}>关联经营问答</button>
            <button className="quiet" onClick={() => setPanel("cost")}>模拟费用 ¥{task.model_cost.toFixed(2)}</button>
            <div className="pop-anchor">
              <button className="quiet" aria-label="任务菜单" aria-expanded={menu} onClick={() => setMenu(!menu)}>···</button>
              {menu && (
                <div className="menu menu-right" onClick={() => setMenu(false)}>
                  <button onClick={() => setPanel("cost")}>任务与费用明细</button>
                  <button onClick={() => navigator.clipboard.writeText(id).then(() => toast("已复制任务编号")).catch(() => setPanel("cost"))}>复制任务编号</button>
                  {task.source_task_id && <button onClick={() => go(`/c/${task.source_task_id}`)}>查看来源任务</button>}
                  <button onClick={() => go("/models")}>模型设置</button>
                  <button onClick={() => go("/report")}>{boot.workspace.name} · 月度使用报告</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="lx-scroll" onClick={() => setMenu(false)}>
        <div className="lx-thread" aria-label="任务对话">
          <RequestBubbles data={data} />
          <FactReplies data={data} />
          {draft ? <p>先从新建对话调取商品参数，再发送任务。</p> : before ? (
            <FactChat data={data} operator={operator} open={openSheet} seeSource={() => go(`/c/${task.source_task_id}`)} />
          ) : (
            <>
              <FactReceipt data={data} open={openSheet} />
              {copy && (
                <Turn expert={copy.expert_id} name={copy.expert_name}>
                  <section className="lx-panel">
                    <div className="lx-heading">
                      <h2>{isDE ? "德国站" : "美国站"} Listing</h2>
                      <span className="lx-muted">{task.task_type === "refresh_image" ? "沿用已审文案" : `v${copy.version}`}</span>
                    </div>
                    <Listing copy={copy.payload} facts={facts} edit={canRewrite ? edit : undefined} renderEditor={editHere} />
                  </section>
                </Turn>
              )}
              {!copy && final?.title && <Turn expert="copy" name="商品文案">
                <div className="lx-panel"><Listing copy={{ title: final.title, bullets: final.bullets || [] }} facts={facts} /></div>
              </Turn>}
              {image && (
                <Turn expert={image.expert_id} name={image.expert_name}>
                  <section className="lx-panel">
                    <div className="lx-heading">
                      <h2>商品图片</h2><span className="lx-muted">v{image.version}</span>
                      {canDesign && (
                        <fieldset className="lx-tools" disabled={busy}>
                          <button className="quiet" onClick={changeScene}>换场景</button>
                          <button className="quiet" onClick={() => change({ action: "inpaint", target: "scene", instruction: "" })}>换视角</button>
                          <button className="quiet" onClick={() => edit({ target: "scene", text: image.payload.scene.overlay || "" })}>改文字</button>
                        </fieldset>
                      )}
                    </div>
                    <ProductPhotos sku={task.sku} image={image.payload} preview={() => setPanel("photos")} />
                    {editHere({ target: "scene", text: image.payload.scene.overlay || "" })}
                  </section>
                </Turn>
              )}
              {!isArchive && output.review && (
                <Turn expert="review" name="内容审核顾问">
                  <details className="lx-panel lx-run-record">
                    <summary>{blocked ? "查看复核问题和执行记录" : "规则检查通过 · 查看执行记录"}</summary>
                    <Trace data={data} output={output} compare={() => setPanel("compare")} versions={() => setPanel("versions")} inspectFacts={openSheet} />
                  </details>
                  {(!!copy?.payload.first_draft?.issues.length || !!image?.payload.first_draft) && (
                    <button className="quiet lx-compare-link" onClick={() => setPanel("compare")}>对比首稿与修订稿</button>
                  )}
                </Turn>
              )}
              {!isArchive && <FlowHistory data={data} />}
            </>
          )}
          <div ref={latestReply}>
            {canChooseScene && image && sceneSelection && (
              <div className="lx-scene-turn">
                <div className="bubble lx-user-turn">{sceneSelection.message}</div>
                <Turn expert={image.expert_id} name={image.expert_name}>
                  <SceneChooser key={sceneSelection.cardId} taskId={id} cardId={sceneSelection.cardId} excluded={sceneSelection.excluded} busy={busy} error={error}
                    onOptions={setSceneOptions}
                    onClose={() => { setSceneSelection(undefined); setSceneOptions(undefined); setError(""); }}
                    onSelect={option => void selectScene(option.variant, `${sceneSelection.message} · 选择${option.label}`)} />
                </Turn>
              </div>
            )}
            {status === "generating" && <Turn expert={output.running[0]?.expert_id || "review"} name={output.running[0]?.expert_name || "内容审核顾问"}>
              <Running output={output} />
            </Turn>}
            {showProblems && <div className="lx-panel lx-error" role="alert">
              <b>自动复核未通过</b>
              <fieldset disabled={busy}><ProblemList issues={output.issues} restore={canRewrite || canDesign ? restore : undefined} /></fieldset>
            </div>}
            {(error || loadError) && !panel && !editing && !(canChooseScene && sceneSelection) && (
              <p className="lx-error" role="alert">{error || loadError}</p>
            )}
            {currentPrompt && !isArchive && (
              <Turn expert="review" name={status === "in_review" && reviewer ? member.name : "内容审核顾问"}>
                <div className="lx-panel lx-current-reply">
                  <p>{status === "failed" ? String(output.error?.message || currentPrompt) : currentPrompt}</p>
                  {editable && decision?.result === "reject" && !data.flow_events?.some(e => e.name === "review_action" && e.payload.action === "reject") && (
                    <p className="lx-bad">退回原因 · {decision.reason} {decision.note}</p>
                  )}
                  <fieldset className="lx-inline-actions" disabled={busy}>{actions()}</fieldset>
                  {status === "in_review" && reviewer && reviewForm && (
                    <fieldset className="lx-inline-form" disabled={busy}>
                      {reviewForm === "reject" ? <Reject send={(reason, note) => saveReview({ action: "reject", reason_code: reason, note })} />
                        : copy && <Revise bullets={copy.payload.bullets} send={(index, text) => saveReview({ action: "revise_pass", bullet_index: index, text })} />}
                      <button className="step-link" onClick={() => { setReviewForm(undefined); setError(""); }}>取消</button>
                    </fieldset>
                  )}
                </div>
              </Turn>
            )}
            {(draft || isArchive || (before && !operator)) && <div className="lx-inline-actions">{actions()}</div>}
          </div>
        </div>
      </div>
      <footer className="lx-bottom lx-thread-dock">
        <div className="lx-width">
          {enterprisePending && <div className="lx-inline-actions" role="status">
            <span>{commandHint}</span>
            <button className="primary" disabled={busy} onClick={async () => {
              setBusy(true);
              try {
                const next = await api.enterpriseCreate(enterprisePending, id);
                setEnterprisePending(""); go(`/e/${next.conversation.id}`); void reload();
              } catch (e) { setError(e instanceof Error ? e.message : "无法新建关联会话"); }
              finally { setBusy(false); }
            }}>确认打开经营问答</button>
            <button className="quiet" onClick={() => { setEnterprisePending(""); setCommandHint(""); }}>留在原任务</button>
          </div>}
          {canType && <Composer design={canDesign} rewrite={canRewrite} bullets={copy?.payload.bullets || []}
            hasDescription={!!copy?.payload.description} submit={send} busy={busy} suggestions={suggestions} hint={commandHint} />}
          {latestEdit && <button type="button" className="quiet" onClick={() => jumpToEdit(latestEdit.id)}>最近一次修改</button>}
          <Steps data={data} output={output} />
        </div>
      </footer>
      {panel && (
        <Dialog panel={panel} error={error} close={() => { setPanel(null); setError(""); }} busy={busy}>
          {panel === "facts" && <>
            <div className="lx-sheet-body">
              <div className="lx-heading lx-sheet-product">
                <span>{task.sku} · {task.product_name}</span>
                {before && <small aria-live="polite">{factCount ? `待确认 ${factCount} 项` : "已全部确认"}</small>}
              </div>
              {replyHint && <p className="lx-notice" role="status">{replyHint}</p>}
              <fieldset disabled={busy}>
                <Facts data={data} confirm={canConfirm ? confirm : undefined} bullets={copy?.payload.bullets}
                  fills={fills} setFills={setFills} />
              </fieldset>
            </div>
            {before && operator && <div className="lx-footer lx-sheet-footer">
              <span className="lx-muted">{unwritten ? "尚有未保存的输入" : task.source_task_id ? "沿用来源任务的商品资料" : factCount ? "已选内容会自动保存" : "选择已保存，可在生成前调整"}</span>
              {generate}
            </div>}
          </>}
          {panel === "compare" && <FirstDraft data={data} output={output} />}
          {panel === "versions" && <Versions data={data} />}
          {panel === "photos" && image && <ProductPhotos sku={task.sku} image={image.payload} />}
          {panel === "cost" && <Costs data={data} />}
        </Dialog>
      )}
    </div>
  );
}

function Turn({ expert, name, children }: { expert: string; name: string; children: ReactNode }) {
  return (
    <article className="lx-turn">
      <div className="who"><Face id={expert} size={30} /><b>{name}</b></div>
      <div className="lx-answer">{children}</div>
    </article>
  );
}

function Running({ output }: { output: Output }) {
  return (
    <div className="lx-panel lx-running" role="status">
      <span className="lx-spinner" />
      <span>{String(output.running[0]?.payload.message || "正在复核生成结果…")}</span>
    </div>
  );
}

function Steps({ data, output }: { data: TaskView; output: Output }) {
  const { status } = data.task;
  const labels = ["校验", "生成", "复核", "修改", "审核", "定稿", "导出"];
  const indices: Record<string, number> = {
    generating: output.running.length ? 1 : 2, failed: 1,
    ready_to_edit: output.blocked ? 2 : 3, in_review: 4, approved: 5, finalized: 6, exported: 7,
  };
  const index = indices[status] ?? 0;
  return (
    <ol className="lx-steps" aria-label="任务进度">
      {labels.map((label, i) => <li key={label} aria-current={i === index ? "step" : undefined}
        className={i < index ? "completed" : ""}>{label}</li>)}
    </ol>
  );
}

const labels = {
  facts: "商品事实校验单", compare: "首稿与修订稿", versions: "修改记录", photos: "商品图片",
  cost: "模拟费用明细",
};

function Dialog({ panel, error, close, busy, children }: {
  panel: Panel; error: string; close: () => void; busy: boolean; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const wide = ["photos", "compare", "versions"].includes(panel);
  return (
    <dialog className={wide ? "lx-dialog lx-wide" : panel === "facts" ? "lx-dialog lx-fact-dialog" : "lx-dialog"} ref={dialog} aria-label={labels[panel]}
      onCancel={e => { e.preventDefault(); if (!busy) close(); }} onClick={e => { if (e.target === e.currentTarget && !busy) close(); }}>
      <div>
        <div className="lx-heading">
          <h2>{labels[panel]}</h2>
          <button className="quiet" disabled={busy} onClick={close}>关闭</button>
        </div>
        {error && <p className="lx-error" role="alert">{error}</p>}
        {panel === "facts" ? children : <fieldset disabled={busy}>{children}</fieldset>}
      </div>
    </dialog>
  );
}

function Editor({ item, submit, close, busy, error }: {
  item: Edit; submit: (change: PartialEdit, message: string) => void;
  close: () => void; busy: boolean; error: string;
}) {
  const [text, setText] = useState(item.text);
  const image = item.target === "scene";
  const save = (instruction: string, label: string) => submit(
    { target: item.target, action: image ? "overlay" : "rewrite", instruction }, label,
  );
  return (
    <fieldset className="lx-inline-form lx-form" disabled={busy}>
      {error && <p className="lx-error" role="alert">{error}</p>}
      <label>{fieldName(item.target)}
        <textarea rows={image ? 2 : 3} value={text} maxLength={image ? 80 : 4000} onChange={e => setText(e.target.value)} />
      </label>
      <div className="lx-inline-actions">
        <button className="step-link" onClick={close}>取消</button>
        <button className="quiet" onClick={() => save("", `恢复${fieldName(item.target)}的事实稿`)}>恢复事实稿</button>
        {!image && <button className="quiet" onClick={() => save("精简这条", `精简${fieldName(item.target)}`)}>精简这条</button>}
        <button className="primary" disabled={!text.trim() || text.trim() === item.text.trim()}
          onClick={() => save(text.trim(), `修改${fieldName(item.target)}`)}>
          {image ? "贴上" : "只重跑这一条"}
        </button>
      </div>
    </fieldset>
  );
}

function Reject({ send }: { send: (reason: string, note: string) => void }) {
  const { boot } = useApp();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="lx-form">
      <div className="reason-chips">
        {boot.reasons.map(item => (
          <button key={item.id} className={reason === item.id ? "on" : ""} aria-pressed={reason === item.id}
            onClick={() => setReason(item.id)}>{item.label}</button>
        ))}
      </div>
      <label>修改意见<textarea rows={3} value={note} onChange={e => setNote(e.target.value)}
        placeholder={reason === "other" ? "请补充具体原因" : "标出需要修改的位置和原因"} /></label>
      <div className="lx-footer"><button className="primary" disabled={!reason || (reason === "other" && !note.trim())}
        onClick={() => send(reason, note.trim())}>确认驳回</button></div>
    </div>
  );
}

type ShortBullet = { index: number; text: string };

function Revise({ bullets, send }: { bullets: ShortBullet[]; send: (index: number, text: string) => void }) {
  const [index, setIndex] = useState(bullets[0].index);
  const [text, setText] = useState(bullets[0].text);
  return (
    <div className="lx-form">
      <select aria-label="选择卖点" value={index} onChange={e => {
        const value = Number(e.target.value);
        setIndex(value);
        setText(bullets.find(b => b.index === value)!.text);
      }}>
        {bullets.map(b => <option key={b.index} value={b.index}>第 {b.index} 条</option>)}
      </select>
      <textarea aria-label="修改后通过的文案" rows={5} value={text} onChange={e => setText(e.target.value)} />
      <div className="lx-footer"><button className="primary"
        disabled={!text.trim() || bullets.find(b => b.index === index)?.text === text}
        onClick={() => send(index, text.trim())}>确认修改后通过</button></div>
    </div>
  );
}


function Composer({ design, rewrite, bullets, hasDescription, busy, submit, suggestions, hint }: {
  design: boolean; rewrite: boolean; bullets: ShortBullet[]; hasDescription: boolean;
  busy: boolean; submit: (text: string, selection: string) => Promise<boolean>;
  suggestions: string[]; hint: string;
}) {
  const [text, setText] = useState("");
  const [target, setTarget] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const selection = target === "scene" ? (design ? target : "") : (rewrite ? target : "");
  async function send() {
    if (!text.trim() || busy) return;
    if (await submit(text.trim(), selection)) setText("");
  }
  return (
    <div className="lx-chat-input">
      {!!suggestions.length && <div className="lx-suggestions" aria-label="可以这样回复">
        {suggestions.map(s => <button className="quiet" key={s} aria-label={`填入「${s}」`} disabled={busy} onClick={() => {
          setText(s);
          input.current?.focus();
        }}>{s}</button>)}
      </div>}
      {hint && <p className="lx-command-hint" role="status">{hint}</p>}
      <form className="lx-compose" onSubmit={e => { e.preventDefault(); void send(); }}>
        <textarea ref={input} aria-label="回复顾问" value={text} rows={2} maxLength={4000} disabled={busy}
          placeholder={selection ? `修改${fieldName(selection)}，或继续当前流程` : "回复顾问，输入修改要求或下一步…"}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }} />
        <div className="lx-compose-controls">
          {(design || rewrite) && <select aria-label="修改范围" value={selection} disabled={busy} onChange={e => setTarget(e.target.value)}>
            <option value="">按内容识别</option>
            {rewrite && <option value="title">商品标题</option>}
            {rewrite && bullets.map(b => <option key={b.index} value={`bullet:${b.index}`}>第 {b.index} 条</option>)}
            {rewrite && hasDescription && <option value="description">长描述</option>}
            {design && <option value="scene">场景图</option>}
          </select>}
          <button type="submit" className="send" aria-label="发送" disabled={busy || !text.trim()}>↑</button>
        </div>
      </form>
    </div>
  );
}
