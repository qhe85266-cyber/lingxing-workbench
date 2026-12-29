# -*- coding: utf-8 -*-
"""领星工作台 API。一条任务一个 task_id，人工决定先落库。"""

import re
import time
from io import BytesIO
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from openpyxl import Workbook
from openpyxl.drawing.image import Image as WorkbookImage
from openpyxl.styles import Alignment, Font, PatternFill
from PIL import Image
from pydantic import BaseModel, Field

from app.content import (
    ACTOR,
    ADMIN,
    DEFAULT_EXPERTS,
    DESIGN,
    EXPERTS,
    CHARGER_NAME,
    CHARGER_SKU,
    product_facts,
    LAYERS,
    LOCAL_EXPERTS,
    OPS,
    REASONS,
    REVIEW,
    ROLE_LABEL,
    SKILLS,
    STATUS_LABEL,
    USERS,
)
from app.db import (
    DATA,
    active_seconds,
    dumps,
    event,
    experts_public,
    insert_product_facts,
    transaction,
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
from app import charger_art, enterprise
from app.images import CHARGER_SCENES, charger_scene_preview
from app.pipeline import HAS_GRAPH, StaleEditError, apply_partial, current_image_card, start_generate, validate_task
from app.reporting import build_report, first_pass

app = FastAPI(title="领星工作台 · 跨境商品内容与经营问答", version="4.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
QUOTA_TOTAL = 200
FLOW_EVENTS = (
    "fact_conflict_confirm", "generate_submit", "generate_retry", "partial_edit",
    "review_submit", "review_action", "review_withdraw", "review_reopen",
    "content_finalize", "finalize_revoke", "content_export", "export_reopen",
)


@app.on_event("startup")
def _startup():
    init()
    enterprise.init()


def current_user(x_demo_user: str = Header(default="chen")):
    user = USERS.get(x_demo_user)
    if not user:
        raise HTTPException(401, "未知演示账号")
    return user


def guard(user, roles: set[str]):
    if user["role"] not in roles:
        raise HTTPException(403, f"当前是{ROLE_LABEL[user['role']]}，不能做这一步")


def require_task(task_id: str, *allowed: str) -> dict:
    task = one("select * from tasks where id=?", (task_id,))
    if not task:
        raise HTTPException(404, "找不到这套内容")
    if task["cohort"] == "pilot":
        raise HTTPException(409, "试点归档仅供查看")
    if allowed and task["status"] not in allowed:
        raise HTTPException(409, "任务状态已变化，请查看当前步骤")
    return task


def require_valid(task_id: str, replacement: dict | None = None):
    issues = validate_task(task_id, replacement=replacement)
    if issues:
        raise HTTPException(409, "请先处理复核问题 · " + issues[0]["suggest"])


def _flow_events(task_id: str) -> list[dict]:
    params = ",".join("?" for _ in FLOW_EVENTS)
    events = []
    for row in q(
        f"select id,name,payload,created_at from events where task_id=? and name in ({params}) order by id",
        (task_id, *FLOW_EVENTS),
    ):
        payload = loads(row["payload"], {})
        if row["name"] == "fact_conflict_confirm" and not payload.get("message"):
            continue
        events.append({**row, "payload": payload})
    return events


@transaction()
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
    calls = q("select node,tier,cost,retry_index,escalated from usages where task_id=? order by id", (task_id,))
    for call in calls:
        call["escalated"] = bool(call["escalated"])
    issues = []
    if task["cohort"] != "pilot" and task["status"] in ("ready_to_edit", "in_review", "approved", "finalized", "exported"):
        issues = validate_task(task_id)
    return {
        "task": task, "cards": cards, "facts": facts, "messages": messages,
        "usages": calls, "blocking_issues": issues, "pending_facts": len(pending),
        "flow_events": _flow_events(task_id) if task["cohort"] != "pilot" else [],
    }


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


def _inherit_source(con, task_id: str, source: dict, reuse_copy: bool):
    con.execute(
        """insert into facts(task_id,name,label,kind,erp,spec,value,forbid,acknowledged)
           select ?,name,label,kind,erp,spec,value,forbid,acknowledged from facts where task_id=?""",
        (task_id, source["id"]),
    )
    if not one("select 1 from facts where task_id=?", (task_id,)):
        raise HTTPException(400, "源任务没有可复用的事实记录")
    if reuse_copy:
        copy = one("select * from cards where task_id=? and type='copy' and status='ready' order by created_at desc limit 1", (source["id"],))
        if not copy:
            raise HTTPException(400, "源任务没有已审文案")
        original = loads(copy["payload"])
        payload = {k: original[k] for k in ("title", "bullets", "description", "template") if k in original}
        payload["inherited"] = True
        run("""insert into cards(id, task_id, expert_id, type, status, payload, version, parent_card_id, created_at)
               values(?,?,'copy','copy','ready',?,1,?,?)""",
            (nid("card"), task_id, dumps(payload), copy["id"], time.time()))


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
    message: str = Field(default="", max_length=4000)


class PartialIn(BaseModel):
    action: str
    target: str = "bullet:3"
    instruction: str = ""
    message: str = Field(default="", max_length=4000)
    variant: int | None = Field(default=None, strict=True, ge=0, le=len(CHARGER_SCENES) - 1)
    base_card_id: str | None = Field(default=None, min_length=1, max_length=80)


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
    return {"ok": True, "version": "4.0", "graph": "langgraph" if HAS_GRAPH else "sequential"}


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
        and t["cohort"] != "pilot" and t["sku"] in (CHARGER_SKU, "VL-PB10K")
    ]
    return {
        "product": {"sku": CHARGER_SKU, "name": CHARGER_NAME, "facts": product_facts(CHARGER_SKU)},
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
@transaction()
def create_task(body: CreateIn, user=Depends(current_user)):
    guard(user, OPS)
    if quota_used() >= QUOTA_TOTAL:
        raise HTTPException(400, "额度已用完")
    if body.model_override not in (None, "medium", "strong"):
        raise HTTPException(400, "请选择 Auto、中等档或强模型档")
    kind = body.task_type
    if kind not in ("new_listing", "localize", "refresh_image", "holiday"):
        raise HTTPException(400, "不支持的商品任务")
    if kind == "new_listing" and re.search(r"节日|圣诞|黑五|大促|新年", body.text):
        kind = "holiday"
    experts = _normalize_experts(kind, body.expert_ids)
    source = None
    sku = body.sku or CHARGER_SKU
    if kind in ("localize", "refresh_image"):
        if not body.source_task_id:
            raise HTTPException(400, "请先选择已定稿的美国站任务")
        source = require_task(body.source_task_id, "finalized", "exported")
        if source["site"] != "amazon_us":
            raise HTTPException(400, "仅支持从美国站定稿创建")
        sku = source["sku"]
        if kind == "refresh_image":
            experts = ["fact", "design", "review"]
    if sku not in (CHARGER_SKU, "VL-PB10K"):
        raise HTTPException(400, "请从演示商品中选择 SKU")
    if kind == "holiday" and "design" not in experts:
        experts = list(DEFAULT_EXPERTS)
    product = CHARGER_NAME if sku == CHARGER_SKU else "10000mAh 移动电源"
    site = "amazon_de" if kind == "localize" else "amazon_us"
    label = {"localize": "德国站", "refresh_image": "老品换图", "holiday": "节日上新"}.get(kind)
    title = f"{label or 'US'} · 岚川 {product}"
    task_id = nid("task")
    now = time.time()
    run(
        """insert into tasks(id,title,site,sku,product_name,task_type,status,cohort,expert_ids,
               source_task_id,model_override,template_label,created_at)
           values (?,?,?,?,?,?,'awaiting_facts','session',?,?,?,?,?)""",
        (task_id, title, site, sku, product, kind, dumps(experts), source["id"] if source else None,
         body.model_override, source["template_label"] if kind == "refresh_image" else "", now),
    )
    with transaction() as con:
        if source:
            _inherit_source(con, task_id, source, kind == "refresh_image")
        else:
            insert_product_facts(con, task_id, sku)
    missing = [f["name"] for f in q("select name from facts where task_id=? and forbid=1", (task_id,))]
    summary = "已复用定稿事实" if source else "请确认功率冲突与缺失项"
    run("insert into messages(id, task_id, text, created_at) values (?,?,?,?)",
        (nid("msg"), task_id, body.text.strip() or title, now))
    run("""insert into cards(id, task_id, expert_id, type, status, payload, version, created_at)
           values (?,?,'fact','fact','ready',?,1,?)""",
        (nid("card"), task_id, dumps({"summary": summary, "inherited": bool(source)}), now))
    event(task_id, "task_create", {"task_type": kind, "user": user["id"]})
    event(task_id, "material_import", {"sku": sku, "missing": missing})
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
@transaction()
def confirm_fact(task_id: str, name: str, body: ConfirmIn, user=Depends(current_user)):
    guard(user, OPS)
    task = require_task(task_id, "awaiting_facts")
    if task["source_task_id"]:
        raise HTTPException(409, "本任务沿用已定稿的商品事实")
    if name == "missing" and body.choice == "omit":
        run("""update facts set acknowledged=1, forbid=1, value='' where task_id=?
               and erp='' and spec='' and acknowledged=0""", (task_id,))
        value = ""
    else:
        fact = one("select * from facts where task_id=? and name=?", (task_id, name))
        if not fact:
            raise HTTPException(404, "没有这个字段")
        choice = body.choice
        if choice in ("spec", "erp") and fact["erp"] and fact["spec"] and fact["erp"] != fact["spec"]:
            value = fact[choice]
        elif choice in ("fill", "omit") and not fact["erp"] and not fact["spec"]:
            value = body.value.strip() if choice == "fill" else ""
            if choice == "fill" and not value:
                raise HTTPException(400, "先填写已核实的内容")
        else:
            raise HTTPException(400, "该字段不能这样确认")
        run("""update facts set value=?, kind=?, acknowledged=1, forbid=? where task_id=? and name=?""",
            (value, "confirmed" if value else "missing", int(not value), task_id, name))
    payload = {"field": name, "choice": body.choice, "value": value, "user": user["id"]}
    if body.message.strip():
        payload["message"] = body.message.strip()
    event(task_id, "fact_conflict_confirm", payload)
    touch(task_id)
    pending = one("select count(*) c from facts where task_id=? and acknowledged=0", (task_id,))["c"]
    summary = "事实已确认，可以开始生成。" if not pending else f"还有 {pending} 项待确认。"
    run("update cards set payload=? where task_id=? and type='fact'",
        (dumps({"summary": summary, "inherited": False}), task_id))
    return view(task_id)


@app.post("/v1/tasks/{task_id}/generate")
@transaction()
def generate(task_id: str, user=Depends(current_user)):
    guard(user, OPS)
    require_task(task_id, "awaiting_facts")
    if one("select 1 from facts where task_id=? and acknowledged=0", (task_id,)):
        raise HTTPException(400, "还有冲突或缺失项未确认")
    if quota_used() >= QUOTA_TOTAL:
        raise HTTPException(400, "额度已用完")
    return _start(task_id, "generate_submit", user["id"])


@app.post("/v1/tasks/{task_id}/retry")
@transaction()
def retry(task_id: str, user=Depends(current_user)):
    guard(user, OPS)
    require_task(task_id, "failed")
    run("update cards set status='superseded' where task_id=? and type='error'", (task_id,))
    return _start(task_id, "generate_retry", user["id"])


def _start(task_id: str, action: str, user_id: str):
    run("update tasks set run_lock=?, status='generating' where id=?", (nid("run"), task_id))
    event(task_id, action, {"user": user_id})
    touch(task_id)
    start_generate(task_id, background=True)
    return view(task_id)


@transaction()
def _scene_card(task_id: str, card_id: str | None, user) -> dict:
    guard(user, DESIGN)
    task = require_task(task_id, "ready_to_edit")
    if task["sku"] != CHARGER_SKU:
        raise HTTPException(404, "这件商品暂无可选场景图")
    if task["run_lock"]:
        raise HTTPException(409, "这一套正在生成")
    card = current_image_card(task_id)
    if not card:
        raise HTTPException(404, "这套内容还没有场景图")
    if card_id is not None and card_id != card["id"]:
        raise HTTPException(409, "当前场景已更新，请重新打开选图")
    return card


@app.get("/v1/tasks/{task_id}/scene-options")
def scene_options(task_id: str, card_id: str | None = None, user=Depends(current_user)):
    card = _scene_card(task_id, card_id, user)
    return {
        "card_id": card["id"],
        "current_variant": loads(card["payload"]).get("variant", 0),
        "options": [
            {"variant": variant, "label": label,
             "url": f"/v1/tasks/{task_id}/scene-options/{variant}?card_id={card['id']}"}
            for variant, (_, label) in enumerate(CHARGER_SCENES)
        ],
    }


@app.get("/v1/tasks/{task_id}/scene-options/{variant}")
def scene_option_image(task_id: str, variant: int, card_id: str, user=Depends(current_user)):
    if not 0 <= variant < len(CHARGER_SCENES):
        raise HTTPException(404, "找不到这张场景图")
    card = _scene_card(task_id, card_id, user)
    overlay = loads(card["payload"])["scene"].get("overlay", "")
    try:
        image = charger_scene_preview(variant, overlay)
    except OSError as exc:
        raise HTTPException(503, "场景图暂时无法预览，请重试") from exc
    return Response(content=image, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.post("/v1/tasks/{task_id}/partial")
@transaction()
def partial(task_id: str, body: PartialIn, user=Depends(current_user)):
    guard(user, OPS if body.action == "rewrite" else DESIGN)
    task = require_task(task_id, "ready_to_edit")
    if task["task_type"] == "refresh_image" and body.action == "rewrite":
        raise HTTPException(409, "换图任务的已审文案已锁定")
    if task["run_lock"]:
        raise HTTPException(409, "这一套正在生成")
    if body.action not in ("rewrite", "change_bg", "inpaint", "overlay"):
        raise HTTPException(400, "不支持这个修改")
    try:
        changed_card_id = apply_partial(
            task_id, body.action, body.target, body.instruction, user_id=user["id"], message=body.message.strip(),
            variant=body.variant, base_card_id=body.base_card_id,
        )
    except StaleEditError as exc:
        raise HTTPException(409, str(exc)) from exc
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(400, str(exc)) from exc
    if changed_card_id:
        touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/review/submit")
@transaction()
def submit_review(task_id: str, user=Depends(current_user)):
    guard(user, OPS)
    task = require_task(task_id, "ready_to_edit")
    require_valid(task_id)
    run("update cards set status='superseded' where task_id=? and type='human_review'", (task_id,))
    if task["partial_at_submit"] is None:
        run("update tasks set partial_at_submit=? where id=?", (task["partial_edit_count"], task_id))
    run("update tasks set status='in_review',submitted_by=? where id=?", (user["id"], task_id))
    run(
        "insert into cards(id, task_id, expert_id, type, status, payload, version, created_at) values (?,?,?,?,?,?,?,?)",
        (nid("card"), task_id, "review", "human_review", "ready", dumps({"waiting": True}), 1, time.time()),
    )
    event(task_id, "review_submit", {"partial": task["partial_edit_count"], "user": user["id"]})
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/review")
@transaction()
def review(task_id: str, body: ReviewIn, user=Depends(current_user)):
    guard(user, REVIEW)
    task = require_task(task_id, "in_review")
    if task["submitted_by"] == user["id"]:
        raise HTTPException(403, "请另一位成员审核此版本")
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
            "update cards set payload=? where task_id=? and type='human_review' and status='ready'",
            (dumps({"result": "reject", "reason": label, "note": body.note or ""}), task_id),
        )
        event(task_id, "review_action", {"action": "reject", "reason": body.reason_code, "note": body.note, "user": user["id"]})
    elif body.action in ("pass", "revise_pass"):
        diff = ""
        revised_card_id = None
        if body.action == "revise_pass":
            if task["task_type"] == "refresh_image":
                raise HTTPException(409, "老品换图只允许修改图片")
            card = one("select * from cards where task_id=? and type='copy' and status='ready' order by created_at desc limit 1", (task_id,))
            if not card:
                raise HTTPException(400, "没有可改的文案")
            payload = loads(card["payload"], {})
            bullets = payload.get("bullets") or []
            index = body.bullet_index
            selected = next((item for item in bullets if item["index"] == index), None)
            new_text = (body.text or "").strip()
            if not selected or not new_text or new_text == selected["text"]:
                raise HTTPException(400, "请选择有效的卖点并填写修改后的内容")
            old = selected["text"]
            selected["text"] = new_text
            selected["used_facts"] = []
            payload["diff"] = {"target": f"bullet:{index}", "before": old, "after": new_text}
            require_valid(task_id, payload)
            run("update cards set status='superseded' where id=?", (card["id"],))
            revised_card_id = nid("card")
            run("""insert into cards(id,task_id,expert_id,type,status,payload,version,parent_card_id,created_at)
                   values(?,?,?,'copy','ready',?,?,?,?)""",
                (revised_card_id, task_id, card["expert_id"], dumps(payload), card["version"]+1, card["id"], now))
            diff = f"第 {index} 条：{old} → {new_text}"
        else:
            require_valid(task_id)
        result = "revise_pass" if body.action == "revise_pass" else "pass"
        run(
            "update tasks set status='approved', first_review_result=coalesce(first_review_result,?) where id=?",
            (result, task_id),
        )
        run(
            "update cards set payload=? where task_id=? and type='human_review' and status='ready'",
            (dumps({"result": result, "diff": diff}), task_id),
        )
        run(
            "insert into cards(id, task_id, expert_id, type, status, payload, version, created_at) values (?,?,?,?,?,?,?,?)",
            (nid("card"), task_id, "review", "finalize", "ready", dumps({"locked": False, "exports": []}), 1, now),
        )
        decision = {"action": result, "diff": diff, "user": user["id"]}
        if revised_card_id:
            decision["card_id"] = revised_card_id
        event(task_id, "review_action", decision)
    else:
        raise HTTPException(400, "审核只有通过、修改后通过、驳回")
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/finalize")
@transaction()
def finalize(task_id: str, user=Depends(current_user)):
    guard(user, OPS)
    require_task(task_id, "approved")
    require_valid(task_id)
    now = time.time()
    run("update tasks set status='finalized', finalized_at=? where id=?", (now, task_id))
    run(
        "update cards set payload=? where task_id=? and type='finalize' and status='ready'",
        (dumps({"locked": True, "exports": []}), task_id),
    )
    event(task_id, "content_finalize", {"active_seconds": active_seconds(task_id), "user": user["id"]})
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/back")
@transaction()
def step_back(task_id: str, user=Depends(current_user)):
    guard(user, OPS)
    task = require_task(task_id, "in_review", "approved", "finalized", "exported")
    status = task["status"]
    if status == "exported":
        run("update tasks set status='finalized' where id=?", (task_id,))
        event(task_id, "export_reopen", {"user": user["id"]})
    else:
        run("""update tasks set status='ready_to_edit', finalized_at=null, submitted_by=null,
               partial_at_submit=case when first_review_result is null then null else partial_at_submit end,
               first_review_eligible=case when status='finalized' then 0 else first_review_eligible end
               where id=?""", (task_id,))
        run("""update cards set status='superseded' where task_id=?
               and type in ('human_review','finalize') and status='ready'""", (task_id,))
        action = {"in_review": "review_withdraw", "approved": "review_reopen", "finalized": "finalize_revoke"}
        event(task_id, action[status], {"user": user["id"]})
    touch(task_id)
    return view(task_id)


@app.post("/v1/tasks/{task_id}/finalize/revoke")
@transaction()
def revoke(task_id: str, user=Depends(current_user)):
    guard(user, OPS)
    require_task(task_id, "finalized")
    return step_back(task_id, user)


def _add_photos(wb: Workbook, task_id: str):
    card = one("select payload from cards where task_id=? and type='image' and status='ready' order by version desc limit 1", (task_id,))
    if not card:
        return
    photos = loads(card["payload"], {})
    sheet = wb.create_sheet("定稿图片")
    sheet.append(["白底主图", "场景图"])
    sheet.row_dimensions[2].height = 244
    for column, key in (("A", "hero"), ("B", "scene")):
        sheet.column_dimensions[column].width = 48
        source = _file_path(photos[key]["file_id"])
        with Image.open(source) as im:
            im.thumbnail((320, 320), Image.Resampling.LANCZOS)
            thumbnail = BytesIO()
            im.convert("RGB").save(thumbnail, "JPEG", quality=92)
            thumbnail.seek(0)
        sheet.add_image(WorkbookImage(thumbnail), f"{column}2")


@app.post("/v1/tasks/{task_id}/export")
@transaction()
def export(task_id: str, body: ExportIn, user=Depends(current_user)):
    guard(user, OPS)
    task = require_task(task_id, "finalized", "exported")
    require_valid(task_id)
    copy = one("select * from cards where task_id=? and type='copy' and status='ready' order by created_at desc limit 1", (task_id,))
    payload = loads(copy["payload"], {}) if copy else {}
    bullets = payload.get("bullets") or []
    now = time.time()
    if body.channel == "xlsx":
        wb = Workbook()
        ws = wb.active
        ws.title = "Listing"
        ws.append(["sku", "site", "title", "bullet1", "bullet2", "bullet3", "bullet4", "bullet5", "template", "model_cost", "description"])
        row = [task["sku"], task["site"], payload.get("title", "")]
        for i in range(5):
            row.append(bullets[i]["text"] if i < len(bullets) else "")
        row.extend([task["template_label"] or "", round(task["model_cost"] or 0, 2), payload.get("description", "")])
        ws.append(row)
        facts = wb.create_sheet("商品依据")
        facts.append(["字段", "采用值", "ERP", "规格书"])
        for fact in q("select * from facts where task_id=?", (task_id,)):
            facts.append([fact["label"], "本次不提及" if fact["forbid"] else fact["value"], fact["erp"], fact["spec"]])
        for sheet in (ws, facts):
            sheet.freeze_panes = "A2"
            for column in sheet.columns:
                sheet.column_dimensions[column[0].column_letter].width = min(55, max(16, max(len(str(c.value)) for c in column)))
                for cell in column:
                    cell.alignment = Alignment(vertical="center", wrap_text=True)
                    if cell.data_type == "f":
                        cell.data_type = "s"
        ws.row_dimensions[2].height = 96
        for row in range(2, facts.max_row + 1):
            facts.row_dimensions[row].height = 32
        _add_photos(wb, task_id)
        for sheet in wb:
            sheet.row_dimensions[1].height = 24
            for header in sheet[1]:
                header.font = Font(bold=True, color="FFFFFF")
                header.fill = PatternFill("solid", fgColor="34634F")
        bio = BytesIO()
        wb.save(bio)
        bio.seek(0)
        event(task_id, "content_export", {"channel": "xlsx", "user": user["id"]})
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
        event(task_id, "content_export", {"channel": "erp", "draft_id": draft_id, "simulated": True, "user": user["id"]})
        run("update tasks set status='exported', exported_at=coalesce(exported_at,?) where id=?", (now, task_id))
        _mark_export(task_id, "erp", draft_id)
        touch(task_id)
        return {"ok": True, "draft_id": draft_id, "simulated": True}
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


def _file_path(file_id: str) -> Path:
    row = one("select path from files where id=?", (file_id,))
    if not row:
        raise HTTPException(404, "没有这个文件")
    path = Path(row["path"]).resolve()
    root = (DATA / "files").resolve()
    if root not in path.parents or not path.is_file():
        raise HTTPException(404, "没有这个文件")
    return path


@app.get("/v1/files/{file_id}")
def file(file_id: str):
    return FileResponse(_file_path(file_id))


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
    return {"ok": True, "message": "演示配置已记录，Auto 使用离线样稿。"}


@app.post("/v1/members")
def add_member(body: MemberIn, user=Depends(current_user)):
    guard(user, ADMIN)
    if body.role not in ROLE_LABEL:
        raise HTTPException(400, "没有这个角色")
    mid = nid("mem")
    run("insert into members(id, name, role) values (?,?,?)", (mid, body.name.strip(), body.role))
    return {"members": q("select * from members")}


@app.get("/v1/illustrations/charger-{name}.jpg")
def charger_illustration(name: str):
    if name not in charger_art.REFERENCES:
        raise HTTPException(404, "没有这张示意图")
    return Response(content=charger_art.thumbnail(name), media_type="image/jpeg")


@app.get("/v1/report")
@transaction()
def report(user=Depends(current_user)):
    return build_report(QUOTA_TOTAL)


@app.post("/v1/demo/reset")
def demo_reset(user=Depends(current_user)):
    reset()
    enterprise.init()
    return {"ok": True}



class EnterpriseCreate(BaseModel):
    text: str = ""
    store: str = "A店"
    linked_task: str | None = None


class EnterpriseAsk(BaseModel):
    text: str


@app.get("/v1/enterprise/route")
def enterprise_route(text: str, user=Depends(current_user)):
    return {"route": enterprise.classify(text)}


@app.get("/v1/enterprise/conversations")
def enterprise_list(user=Depends(current_user)):
    return {"conversations": enterprise.list_conversations(user)}


@app.post("/v1/enterprise/conversations")
def enterprise_create(body: EnterpriseCreate, user=Depends(current_user)):
    return enterprise.create(user, body.text, body.store, body.linked_task)


@app.get("/v1/enterprise/conversations/{cid}")
def enterprise_history(cid: str, user=Depends(current_user)):
    return enterprise.history(cid, user)


@app.post("/v1/enterprise/conversations/{cid}/messages")
def enterprise_ask(cid: str, body: EnterpriseAsk, user=Depends(current_user)):
    return enterprise.ask(cid, user, body.text)


@app.get("/v1/enterprise/sources/{doc_id}/{version}/{section}")
def enterprise_source(doc_id: str, version: str, section: str, user=Depends(current_user)):
    return enterprise.citation(doc_id, version, section, user)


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
