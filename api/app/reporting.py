"""分开汇总归档示例和演示工作区，从首稿、调用与审核记录追踪返工。"""

from collections import Counter, defaultdict
import re

from app.content import REASONS, STATUS_LABEL
from app.db import loads, q, quota_used, transaction


def _history(task_id: str | None = None) -> dict:
    # 任务详情和报告使用同一批证据。报告按表批量读取，避免逐任务查询。
    args = (task_id,) if task_id else ()
    scope = "task_id=?" if task_id else "task_id in (select id from tasks where cohort='session')"
    histories = defaultdict(lambda: {"calls": [], "events": [], "copies": []})
    for call in q(
        f"select task_id, node, tier, cost, retry_index, escalated from usages where {scope} order by id",
        args,
    ):
        call["escalated"] = bool(call["escalated"])
        histories[call.pop("task_id")]["calls"].append(call)
    for event in q(
        f"""select task_id, name, payload from events where {scope}
            and name in ('generate_submit', 'review_action', 'auto_review_blocked') order by id""",
        args,
    ):
        histories[event["task_id"]]["events"].append((event["name"], loads(event["payload"], {})))
    for row in q(
        f"""select task_id, payload from cards where {scope} and type='copy'
            and status in ('ready', 'superseded') order by created_at, id""",
        args,
    ):
        histories[row["task_id"]]["copies"].append(loads(row["payload"], {}))
    return histories


def _minor_edit(before: str, after: str) -> bool:
    # 允许排版和句末标点变更，保留数值中的小数点及功率条件。
    def normalized(text):
        return re.sub(r"\s+", " ", text.strip()).rstrip(".!?。！？")

    return bool(before and after and normalized(before) == normalized(after))


def first_pass(task: dict, history: dict | None = None) -> bool | None:
    """未出首轮结果时返回 None，重试后通过不会覆盖首稿结论。"""
    decision = task.get("first_review_result")
    if not task.get("first_review_eligible", True) or decision == "reject" or task["status"] == "failed":
        return False
    if task.get("cohort") == "pilot":
        return decision in ("pass", "revise_pass") if decision else None
    if history is None:
        history = _history(task["id"])[task["id"]]
    if any(call["retry_index"] > 0 for call in history["calls"]):
        return False
    if any(name == "auto_review_blocked" for name, _ in history["events"]):
        return False
    copies = history["copies"]
    if copies and (copies[0].get("first_draft") or {}).get("issues"):
        return False
    # 换图、重画、事实改写均是返工。只有可核对的格式调整计为小改。
    edits = task.get("partial_at_submit")
    if edits is None:
        edits = task.get("partial_edit_count") or 0
    if edits:
        changes = [copy.get("diff") or {} for copy in copies[1 : edits + 1]]
        if len(changes) != edits or any(not _minor_edit(d.get("before"), d.get("after")) for d in changes):
            return False
    if decision == "revise_pass":
        review = next((data for name, data in history["events"] if name == "review_action"), {})
        before, _, after = review.get("diff", "").partition(" → ")
        return _minor_edit(before.split("：", 1)[-1], after)
    return decision == "pass" if decision else None


def _comparison(copies: list[dict]) -> tuple[str, str]:
    if not copies:
        return "", ""
    original = copies[0].get("first_draft") or copies[0]
    current = copies[-1]

    def blocks(draft):
        parts = {"title": draft.get("title", "")}
        for bullet in draft.get("bullets", []):
            parts[f"bullet:{bullet['index']}"] = bullet["text"]
        parts["description"] = draft.get("description", "")
        return parts

    first, latest = blocks(original), blocks(current)
    keys = [key for key in first if first[key] != latest.get(key)]
    if not keys:
        keys = ["title"]
    return "\n".join(first[key] for key in keys), "\n".join(latest.get(key, "") for key in keys)


def _session() -> dict:
    with transaction():
        histories = _history()
        rows = q("select * from tasks where cohort='session' order by created_at desc")
    tasks = []
    qualified = 0
    reasons = dict(REASONS)
    for row in rows:
        history = histories[row["id"]]
        calls = history["calls"]
        events = history["events"]
        if not calls and not any(name == "generate_submit" for name, _ in events):
            continue
        initial, latest = _comparison(history["copies"])
        rejections = []
        for name, data in events:
            if name == "review_action" and data.get("action") == "reject":
                reason = reasons.get(data.get("reason"), "其他")
                note = data.get("note")
                rejections.append(f"{reason} · {note}" if note else reason)
        if row["status"] in ("finalized", "exported"):
            qualified += 1
        tasks.append({
            "id": row["id"],
            "title": row["title"],
            "sku": row["sku"],
            "status_label": STATUS_LABEL.get(row["status"], row["status"]),
            "first_pass": first_pass(row, history),
            "initial": initial,
            "latest": latest,
            "rejections": rejections,
            "cost": round(sum(call["cost"] for call in calls), 2),
            "calls": calls,
        })
    passed = sum(task["first_pass"] is True for task in tasks)
    pending = sum(task["first_pass"] is None for task in tasks)
    total = round(sum(task["cost"] for task in tasks), 2)
    return {
        "generated": len(tasks),
        "qualified": qualified,
        "first_pass_count": passed,
        "pending": pending,
        "first_pass_rate": round(passed / len(tasks), 4) if tasks and not pending else None,
        "total_cost": total,
        "cost_per_qualified": round(total / qualified, 2) if qualified else None,
        "retry_count": sum(call["retry_index"] > 0 for task in tasks for call in task["calls"]),
        "tasks": tasks,
    }


def build_report(quota_total: int = 200) -> dict:
    # 保留旧客户端的归档字段，这些样例不参与当前工作区的统计。
    rows = q("select * from tasks where cohort='pilot'")
    n = len(rows) or 1
    minutes = sum(row["active_minutes"] or 0 for row in rows) / n
    cost = sum(row["model_cost"] or 0 for row in rows) / n
    baseline = 4.80
    rejected = Counter(row["reject_reason"] for row in rows if row["reject_reason"])
    labels = dict(REASONS)
    advice = ""
    if rejected:
        top, count = rejected.most_common(1)[0]
        advice = f"最常见的驳回原因是{labels.get(top, '其他')}，涉及 {count} 套。"
    return {
        "sets": len(rows),
        "avg_minutes": round(minutes, 1),
        "baseline_minutes": 90,
        "first_pass_rate": round(sum(first_pass(row) is True for row in rows) / n, 4),
        "avg_model_cost": round(cost, 2),
        "baseline_model_cost": baseline,
        "model_cost_down": round((baseline - cost) / baseline, 4),
        "adoption": round(sum(row["status"] == "exported" for row in rows) / n, 4),
        "comprehensive_down": 0.30,
        "delivery_down": 0.20,
        "reasons": [{"id": key, "label": label, "count": rejected[key]} for key, label in REASONS],
        "advice": advice,
        "quota": {"total": quota_total, "used": quota_used()},
        "members": q("select * from members"),
        "note": f"以下 {len(rows)} 套预置样例仅用于演示归档分析。工作区任务和项目指标单独统计。",
        "session": _session(),
    }
