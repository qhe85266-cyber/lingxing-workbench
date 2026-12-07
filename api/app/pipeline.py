# -*- coding: utf-8 -*-
"""生成子图：文案 → 出图 → 审核。

事实确认和人工审核留在 API 里，先落库再进入或离开这张图。
演示进程用 LangGraph 串起这三个节点；生产方案在事实确认后把文案和出图 fan-out。
"""

import os
import threading
import time
import traceback
from typing import TypedDict

from app.content import (
    DE_BULLETS,
    DE_TITLE,
    PARTIAL_PRICE,
    PRICE,
    TEMPLATE_DE,
    TEMPLATE_US,
    US_BULLET3_REWRITE,
    US_BULLETS,
    US_BULLETS_BAD,
    US_TITLE,
)
from app.db import add_usage, dumps, event, extra_banned, loads, nid, one, q, run
from app.images import H, W, render
from app.rules import check_copy, strip_banned

try:
    from langgraph.graph import END, START, StateGraph

    HAS_GRAPH = True
except Exception:
    HAS_GRAPH = False


class GState(TypedDict, total=False):
    task_id: str
    site: str
    skip_image: bool
    overlay: str
    handoff: bool


def pause(seconds: float):
    if os.environ.get("LX_FAST") == "1":
        return
    time.sleep(seconds)


def _experts(task) -> list[str]:
    return loads(task["expert_ids"], [])


def _card(task_id, expert, type_, status, payload, version=1, parent=None):
    cid = nid("card")
    run(
        "insert into cards(id, task_id, expert_id, type, status, payload, version, parent_card_id, created_at) values (?,?,?,?,?,?,?,?,?)",
        (cid, task_id, expert, type_, status, dumps(payload), version, parent, time.time()),
    )
    return cid


def _fail(task_id: str, message: str):
    _card(task_id, "review", "error", "ready", {"reason_code": "model_timeout", "message": message, "next": "retry"})
    run("update tasks set status='ready_to_edit', run_lock=null where id=?", (task_id,))


def _running_id(task_id: str, type_: str) -> str | None:
    row = one("select id from cards where task_id=? and type=? and status='running' order by created_at desc limit 1", (task_id, type_))
    return row["id"] if row else None


def _settle(card_id: str | None, task_id: str, expert: str, type_: str, payload: dict) -> str:
    if card_id:
        run(
            "update cards set status='ready', expert_id=?, type=?, payload=?, created_at=? where id=?",
            (expert, type_, dumps(payload), time.time(), card_id),
        )
        return card_id
    return _card(task_id, expert, type_, "ready", payload)


def node_copy(state: GState) -> dict:
    task_id = state["task_id"]
    site = state["site"]
    running = _running_id(task_id, "copy")
    pause(0.45)
    override = one("select model_override from tasks where id=?", (task_id,))["model_override"]
    banned = extra_banned()
    forbid = True
    if override:
        tier = override if override in PRICE else "strong"
        title, bullets = (DE_TITLE, DE_BULLETS) if site == "amazon_de" else (US_TITLE, US_BULLETS)
        issues = check_copy(site, title, bullets, forbid, banned)
        add_usage(task_id, "copy", tier, PRICE.get(tier, PRICE["strong"]), 0, False)
        retries = []
    elif site == "amazon_de":
        title, bullets = DE_TITLE, DE_BULLETS
        issues = check_copy(site, title, bullets, forbid, banned)
        add_usage(task_id, "copy", "strong", PRICE["strong"], 0, False)
        retries = []
        tier = "strong"
    else:
        issues = check_copy(site, US_TITLE, US_BULLETS_BAD, forbid, banned)
        add_usage(task_id, "copy", "medium", PRICE["medium"], 0, False)
        pause(0.7)
        title, bullets = US_TITLE, [dict(b) for b in US_BULLETS]
        issues = check_copy(site, title, bullets, forbid, banned)
        if issues:
            bullets = strip_banned(bullets, banned)
            issues = check_copy(site, title, bullets, forbid, banned)
        add_usage(task_id, "copy", "strong", PRICE["strong"], 1, True)
        retries = [{"target": "bullet:5", "from": "medium", "to": "strong", "reason": "禁用词和未确认认证"}]
        tier = "strong"
    if issues:
        _settle(
            running,
            task_id,
            "copy",
            "error",
            {"reason_code": "rule_reject", "message": "文案两次重试后仍未通过规则，已转人工。", "next": "edit_by_hand", "issues": issues},
        )
        run("delete from cards where task_id=? and type='image' and status='running'", (task_id,))
        return {"handoff": True}
    template = TEMPLATE_DE if site == "amazon_de" else TEMPLATE_US
    run("update tasks set template_label=? where id=?", (template, task_id))
    _settle(
        running,
        task_id,
        "local" if site == "amazon_de" else "copy",
        "copy",
        {
            "title": title,
            "bullets": bullets,
            "tier": tier,
            "retries": retries,
            "template": template,
            "scope": "标题、五点。描述、Search Terms、A+ 模块本期不生成。",
            "override": bool(override),
        },
    )
    return {}


def node_image(state: GState) -> dict:
    task_id = state["task_id"]
    running = _running_id(task_id, "image")
    if state.get("skip_image"):
        if running:
            run("delete from cards where id=?", (running,))
        return {}
    pause(0.45)
    add_usage(task_id, "image", "image_std", PRICE["image_std"], 0, False)
    pause(0.35)
    hero_id, scene_id = _paint(task_id, 0, state.get("overlay") or "30W Fast Charging")
    add_usage(task_id, "image", "image_hi", PRICE["image_hi"], 1, True)
    _settle(
        running,
        task_id,
        "design",
        "image",
        {
            "hero": {"file_id": hero_id, "w": W, "h": H, "label": "主图"},
            "scene": {"file_id": scene_id, "w": W, "h": H, "label": "场景图", "overlay": state.get("overlay") or "30W Fast Charging"},
            "variant": 0,
            "retries": [{"target": "scene", "from": "image_std", "to": "image_hi", "reason": "首次还原度未过，主体已用原图像素贴回"}],
            "note": "模型只生成背景。Logo、接口和颜色来自参考图层。卖点文字由排版贴上。",
        },
    )
    return {}


def node_review(state: GState) -> dict:
    task_id = state["task_id"]
    if state.get("handoff"):
        run("update tasks set status='ready_to_edit', run_lock=null where id=?", (task_id,))
        return {}
    add_usage(task_id, "review", "small", PRICE["small"], 0, False)
    usages = q("select * from usages where task_id=? order by id", (task_id,))
    retries = [u for u in usages if u["retry_index"] and u["retry_index"] > 0]
    _card(
        task_id,
        "review",
        "auto_review",
        "ready",
        {
            "passed": True,
            "issues": [],
            "retries": [
                {
                    "node": u["node"],
                    "from": "medium" if u["node"] == "copy" else "image_std",
                    "to": u["tier"],
                    "attempt": u["retry_index"],
                    "cap": 2 if u["node"] == "copy" else 3,
                }
                for u in retries
            ],
            "must_check": ["认证字段为空，正文不得出现认证宣称。请人工看一眼。"],
            "tone": "品牌语气由审核模型打分，这次不自动重写，留给人工。",
        },
    )
    run("update tasks set status='ready_to_edit', run_lock=null where id=?", (task_id,))
    event(task_id, "auto_review_pass", {})
    return {}


def _compile():
    if not HAS_GRAPH:
        return None
    graph = StateGraph(GState)
    graph.add_node("copy", node_copy)
    graph.add_node("image", node_image)
    graph.add_node("review", node_review)
    graph.add_edge(START, "copy")
    graph.add_conditional_edges(
        "copy",
        lambda s: "review" if s.get("skip_image") or s.get("handoff") else "image",
        {"review": "review", "image": "image"},
    )
    graph.add_edge("image", "review")
    graph.add_edge("review", END)
    return graph.compile()


_RUNNER = None


def _runner():
    global _RUNNER
    if _RUNNER is None and HAS_GRAPH:
        _RUNNER = _compile()
    return _RUNNER


def _paint(task_id: str, variant: int, overlay: str) -> tuple[str, str]:
    from app.db import FILES

    hero = nid("file")
    scene = nid("file")
    hero_path = FILES / f"{hero}.png"
    scene_path = FILES / f"{scene}.png"
    render(hero_path, "hero")
    render(scene_path, "scene", variant, overlay)
    run("insert into files(id, path, w, h) values (?,?,?,?)", (hero, str(hero_path), W, H))
    run("insert into files(id, path, w, h) values (?,?,?,?)", (scene, str(scene_path), W, H))
    return hero, scene


def run_generate(task_id: str):
    token = one("select run_lock from tasks where id=?", (task_id,))["run_lock"]
    run("insert into runs(id, task_id, start, end) values (?,?,?,null)", (token, task_id, time.time()))
    try:
        task = one("select * from tasks where id=?", (task_id,))
        experts = _experts(task)
        _card(task_id, "local" if task["site"] == "amazon_de" else "copy", "copy", "running", {"message": "正在按已确认事实写标题和五点"})
        if "design" in experts and task["site"] != "amazon_de":
            _card(task_id, "design", "image", "running", {"message": "正在保留主体并生成场景"})
        state: GState = {
            "task_id": task_id,
            "site": task["site"],
            "skip_image": not ("design" in experts and task["site"] != "amazon_de"),
            "overlay": "30W Schnellladen" if task["site"] == "amazon_de" else "30W Fast Charging",
        }
        runner = _runner()
        if runner is not None:
            runner.invoke(state)
        else:
            state.update(node_copy(state))
            if not state.get("skip_image") and not state.get("handoff"):
                node_image(state)
            node_review(state)
        task = one("select status, expert_ids from tasks where id=?", (task_id,))
        if task and task["status"] == "ready_to_edit":
            for eid in loads(task["expert_ids"], []):
                custom = one("select * from custom_experts where id=?", (eid,))
                if custom:
                    _card(
                        task_id,
                        eid,
                        "sop",
                        "ready",
                        {"name": custom["name"], "sop": custom["sop"], "note": "已按客户专属工作方法核对卖点顺序。标准链路没有被改写。"},
                    )
    except Exception as exc:
        traceback.print_exc()
        _fail(task_id, f"生成中断：{exc}")
    finally:
        run("update runs set end=? where id=?", (time.time(), token))
        run("delete from cards where task_id=? and status='running'", (task_id,))
        current = one("select status from tasks where id=?", (task_id,))
        if current and current["status"] == "generating":
            _fail(task_id, "生成没有完成，锁已放开。可以再试一次。")
        run("update tasks set run_lock=null where id=? and run_lock=?", (task_id, token))


def start_generate(task_id: str, background: bool = True):
    if background:
        threading.Thread(target=run_generate, args=(task_id,), daemon=True).start()
    else:
        run_generate(task_id)


def apply_partial(task_id: str, action: str, target: str, instruction: str) -> str:
    tier, cost = PARTIAL_PRICE[action]
    add_usage(task_id, action, tier, cost, 0, False)
    run("update tasks set partial_edit_count = partial_edit_count + 1 where id=?", (task_id,))
    event(task_id, "partial_edit", {"action": action, "target": target})
    if action == "rewrite":
        current = one(
            "select * from cards where task_id=? and type='copy' and status='ready' order by created_at desc limit 1",
            (task_id,),
        )
        payload = loads(current["payload"], {})
        bullets = payload["bullets"]
        index = 3
        if target.startswith("bullet:"):
            index = int(target.split(":")[1])
        text = instruction.strip() or US_BULLET3_REWRITE
        for b in bullets:
            if b["index"] == index:
                b["text"] = text
        run("update cards set status='superseded' where id=?", (current["id"],))
        return _card(
            task_id,
            current["expert_id"],
            "copy",
            "ready",
            {**payload, "bullets": bullets, "edited": f"第 {index} 条已重写，其余块没有重跑"},
            version=current["version"] + 1,
            parent=current["id"],
        )
    current = one(
        "select * from cards where task_id=? and type='image' and status='ready' order by created_at desc limit 1",
        (task_id,),
    )
    if not current:
        raise RuntimeError("还没有可以改的图片")
    payload = loads(current["payload"], {})
    variant = int(payload.get("variant") or 0)
    overlay = payload["scene"]["overlay"]
    note = payload.get("note", "")
    if action == "change_bg":
        variant = (variant + 1) % 3
        note = "已换背景。主体图层原样贴回，文案没有重跑。"
    elif action == "inpaint":
        variant = (variant + 1) % 3
        note = "已按遮罩局部重绘背景道具。Logo 和接口仍是参考图像素。"
    elif action == "overlay":
        overlay = instruction.strip() or overlay
        note = "只改了后期贴字，没有调用出图模型重画主体。"
    hero_id = payload["hero"]["file_id"]
    _, scene_id = _paint(task_id, variant, overlay)
    # _paint 会多写一张主图，场景图用新的。主图沿用上一版。
    run("update cards set status='superseded' where id=?", (current["id"],))
    return _card(
        task_id,
        "design",
        "image",
        "ready",
        {
            **payload,
            "hero": payload["hero"],
            "scene": {**payload["scene"], "file_id": scene_id, "overlay": overlay},
            "variant": variant,
            "note": note,
        },
        version=current["version"] + 1,
        parent=current["id"],
    )
