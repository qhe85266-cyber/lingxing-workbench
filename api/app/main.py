# -*- coding: utf-8 -*-
"""领星商品内容工作台 API。一条任务一个 task_id，人工决定先落库。"""

import time
from io import BytesIO
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from openpyxl import Workbook
from pydantic import BaseModel, Field

from app.content import (
    ACTOR,
    ADMIN,
    DEFAULT_EXPERTS,
    DESIGN,
    EXPERTS,
    FACTS,
    LAYERS,
    LOCAL_EXPERTS,
    OPS,
    REASONS,
    REVIEW,
    STAFF,
    ROLE_LABEL,
    SKILLS,
    STATUS_LABEL,
    USERS,
)
from app.db import (
    DATA,
    active_seconds,
    changed,
    dumps,
    event,
    experts_public,
    extra_banned,
    init,
    loads,
    nid,
    one,
    q,
    quota_used,
    reset,
    run,
    touch,
)
from app.pipeline import HAS_GRAPH, apply_partial, start_generate
from app.rules import check_copy

app = FastAPI(title="领星商品内容工作台", version="3.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
QUOTA_TOTAL = 200


@app.on_event("startup")
def _startup():
    init()


def current_user(x_demo_user: str = Header(default="chen")):
    user = USERS.get(x_demo_user)
    if not user:
        raise HTTPException(401, "未知演示账号")
    return user


def guard(user, roles: set[str]):
    if user["role"] not in roles:
        raise HTTPException(403, f"当前是{ROLE_LABEL[user['role']]}，不能做这一步")


def first_pass(task: dict):
    if not task.get("first_review_result"):
        return None
    if task["first_review_result"] not in ("pass", "revise_pass"):
        return False
    if not task.get("first_review_eligible"):
        return False
    count = task["partial_at_submit"]
    if count is None:
        count = task.get("partial_edit_count") or 0
    return count <= 3


def view(task_id: str):
    task = one("select * from tasks where id=?", (task_id,))
    if not task:
        raise HTTPException(404, "找不到这套内容")
    task["expert_ids"] = loads(task["expert_ids"], [])
    task["status_label"] = STATUS_LABEL.get(task["status"], task["status"])
    if task["cohort"] == "pilot" and task["active_minutes"]:
        task["active_seconds"] = int(task["active_minutes"] * 60)
    else:
        task["active_seconds"] = active_seconds(task_id)
    task["first_pass"] = first_pass(task)
    cards = q("select * from cards where task_id=? order by created_at, id", (task_id,))
    for card in cards:
        card["payload"] = loads(card["payload"], {})
        card["expert_name"] = _expert_name(card["expert_id"])
    facts = q("select * from facts where task_id=?", (task_id,))
    messages = q("select * from messages where task_id=? order by created_at", (task_id,))
    pending = [f for f in facts if not f["acknowledged"]]
    return {"task": task, "cards": cards, "facts": facts, "messages": messages, "pending_facts": len(pending)}


def _expert_name(expert_id: str) -> str:
    for exp in EXPERTS:
        if exp["id"] == expert_id:
            return exp["name"]
    row = one("select name from custom_experts where id=?", (expert_id,))
    return row["name"] if row else "工作台"


def _normalize_experts(task_type: str, expert_ids: list[str]) -> list[str]:
    if task_type == "localize":
        chosen = expert_ids or list(LOCAL_EXPERTS)
        if "fact" not in chosen:
            chosen = ["fact", *chosen]
        if "local" not in chosen:
            chosen.append("local")
        if "review" not in chosen:
            chosen.append("review")
    else:
        chosen = expert_ids or list(DEFAULT_EXPERTS)
        if "fact" not in chosen:
            chosen = ["fact", *chosen]
    # 去重并保持顺序
    seen = []
    for item in chosen:
        if item not in seen:
            seen.append(item)
    if len(seen) > 4:
        raise HTTPException(400, "一条任务最多四位专家")
    return seen


def _insert_facts(task_id: str, inherited: bool):
    for fact in FACTS:
        kind = fact["kind"]
        if inherited:
            value = "30W" if fact["name"] == "power" else (fact.get("value") or fact["erp"])
            forbid = 1 if fact["name"] == "certification" else 0
            ack = 1
            kind = "missing" if fact["name"] == "certification" else "matched"
            if fact["name"] == "power":
                value = "30W"
        else:
            value = fact.get("value") or ""
            if kind != "matched":
                value = ""
            forbid = 1 if kind == "missing" else 0
            ack = 1 if kind == "matched" else 0
        run(
            "insert into facts(task_id, name, label, kind, erp, spec, value, forbid, acknowledged) values (?,?,?,?,?,?,?,?,?)",
            (task_id, fact["name"], fact["label"], kind, fact["erp"], fact["spec"], value, forbid, ack),
        )


class CreateIn(BaseModel):
    text: str = ""
    sku: str | None = None
    task_type: str = "new_listing"
    source_task_id: str | None = None
    expert_ids: list[str] = Field(default_factory=list)
    model_override: str | None = None


class ConfirmIn(BaseModel):
    choice: str
    value: str = ""


class PartialIn(BaseModel):
    action: str
    target: str = "bullet:3"
    instruction: str = ""


class ReviewIn(BaseModel):
    action: str
    reason_code: str | None = None
    note: str | None = None
    bullet_index: int | None = 1
    text: str | None = None


class ExportIn(BaseModel):
    channel: str


class KnowledgeIn(BaseModel):
    kind: str
    title: str
    body: str


class ExpertIn(BaseModel):
    name: str
    platform: str = "amazon"
    duties: list[str]
    sop: str


class MemberIn(BaseModel):
    name: str
    role: str = "operator"


class ProviderIn(BaseModel):
    endpoint: str = ""
    secret: str = ""


class RenameIn(BaseModel):
    title: str


@app.get("/v1/health")
def health():
    return {"ok": True, "version": "3.0", "graph": "langgraph" if HAS_GRAPH else "sequential"}


@app.get("/v1/bootstrap")
def bootstrap(user=Depends(current_user)):
    tasks = q("select * from tasks order by created_at desc")
    for task in tasks:
        task["status_label"] = STATUS_LABEL.get(task["status"], task["status"])
        task["expert_ids"] = loads(task["expert_ids"], [])
    knowledge = q("select * from knowledge order by id")
    providers = q("select id, vendor, model_name, tier, endpoint, secret_last4, tested, enabled, local_only from providers")
    sources = [
        {"id": t["id"], "title": t["title"], "sku": t["sku"]}
        for t in tasks
        if t["site"] == "amazon_us" and t["status"] in ("finalized", "exported")
    ]
    return {
        "me": {**user, "role_label": ROLE_LABEL[user["role"]]},
        "workspace": {"id": "ws_lan", "name": "岚川 Voltline", "plan": "定制档"},
        "quota": {"total": QUOTA_TOTAL, "used": quota_used()},
        "tasks": tasks[:12],
        "all_task_count": len(tasks),
        "experts": experts_public(),
        "skills": SKILLS,
        "knowledge": knowledge,
        "layers": LAYERS,
        "providers": providers,
        "members": q("select * from members"),
        "reasons": [{"id": k, "label": v} for k, v in REASONS],
        "sources": sources,
        "roles": [{"id": k, "name": v["name"], "title": v["title"]} for k, v in USERS.items()],
    }


@app.get("/v1/tasks")
def list_tasks(user=Depends(current_user)):
    rows = q("select * from tasks order by created_at desc")
    for task in rows:
        task["status_label"] = STATUS_LABEL.get(task["status"], task["status"])
    return {"tasks": rows}


@app.post("/v1/tasks")
def create_task(body: CreateIn, user=Depends(current_user)):
    guard(user, ACTOR)
    if quota_used() >= QUOTA_TOTAL and body.sku:
        raise HTTPException(400, "额度已用完")
    experts = _normalize_experts(body.task_type, body.expert_ids)
    now = time.time()
    task_id = nid("task")
    if body.task_type == "localize":
        source = one("select * from tasks where id=?", (body.source_task_id,))
        if not source or source["status"] not in ("finalized", "exported") or source["site"] != "amazon_us":
            raise HTTPException(400, "需要先有一套已定稿的美国站内容")
        title = "DE · 岚川 10000mAh 移动电源"
        site = "amazon_de"
        sku = source["sku"]
        product = source["product_name"]
        status = "awaiting_facts"
        _insert_facts(task_id, True)
        summary = "已继承美国站已确认事实，无冲突。认证仍然禁写。单位按德国站用公制。"
    else:
        title = "US · 岚川 10000mAh 移动电源" if body.sku else (body.text.strip()[:28] or "未命名任务")
        site = "amazon_us"
        sku = body.sku
        product = "10000mAh 移动电源" if body.sku else ""
        if not body.sku:
            status = "draft"
            summary = "还没有商品资料。请从 ERP 导入 SKU，或上传规格书和白底图。"
        else:
            status = "awaiting_facts"
            _insert_facts(task_id, False)
            summary = "1 处冲突，1 个禁写字段。冲突确认前不会生成。"
    run(
        """insert into tasks(id, title, site, sku, product_name, task_type, status, cohort, expert_ids,
           source_task_id, model_override, template_label, created_at)
           values (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            task_id,
            title,
            site,
            sku,
            product,
            body.task_type,
            status,
            "session",
            dumps(experts),
            body.source_task_id,
            body.model_override,
            "",
            now,
        ),
    )
    text = body.text.strip() or title
    run("insert into messages(id, task_id, text, created_at) values (?,?,?,?)", (nid("msg"), task_id, text, now))
    run(
        "insert into cards(id, task_id, expert_id, type, status, payload, version, created_at) values (?,?,?,?,?,?,?,?)",
        (
            nid("card"),
            task_id,
            "fact",
            "fact",
            "ready",
            dumps({"summary": summary, "inherited": body.task_type == "localize"}),
            1,
            now,
        ),
    )
    event(task_id, "task_create", {"task_type": body.task_type, "user": user["id"]})
    if sku:
        event(task_id, "material_import", {"sku": sku, "missing": ["certification"] if body.task_type != "localize" else []})
    touch(task_id)
    return view(task_id)


@app.get("/v1/tasks/{task_id}")
def get_task(task_id: str, user=Depends(current_user)):
    return view(task_id)


@app.post("/v1/tasks/{task_id}/rename")
def rename(task_id: str, body: RenameIn, user=Depends(current_user)):
    guard(user, ACTOR)
    run("update tasks set title=? where id=?", (body.title.strip()[:40], task_id))
    return view(task_id)


@app.post("/v1/tasks/{task_id}/facts/{name}/confirm")
def confirm_fact(task_id: str, name: str, body: ConfirmIn, user=Depends(current_user)):
    guard(user, ACTOR)
    fact = one("select * from facts where task_id=? and name=?", (task_id, name))
    if not fact:
        raise HTTPException(404, "没有这个字段")
    if body.choice == "spec":
        value, kind = fact["spec"], "confirmed"
    elif body.choice == "erp":
        value, kind = fact["erp"], "confirmed"
    elif body.choice == "omit":
        value, kind = "", "missing"
    elif body.choice == "fill":
        value = body.value.strip()
        if not value:
            raise HTTPException(400, "先写上要补的内容")
        kind = "confirmed"
    else:
        raise HTTPException(400, "无法确认这个值")
    forbid = 1 if body.choice == "omit" else 0
    run(
        "update facts set value=?, kind=?, acknowledged=1, forbid=? where task_id=? and name=?",
        (value, kind, forbid, task_id, name),
    )
    event(task_id, "fact_conflict_confirm", {"field": name, "choice": body.choice, "value": value})
    touch(task_id)
    pending = one("select count(*) c from facts where task_id=? and acknowledged=0", (task_id,))["c"]
    summary = "事实已确认，可以开始生成。" if pending == 0 else f"还有 {pending} 项没确认。冲突确认前不会生成。"
    run(
        "update cards set payload=? where task_id=? and type='fact'",
        (dumps({"summary": summary, "inherited": False}), task_id),
    )
    return view(task_id)


@app.post("/v1/tasks/{task_id}/generate")
def generate(task_id: str, user=Depends(current_user)):
    guard(user, ACTOR)
    task = one("select * from tasks where id=?", (task_id,))
    if not task:
        raise HTTPException(404, "找不到这套内容")
    if task["status"] != "awaiting_facts":
        raise HTTPException(409, "现在不能开始生成")
    pending = one("select count(*) c from facts where task_id=? and acknowledged=0", (task_id,))["c"]
    if pending:
        raise HTTPException(400, "还有冲突或禁写字段未确认")
    if quota_used() >= QUOTA_TOTAL:
        raise HTTPException(400, "额度已用完")
    token = nid("run")
    n = changed(
        "update tasks set run_lock=?, status='generating' where id=? and run_lock is null and status='awaiting_facts'",
        (token, task_id),
    )
    if n != 1:
        raise HTTPException(409, "这一套正在生成")
    event(task_id, "generate_submit", {"override": task["model_override"]})
    touch(task_id)
    start_generate(task_id, background=True)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/partial")
def partial(task_id: str, body: PartialIn, user=Depends(current_user)):
    if body.action == "rewrite":
        guard(user, ACTOR)
    else:
        guard(user, ACTOR)
    task = one("select * from tasks where id=?", (task_id,))
    if not task or task["status"] != "ready_to_edit":
        raise HTTPException(409, "提交审核之后要先撤回，才能再改")
    if task["run_lock"]:
        raise HTTPException(409, "这一套正在生成")
    if body.action not in ("rewrite", "change_bg", "inpaint", "overlay"):
        raise HTTPException(400, "不支持这个修改")
    try:
        apply_partial(task_id, body.action, body.target, body.instruction)
    except RuntimeError as exc:
        raise HTTPException(400, str(exc)) from exc
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/review/submit")
def submit_review(task_id: str, user=Depends(current_user)):
    guard(user, ACTOR)
    task = one("select * from tasks where id=?", (task_id,))
    if not task or task["status"] != "ready_to_edit":
        raise HTTPException(409, "现在不能提交审核")
    if task["partial_at_submit"] is None:
        run("update tasks set partial_at_submit=? where id=?", (task["partial_edit_count"], task_id))
    run("update tasks set status='in_review' where id=?", (task_id,))
    run(
        "insert into cards(id, task_id, expert_id, type, status, payload, version, created_at) values (?,?,?,?,?,?,?,?)",
        (nid("card"), task_id, "review", "human_review", "ready", dumps({"waiting": True}), 1, time.time()),
    )
    event(task_id, "review_submit", {"partial": task["partial_edit_count"]})
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/review")
def review(task_id: str, body: ReviewIn, user=Depends(current_user)):
    guard(user, REVIEW | OPS)
    task = one("select * from tasks where id=?", (task_id,))
    if not task or task["status"] != "in_review":
        raise HTTPException(409, "这套内容不在待审核")
    now = time.time()
    if body.action == "reject":
        allowed = {k for k, _ in REASONS}
        if body.reason_code not in allowed:
            raise HTTPException(400, "驳回必须选择原因")
        if body.reason_code == "other" and not (body.note or "").strip():
            raise HTTPException(400, "选了「其他」就要写明原因")
        label = dict(REASONS)[body.reason_code]
        run(
            "update tasks set status='ready_to_edit', first_review_result=coalesce(first_review_result,'reject'), reject_reason=coalesce(reject_reason,?) where id=?",
            (body.reason_code, task_id),
        )
        run(
            "update cards set payload=? where task_id=? and type='human_review'",
            (dumps({"result": "reject", "reason": label, "note": body.note or ""}), task_id),
        )
        event(task_id, "review_action", {"action": "reject", "reason": body.reason_code})
    elif body.action in ("pass", "revise_pass"):
        diff = ""
        if body.action == "revise_pass":
            card = one("select * from cards where task_id=? and type='copy' and status='ready' order by created_at desc limit 1", (task_id,))
            if not card:
                raise HTTPException(400, "没有可改的文案")
            payload = loads(card["payload"], {})
            bullets = payload.get("bullets") or []
            index = body.bullet_index or 1
            new_text = (body.text or "").strip()
            if not new_text:
                raise HTTPException(400, "修改后通过需要写下改过的那一句")
            old = ""
            for bullet in bullets:
                if bullet["index"] == index:
                    old = bullet["text"]
                    bullet["text"] = new_text
            issues = check_copy(task["site"], payload.get("title") or "", bullets, True, extra_banned())
            if issues:
                raise HTTPException(400, "改完仍然过不了规则：" + issues[0]["suggest"])
            run("update cards set payload=? where id=?", (dumps({**payload, "bullets": bullets}), card["id"]))
            diff = f"第 {index} 条：{old} → {new_text}"
        result = "revise_pass" if body.action == "revise_pass" else "pass"
        run(
            "update tasks set status='approved', first_review_result=coalesce(first_review_result,?) where id=?",
            (result, task_id),
        )
        run(
            "update cards set payload=? where task_id=? and type='human_review'",
            (dumps({"result": result, "diff": diff}), task_id),
        )
        run(
            "insert into cards(id, task_id, expert_id, type, status, payload, version, created_at) values (?,?,?,?,?,?,?,?)",
            (nid("card"), task_id, "review", "finalize", "ready", dumps({"locked": False, "exports": []}), 1, now),
        )
        event(task_id, "review_action", {"action": result, "diff": diff})
    else:
        raise HTTPException(400, "审核只有通过、修改后通过、驳回")
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/finalize")
def finalize(task_id: str, user=Depends(current_user)):
    guard(user, STAFF)
    task = one("select * from tasks where id=?", (task_id,))
    if not task or task["status"] != "approved":
        raise HTTPException(409, "审核通过之后才能定稿")
    now = time.time()
    run("update tasks set status='finalized', finalized_at=? where id=?", (now, task_id))
    run(
        "update cards set payload=? where task_id=? and type='finalize'",
        (dumps({"locked": True, "exports": []}), task_id),
    )
    event(task_id, "content_finalize", {"active_seconds": active_seconds(task_id)})
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/back")
def step_back(task_id: str, user=Depends(current_user)):
    guard(user, STAFF)
    task = one("select * from tasks where id=?", (task_id,))
    if not task:
        raise HTTPException(404, "找不到这套内容")
    status = task["status"]
    if status == "in_review":
        run("update tasks set status='ready_to_edit' where id=?", (task_id,))
        run("delete from cards where task_id=? and type='human_review'", (task_id,))
        event(task_id, "review_withdraw", {})
    elif status == "approved":
        run("update tasks set status='ready_to_edit' where id=?", (task_id,))
        run("delete from cards where task_id=? and type='finalize'", (task_id,))
        event(task_id, "review_reopen", {})
    elif status == "finalized":
        run("update tasks set status='ready_to_edit', first_review_eligible=0, finalized_at=null where id=?", (task_id,))
        run("delete from cards where task_id=? and type='finalize'", (task_id,))
        event(task_id, "finalize_revoke", {})
    elif status == "exported":
        run("update tasks set status='finalized' where id=?", (task_id,))
        event(task_id, "export_reopen", {})
    else:
        raise HTTPException(409, "这一步不能再退回")
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/finalize/revoke")
def revoke(task_id: str, user=Depends(current_user)):
    guard(user, STAFF)
    task = one("select * from tasks where id=?", (task_id,))
    if not task or task["status"] != "finalized":
        raise HTTPException(409, "只有未推送的定稿可以撤回")
    run("update tasks set status='ready_to_edit', first_review_eligible=0, finalized_at=null where id=?", (task_id,))
    run("delete from cards where task_id=? and type='finalize'", (task_id,))
    event(task_id, "finalize_revoke", {})
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/export")
def export(task_id: str, body: ExportIn, user=Depends(current_user)):
    guard(user, STAFF)
    task = one("select * from tasks where id=?", (task_id,))
    if not task or task["status"] not in ("finalized", "exported"):
        raise HTTPException(409, "定稿之后才能导出或推送")
    copy = one("select * from cards where task_id=? and type='copy' and status='ready' order by created_at desc limit 1", (task_id,))
    payload = loads(copy["payload"], {}) if copy else {}
    bullets = payload.get("bullets") or []
    now = time.time()
    if body.channel == "xlsx":
        wb = Workbook()
        ws = wb.active
        ws.title = "Listing"
        ws.append(["sku", "site", "title", "bullet1", "bullet2", "bullet3", "bullet4", "bullet5", "template", "model_cost"])
        row = [task["sku"], task["site"], payload.get("title", "")]
        for i in range(5):
            row.append(bullets[i]["text"] if i < len(bullets) else "")
        row.extend([task["template_label"] or "", round(task["model_cost"] or 0, 2)])
        ws.append(row)
        bio = BytesIO()
        wb.save(bio)
        bio.seek(0)
        event(task_id, "content_export", {"channel": "xlsx"})
        run("update tasks set status='exported', exported_at=coalesce(exported_at,?) where id=?", (now, task_id))
        _mark_export(task_id, "xlsx", "")
        filename = f"listing-{task['sku'] or 'draft'}.xlsx"
        return StreamingResponse(
            bio,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    if body.channel == "erp":
        draft_id = "LX-" + task_id[-6:].upper()
        event(task_id, "content_export", {"channel": "erp", "draft_id": draft_id})
        run("update tasks set status='exported', exported_at=coalesce(exported_at,?) where id=?", (now, task_id))
        _mark_export(task_id, "erp", draft_id)
        touch(task_id)
        return {"ok": True, "draft_id": draft_id}
    raise HTTPException(400, "只支持导出 Excel 或推送到 ERP")


def _mark_export(task_id: str, channel: str, draft_id: str):
    card = one("select * from cards where task_id=? and type='finalize' order by created_at desc limit 1", (task_id,))
    if not card:
        return
    payload = loads(card["payload"], {})
    exports = payload.get("exports") or []
    exports.append({"channel": channel, "draft_id": draft_id})
    payload["exports"] = exports
    payload["locked"] = True
    run("update cards set payload=? where id=?", (dumps(payload), card["id"]))


@app.post("/v1/tasks/{task_id}/activity")
def activity(task_id: str, user=Depends(current_user)):
    task = one("select status, run_lock from tasks where id=?", (task_id,))
    if task and task["status"] != "generating" and not task["run_lock"]:
        touch(task_id)
    return {"ok": True, "active_seconds": active_seconds(task_id)}


@app.get("/v1/files/{file_id}")
def file(file_id: str):
    row = one("select path from files where id=?", (file_id,))
    if not row:
        raise HTTPException(404, "没有这个文件")
    path = Path(row["path"]).resolve()
    root = (DATA / "files").resolve()
    if root not in path.parents and path.parent != root:
        raise HTTPException(404, "没有这个文件")
    return FileResponse(path)


@app.post("/v1/experts")
def create_expert(body: ExpertIn, user=Depends(current_user)):
    guard(user, ADMIN | OPS)
    duties = [d.strip() for d in body.duties if d.strip()][:3]
    if len(duties) < 1 or not body.name.strip() or not body.sop.strip():
        raise HTTPException(400, "需要名称、至少一条职责和工作方法")
    eid = nid("exp")
    run(
        "insert into custom_experts(id, name, platform, duties, sop, created_at) values (?,?,?,?,?,?)",
        (eid, body.name.strip(), body.platform, dumps(duties), body.sop.strip(), time.time()),
    )
    return {"id": eid, "experts": experts_public()}


@app.post("/v1/knowledge")
def add_knowledge(body: KnowledgeIn, user=Depends(current_user)):
    guard(user, ADMIN)
    if body.kind not in ("tone", "banned", "glossary", "site_rule", "example"):
        raise HTTPException(400, "不支持这个知识类型")
    title = body.title.strip() or "补充"
    if body.kind == "banned" and not title.startswith("补充"):
        title = "补充禁用词"
    run(
        "insert into knowledge(kind, title, body, published) values (?,?,?,1)",
        (body.kind, title, body.body.strip()),
    )
    return {"knowledge": q("select * from knowledge order by id")}


@app.post("/v1/providers/{provider_id}/test")
def test_provider(provider_id: str, body: ProviderIn, user=Depends(current_user)):
    guard(user, ACTOR)
    row = one("select * from providers where id=?", (provider_id,))
    if not row:
        raise HTTPException(404, "没有这个模型")
    if row["local_only"]:
        run("update providers set tested=1, enabled=0, endpoint=? where id=?", (body.endpoint or row["endpoint"], provider_id))
        return {"ok": True, "message": "已保存。客户验收不走本机模型，Auto 不会选它。"}
    if body.secret and len(body.secret.strip()) < 4:
        raise HTTPException(400, "密钥太短，测试没有通过")
    last4 = body.secret.strip()[-4:] if body.secret.strip() else row["secret_last4"]
    run(
        "update providers set tested=1, enabled=1, endpoint=?, secret_last4=? where id=?",
        (body.endpoint or row["endpoint"], last4, provider_id),
    )
    return {"ok": True, "message": "连接通过。对话里的 Auto 可以改用这一档。"}


@app.post("/v1/members")
def add_member(body: MemberIn, user=Depends(current_user)):
    guard(user, ADMIN)
    if body.role not in ROLE_LABEL:
        raise HTTPException(400, "没有这个角色")
    mid = nid("mem")
    run("insert into members(id, name, role) values (?,?,?)", (mid, body.name.strip(), body.role))
    return {"members": q("select * from members")}


@app.get("/v1/report")
def report(user=Depends(current_user)):
    rows = q("select * from tasks where cohort='pilot'")
    n = len(rows) or 1
    avg_min = sum(r["active_minutes"] or 0 for r in rows) / n
    avg_cost = sum(r["model_cost"] or 0 for r in rows) / n
    baseline_cost = 4.8
    first = 0
    for row in rows:
        fake = dict(row)
        if first_pass(fake):
            first += 1
    exported = sum(1 for r in rows if r["status"] == "exported")
    reasons = {k: 0 for k, _ in REASONS}
    for row in rows:
        if row["reject_reason"]:
            reasons[row["reject_reason"]] = reasons.get(row["reject_reason"], 0) + 1
    top = max(reasons, key=lambda k: reasons[k]) if any(reasons.values()) else "fact_error"
    advice = {
        "fact_error": "驳回里事实错误最多。下一步修商品资料，并收紧 used_facts 比对。",
        "tone": "驳回里品牌语气最多。下一步补客户层样例。",
        "image_distortion": "驳回里图片失真最多。下一步只重跑背景，主体继续贴回。",
        "site_rule": "驳回里站点规范最多。下一步补规则引擎，而不是加长 Prompt。",
        "localization": "驳回里本地化最多。下一步补术语表，小语种继续走强模型档。",
        "other": "先把「其他」里的说明拆回前五类。",
    }[top]
    return {
        "sets": len(rows),
        "avg_minutes": round(avg_min, 1),
        "baseline_minutes": 90,
        "first_pass_rate": round(first / n, 4),
        "avg_model_cost": round(avg_cost, 2),
        "baseline_model_cost": baseline_cost,
        "model_cost_down": round((baseline_cost - avg_cost) / baseline_cost, 4),
        "adoption": round(exported / n, 4),
        "comprehensive_down": 0.30,
        "delivery_down": 0.20,
        "reasons": [{"id": k, "label": dict(REASONS)[k], "count": reasons.get(k, 0)} for k, _ in REASONS],
        "advice": advice,
        "quota": {"total": QUOTA_TOTAL, "used": quota_used()},
        "members": q("select * from members"),
        "note": "耗时、首轮可用、模型成本和采用率从试点 25 套任务算出。综合成本 −30% 和交付成本 −20% 是验收口径，含人力和服务费。本次演示新做的任务不计入这 25 套。",
    }


@app.post("/v1/demo/reset")
def demo_reset(user=Depends(current_user)):
    reset()
    return {"ok": True}


@app.get("/{full_path:path}")
def spa(full_path: str):
    if full_path.startswith("v1"):
        raise HTTPException(404)
    if not DIST.exists():
        raise HTTPException(404, "界面由 Vite 开发服务提供")
    target = (DIST / full_path).resolve()
    if full_path and target.is_file() and DIST.resolve() in target.parents:
        return FileResponse(target)
    index = DIST / "index.html"
    if index.exists():
        return FileResponse(index)
    raise HTTPException(404, "界面还没构建")
