"""本地演示工作流。以确认的事实生成样稿，按规则进行局部重试和复核。"""

import os
import re
import threading
import time
import traceback
from contextlib import contextmanager
from typing import TypedDict

from app.content import CHARGER_SKU, PARTIAL_PRICE, PRICE
from app.db import add_usage, dumps, event, extra_banned, loads, nid, one, q, run, transaction
from app.drafts import draft_copy, rewrite_value, sample_first_pass, scene_caption
from app.images import H, W, render
from app.rules import check_copy

try:
    from langgraph.graph import END, START, StateGraph
    HAS_GRAPH = True
except ImportError:
    HAS_GRAPH = False


class GState(TypedDict):
    task_id: str
    task: dict
    facts: dict
    skip_copy: bool
    skip_image: bool


class StaleEditError(RuntimeError):
    """编辑面板打开之后，任务内容已更新。"""


def pause(seconds: float):
    if os.environ.get("LX_FAST") != "1":
        time.sleep(seconds)


def _facts(task_id):
    return {
        row["name"]: row["value"]
        for row in q("select name, value from facts where task_id=? and acknowledged=1 and forbid=0", (task_id,))
    }


def _needs_image(task):
    return task["site"] != "amazon_de" and (
        task["task_type"] in {"holiday", "refresh_image"} or "design" in loads(task["expert_ids"], [])
    )


def _current(task_id, kind):
    return one(
        """select * from cards where task_id=? and type=? and status='ready'
           order by created_at desc, id desc limit 1""",
        (task_id, kind),
    )


def current_image_card(task_id: str) -> dict | None:
    return _current(task_id, "image")


def _card(task_id, expert, kind, status, payload, previous=None):
    cid = nid("card")
    if previous:
        run("update cards set status='superseded' where id=?", (previous["id"],))
    run(
        """insert into cards(id,task_id,expert_id,type,status,payload,version,parent_card_id,created_at)
           values (?,?,?,?,?,?,?,?,?)""",
        (cid, task_id, expert, kind, status, dumps(payload), previous["version"] + 1 if previous else 1,
         previous["id"] if previous else None, time.time()),
    )
    return cid


def _check(task, facts, draft, caption=""):
    return check_copy(
        task["site"], draft["title"], draft["bullets"], not facts.get("certification"), extra_banned(),
        sku=task["sku"], facts=facts, description=draft.get("description", ""), overlay=caption,
    )


def validate_task(task_id: str, replacement: dict | None = None) -> list:
    """Recheck the latest deliverables, including a pending reviewer edit, before approval."""
    task = one("select * from tasks where id=?", (task_id,))
    copy = _current(task_id, "copy")
    if not copy:
        return [{"type": "缺少文案", "text": "标题和卖点", "suggest": "请先生成文案。"}]
    draft = replacement if replacement is not None else loads(copy["payload"])
    image = _current(task_id, "image")
    caption = loads(image["payload"]).get("scene", {}).get("overlay", "") if image else ""
    facts = _facts(task_id)
    issues = _check(task, facts, draft, caption)
    if _needs_image(task) and not image and task["cohort"] == "session":
        issues.append({"type": "缺少图片", "text": "商品图", "suggest": "请等待选图完成。"})
    return issues


def node_copy(state: GState) -> dict:
    task_id, task, facts = state["task_id"], state["task"], state["facts"]
    site, sku = task["site"], task["sku"]
    expert = "local" if site == "amazon_de" else "copy"
    running = _card(task_id, expert, "copy", "running", {"message": "正在根据已确认的参数生成标题、五点和描述"})
    pause(0.55)

    override = task["model_override"]
    tier = override if override in ("medium", "strong") else ("strong" if site == "amazon_de" else "medium")
    sample = sample_first_pass if not override and site == "amazon_us" else draft_copy
    holiday = task["task_type"] == "holiday"
    draft = sample(sku, facts["power"], site, holiday=holiday)
    issues = _check(task, facts, draft)
    first_draft = {**draft, "issues": issues}
    retries = []
    add_usage(task_id, "copy", tier, PRICE[tier], 0, False)
    if issues and not override and tier == "medium":
        targets = list(dict.fromkeys(issue["target"] for issue in issues))
        reason = "、".join(dict.fromkeys(issue["type"] for issue in issues))
        run("update cards set payload=? where id=?",
            (dumps({"message": f"发现{reason}，正在修订问题卖点。"}), running))
        pause(0.85)
        corrected = draft_copy(sku, facts["power"], site, holiday=holiday)
        draft = {**draft, "bullets": [
            fixed if f"bullet:{original['index']}" in targets else original
            for original, fixed in zip(draft["bullets"], corrected["bullets"])
        ]}
        retries.append({"target": ", ".join(targets), "from": tier, "to": "strong", "reason": reason})
        tier = "strong"
        add_usage(task_id, "copy", tier, PRICE[tier], 1, True)

    category = "充电器" if sku == CHARGER_SKU else "移动电源"
    site_name = "Amazon DE · 术语表" if site == "amazon_de" else "Amazon US"
    template = f"{site_name} · {category} · " + ("商品事实模板" if sku == CHARGER_SKU else "岚川语气")
    payload = {
        **draft, "tier": tier, "first_draft": first_draft, "retries": retries,
        "template": template, "scope": "标题、五点、长描述", "override": bool(override),
    }
    with transaction():
        run("update tasks set template_label=? where id=?", (template, task_id))
        if issues:
            run("update tasks set first_review_eligible=0 where id=?", (task_id,))
        run("update cards set status='ready', payload=? where id=?", (dumps(payload), running))
    return {}


@contextmanager
def _pictures(sku, variant, overlay, *, include_hero):
    """Keep the database rows and image files together even if the second render fails."""
    from app.db import FILES

    paths = []
    metadata = {}
    try:
        for kind in ("hero", "scene") if include_hero else ("scene",):
            fid = nid("file")
            path = FILES / f"{fid}.png"
            paths.append(path)
            render(path, kind, variant, overlay, sku=sku)
            metadata[kind] = {"file_id": fid, "w": W, "h": H, "label": "主图" if kind == "hero" else "场景图"}
        metadata["scene"]["overlay"] = overlay
        with transaction():
            for photo, path in zip(metadata.values(), paths):
                run("insert into files(id,path,w,h) values(?,?,?,?)", (photo["file_id"], str(path), W, H))
            yield metadata
    except Exception:
        for path in paths:
            path.unlink(missing_ok=True)
        raise


def _background(instruction: str, previous: int | None, *, charger=False) -> int:
    if re.search("节日|圣诞|出行|差旅|假日|旅行|holiday|christmas|travel|trip", instruction, re.I):
        return 1
    if charger and re.search("办公桌|office desk", instruction, re.I):
        return 2
    if re.search("日常|办公|桌面|desk|office", instruction, re.I):
        return 0
    return int(previous is not None and previous != 1)


def _initial_background(task):
    if task["task_type"] == "holiday":
        return 1
    previous = None
    if task["task_type"] == "refresh_image":
        source = _current(task["source_task_id"], "image")
        previous = loads(source["payload"]).get("variant", 0) if source else 0
    message = one("select text from messages where task_id=? order by created_at limit 1", (task["id"],))
    return _background(message["text"] if message else "", previous, charger=task["sku"] == CHARGER_SKU)


def node_image(state: GState) -> dict:
    task_id, task = state["task_id"], state["task"]
    sku = task["sku"]
    message = "正在按接口标注筛选充电器示意图" if sku == CHARGER_SKU else "正在匹配商品参考图"
    running = _card(task_id, "design", "image", "running", {"message": message})
    variant = _initial_background(task)
    caption = scene_caption(sku, state["facts"]["power"])
    note = "场景图贴字采用本次确认的功率。"
    if sku == CHARGER_SKU:
        note = "使用本地绘制的充电器示意图，按预先标注的接口信息选图，未调用视觉模型。" + note
    payload = {"variant": variant, "retries": [], "note": note}
    add_usage(task_id, "image", "image_std", PRICE["image_std"], 0, False)
    pause(0.5)

    # The sample uses a pre-annotated candidate to demonstrate the image retry.
    if sku == CHARGER_SKU and task["task_type"] != "refresh_image":
        reason = "候选图是黑色单口款，仅有 1 个 USB-C。商品主图为 2 个 USB-C 和 1 个 USB-A"
        payload["first_draft"] = {
            "url": "/v1/illustrations/charger-error.jpg",
            "issues": [{"target": "hero", "type": "商品还原度", "text": reason,
                        "suggest": "根据预先标注的接口数量和类型，改选三口充电器示意图。"}],
        }
        payload["retries"].append({"target": "hero", "from": "image_std", "to": "image_hi", "reason": reason})
        run("update cards set payload=? where id=?", (dumps({"message": f"{reason}，正在改选同款商品图。"}), running))
        pause(0.65)
        add_usage(task_id, "image", "image_hi", PRICE["image_hi"], 1, True)
    with _pictures(sku, variant, caption, include_hero=True) as photos:
        if payload["retries"]:
            run("update tasks set first_review_eligible=0 where id=?", (task_id,))
        run("update cards set status='ready', payload=? where id=?", (dumps({**payload, **photos}), running))
    return {}


def _review(task_id: str):
    issues = validate_task(task_id)
    if issues:
        run("update tasks set first_review_eligible=0 where id=?", (task_id,))
    retries = q("select node,tier,retry_index from usages where task_id=? and retry_index>0 order by id", (task_id,))
    checks = ["核对品牌语气、功率条件和包装承诺。"]
    if _current(task_id, "image"):
        checks.append("对照参考图核对机身、接口类型和图文一致性。")
    payload = {
        "passed": not issues,
        "issues": issues,
        "must_check": checks,
        "retries": [
            {"node": retry["node"], "from": "medium" if retry["node"] == "copy" else "image_std",
             "to": retry["tier"], "attempt": retry["retry_index"], "cap": 1}
            for retry in retries
        ],
    }
    _card(task_id, "review", "auto_review", "ready", payload, _current(task_id, "auto_review"))
    event(task_id, "auto_review_blocked" if issues else "auto_review_pass", {"issues": issues})


def node_review(state: GState) -> dict:
    task_id = state["task_id"]
    with transaction():
        add_usage(task_id, "review", "small", PRICE["small"], 0, False)
        _review(task_id)
        for eid in loads(state["task"]["expert_ids"], []):
            custom = one("select * from custom_experts where id=?", (eid,))
            if custom:
                _card(task_id, eid, "sop", "ready", {"name": custom["name"], "sop": custom["sop"]})
    return {}


def _after_copy(state):
    return "review" if state["skip_image"] else "image"


def _first_node(state):
    return _after_copy(state) if state["skip_copy"] else "copy"


def _compile():
    graph = StateGraph(GState)
    graph.add_node("copy", node_copy)
    graph.add_node("image", node_image)
    graph.add_node("review", node_review)
    graph.add_conditional_edges(START, _first_node, ["copy", "image", "review"])
    graph.add_conditional_edges("copy", _after_copy, ["image", "review"])
    graph.add_edge("image", "review")
    graph.add_edge("review", END)
    return graph.compile()


_RUNNER = _compile() if HAS_GRAPH else None


def run_generate(task_id: str):
    task = one("select * from tasks where id=?", (task_id,))
    if not task or task["status"] != "generating":
        return
    token = task["run_lock"]
    run("insert into runs(id, task_id, start, end) values (?,?,?,null)", (token, task_id, time.time()))
    status = "failed"
    try:
        # A retry resumes after the last successful node. An image refresh has a locked source copy.
        state: GState = {
            "task_id": task_id,
            "task": task,
            "facts": _facts(task_id),
            "skip_copy": task["task_type"] == "refresh_image" or bool(_current(task_id, "copy")),
            "skip_image": not _needs_image(task) or bool(_current(task_id, "image")),
        }
        if _RUNNER is not None:
            _RUNNER.invoke(state)
        else:
            if not state["skip_copy"]:
                node_copy(state)
            if not state["skip_image"]:
                node_image(state)
            node_review(state)
        status = "ready_to_edit"
    except Exception:
        traceback.print_exc()
        _card(task_id, "review", "error", "ready",
              {"reason_code": "generation_failed", "message": "本次生成中断，可从失败步骤重试。", "next": "retry"})
    finally:
        with transaction():
            run("update runs set end=? where id=?", (time.time(), token))
            run("delete from cards where task_id=? and status='running'", (task_id,))
            if status == "failed":
                run("update tasks set first_review_eligible=0 where id=?", (task_id,))
            else:
                run("update cards set status='superseded' where task_id=? and type='error'", (task_id,))
            run("update tasks set status=?, run_lock=null where id=? and run_lock=?", (status, task_id, token))


def start_generate(task_id: str, background: bool = True):
    if background:
        threading.Thread(target=run_generate, args=(task_id,), daemon=True).start()
    else:
        run_generate(task_id)


def _rewrite(task, power, draft, target, instruction):
    if task["task_type"] == "refresh_image":
        raise RuntimeError("换图任务沿用已审文案。")
    args = (task["sku"], power, task["site"])
    holiday = task["task_type"] == "holiday"
    standard = draft_copy(*args, holiday=holiday)
    short = draft_copy(*args, short=True, holiday=holiday)
    if target in ("title", "description"):
        before = draft.get(target, "")
        after = rewrite_value(instruction, standard[target], short[target])
        draft[target] = after
        label = "标题" if target == "title" else "长描述"
    elif re.fullmatch(r"bullet:[1-5]", target):
        i = int(target[-1]) - 1
        bullet = next((item for item in draft["bullets"] if item["index"] == i + 1), None)
        if not bullet:
            raise ValueError(f"当前文案缺少第 {i + 1} 条卖点。")
        normal = standard["bullets"][i]
        before = bullet["text"]
        after = rewrite_value(instruction, normal["text"], short["bullets"][i]["text"])
        bullet["text"] = after
        bullet["used_facts"] = normal["used_facts"] if after in (normal["text"], short["bullets"][i]["text"]) else []
        label = f"第 {i + 1} 条"
    else:
        raise RuntimeError("请选择标题、五点中的一条或长描述。")
    draft["diff"] = {"target": target, "before": before, "after": after}
    draft["edited"] = f"已更新{label}，其他部分沿用上一版。"


def _edit_scene(task, power, payload, action, instruction, selected_variant=None):
    variant = int(payload.get("variant", 0))
    overlay = payload["scene"].get("overlay", "")
    if action == "overlay":
        overlay = instruction.strip() or scene_caption(task["sku"], power)
        if len(overlay) > 80 or len(overlay.splitlines()) > 1:
            raise RuntimeError("图片贴字限一行，最多 80 个字符。")
        note = "仅更新场景图贴字。"
    elif action == "inpaint":
        variant = 0 if variant == 2 else 2
        note = "已选用另一视角的桌面参考图，保留原主图和文案。" if task["sku"] == CHARGER_SKU else "已调整参考图取景。"
    else:
        variant = selected_variant if selected_variant is not None else _background(
            instruction, variant, charger=task["sku"] == CHARGER_SKU,
        )
        note = "已更换场景参考图，保留原主图和文案。"
    return variant, overlay, note


def apply_partial(
    task_id: str, action: str, target: str, instruction: str, *, user_id: str | None = None, message: str = "",
    variant: int | None = None, base_card_id: str | None = None,
) -> str | None:
    with transaction():
        task = one("select * from tasks where id=?", (task_id,))
        if not task or task["status"] != "ready_to_edit" or task["run_lock"]:
            raise RuntimeError("请先回到待修改状态。")
        if variant is not None and (action != "change_bg" or task["sku"] != CHARGER_SKU):
            raise ValueError("这项修改不支持指定场景。")
        kind = "copy" if action == "rewrite" else "image"
        current = _current(task_id, kind)
        if not current:
            raise RuntimeError("这套内容中没有可修改的文案或图片。")
        if base_card_id is not None and current["id"] != base_card_id:
            raise StaleEditError("当前内容已更新，请重新打开选项后再修改。")
        payload = loads(current["payload"])
        power = _facts(task_id).get("power", "")
        if action == "rewrite":
            _rewrite(task, power, payload, target, instruction)
            if payload["diff"]["before"] == payload["diff"]["after"]:
                return None
            cid = _card(task_id, current["expert_id"], kind, "ready", payload, current)
        else:
            variant, caption, note = _edit_scene(task, power, payload, action, instruction, variant)
            if variant == int(payload.get("variant", 0)) and caption == payload["scene"].get("overlay", ""):
                return None
            try:
                with _pictures(task["sku"], variant, caption, include_hero=False) as photos:
                    payload.update(photos, variant=variant, note=note)
                    cid = _card(task_id, current["expert_id"], kind, "ready", payload, current)
            except OSError as exc:
                raise RuntimeError("场景图处理失败，请检查参考图后重试。") from exc
        tier, cost = PARTIAL_PRICE[action]
        add_usage(task_id, action, tier, cost, 0, False)
        run("update tasks set partial_edit_count = partial_edit_count + 1 where id=?", (task_id,))
        details = {"action": action, "target": target, "card_id": cid, "previous_card_id": current["id"], "cost": cost}
        if user_id:
            details["user"] = user_id
        if message:
            details["message"] = message
        event(task_id, "partial_edit", details)
        _review(task_id)
        return cid
