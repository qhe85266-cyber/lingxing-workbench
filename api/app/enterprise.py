"""项目二：本地样例中的版本化制度、受限查询和独立会话。"""
import re
import sqlite3
import time
from contextlib import contextmanager
from datetime import date, timedelta

from fastapi import HTTPException

from app.db import _path, dumps, loads, nid, one, q, transaction

CLOCK = "2026-06-19 08:30"
DOCS = (
    ("ops-daily", "运营日报指标说明", "v1.2", "3.2", "A 店退款日报以店铺当地日、退款成功时间归属；成功退款订单数按订单去重，同一订单分次成功退款仅计一单。待处理不计。昨日对前日按同口径比较，数据未齐时不计算差值。", "operator,owner,implementer"),
    ("refund-ledger", "退款流水说明", "v1.1", "2.1", "成功退款流水每笔成功记录计一条，分次退款产生多条流水；按退款成功时间归属店铺当地日。待处理流水不计。成功流水条数与成功退款订单数不是同一指标。", "operator,owner,implementer"),
)
ROWS = (
    ("R171", "A店", "B201", "2026-06-17 10:00", "success"),
    ("R172", "A店", "B202", "2026-06-17 18:00", "success"),
    ("R181", "A店", "A101", "2026-06-18 09:15", "success"),
    ("R182", "A店", "A101", "2026-06-18 11:40", "success"),
    ("R183", "A店", "A102", "2026-06-18 15:00", "success"),
    ("R184", "A店", "A103", "2026-06-18 20:30", "success"),
    ("R185", "A店", "A104", None, "pending"),
)
# Only fixed server-owned statements execute; user text never becomes SQL.
AGGREGATE_SQL = """SELECT count(DISTINCT order_id) AS orders, count(*) AS flows
FROM enterprise_refunds WHERE store=? AND status='success'
AND success_at>=? AND success_at<? AND success_at<=?"""
DETAIL_SQL = """SELECT refund_id, order_id, success_at FROM enterprise_refunds
WHERE store=? AND status='success' AND success_at>=? AND success_at<? AND success_at<=?
ORDER BY success_at, refund_id"""


def init():
    with transaction() as con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS enterprise_docs (
          id TEXT, version TEXT, title TEXT, section TEXT, body TEXT, roles TEXT,
          PRIMARY KEY(id, version, section));
        CREATE TABLE IF NOT EXISTS enterprise_refunds (
          refund_id TEXT PRIMARY KEY, store TEXT, order_id TEXT, success_at TEXT, status TEXT);
        CREATE TABLE IF NOT EXISTS enterprise_conversations (
          id TEXT PRIMARY KEY, owner TEXT, store TEXT, title TEXT, linked_task TEXT, created_at REAL);
        CREATE TABLE IF NOT EXISTS enterprise_messages (
          id TEXT PRIMARY KEY, conversation_id TEXT, speaker TEXT, text TEXT, payload TEXT, created_at REAL);
        """)
        con.executemany(
            "DELETE FROM enterprise_docs WHERE id=? AND version=? AND title=? AND section=?",
            ((doc_id, title, version, section) for doc_id, title, version, section, _, _ in DOCS),
        )
        con.executemany(
            "INSERT OR IGNORE INTO enterprise_docs (id,title,version,section,body,roles) VALUES (?,?,?,?,?,?)",
            DOCS,
        )
        con.executemany("INSERT OR IGNORE INTO enterprise_refunds VALUES (?,?,?,?,?)", ROWS)


def access(user, store="A店"):
    if store != "A店" or user["role"] not in ("operator", "owner", "implementer"):
        raise HTTPException(403, "无权访问该店铺的经营数据")
    return user["role"] != "owner"


def conversation(cid, user):
    row = one("SELECT * FROM enterprise_conversations WHERE id=? AND owner=?", (cid, user["id"]))
    if not row:
        raise HTTPException(404, "找不到可访问的经营会话")
    access(user, row["store"])
    return row


def history(cid, user):
    row = conversation(cid, user)
    messages = q("SELECT id,speaker,text,payload,created_at FROM enterprise_messages WHERE conversation_id=? ORDER BY created_at,id", (cid,))
    for msg in messages:
        payload = loads(msg.pop("payload"), {})
        # A change of role can never expose stored order identifiers or citations.
        if not access(user, row["store"]):
            payload.pop("details", None)
        for doc in payload.get("citations", []):
            for doc_id, title, version, section, _, _ in DOCS:
                if (doc["id"], doc["version"], doc["title"], doc["section"]) == (doc_id, title, version, section):
                    doc.update(title=title, version=version)
                    break
        msg["payload"] = payload
    return {"conversation": row, "messages": messages, "clock": CLOCK}


def list_conversations(user):
    if user["role"] not in ("operator", "owner", "implementer"):
        return []
    return q("SELECT id,title,store,linked_task,created_at FROM enterprise_conversations WHERE owner=? AND store='A店' ORDER BY created_at DESC", (user["id"],))


def citation(doc_id, version, section, user):
    row = one("SELECT id,version,title,section,body,roles FROM enterprise_docs WHERE id=? AND version=? AND section=?", (doc_id, version, section))
    if not row or user["role"] not in row["roles"].split(","):
        raise HTTPException(404, "未找到可访问的引用版本")
    access(user)
    row.pop("roles")
    return row


def retrieve(text, user):
    # Actual SQL retrieval against versioned sections, restricted before scoring or output.
    words = [w for w in ("退款", "成功", "流水", "订单", "日报", "统计", "制度", "规则", "口径") if w in text]
    if not words:
        return []
    rows = q("SELECT id,version,title,section,body,roles FROM enterprise_docs WHERE instr(','||roles||',', ?) > 0", ("," + user["role"] + ",",))
    matches = [r for r in rows if any(w in r["body"] or w in r["title"] for w in words)]
    matches.sort(key=lambda r: sum(w in r["body"] for w in words), reverse=True)
    return [{k: row[k] for k in ("id", "version", "title", "section", "body")} for row in matches]


def classify(text):
    """Shared by the home composer and product conversations."""
    if re.search(r"退款怎么写|退款.*(?:话术|文案)|(?:退款.*(?:商品图|Listing|SKU)|(?:商品图|Listing|SKU).*退款)", text):
        return "clarify"
    if re.search(r"退款|退了多少|成功流水|经营问答|日报|SOP|制度|查数|采购|售后规则", text, re.I):
        return "enterprise"
    return "product"


def _metric(text, previous):
    if re.search(r"成功流水|流水(?:条数|呢|多少)|只看.*流水", text):
        return "flows"
    if re.search(r"按订单|退款.*单|多少单|订单数", text):
        return "orders"
    return previous or "orders"


def _day(text, previous):
    match = re.search(r"2026[-年/](\d{1,2})[-月/](\d{1,2})", text)
    if match:
        try:
            return date(2026, int(match[1]), int(match[2]))
        except ValueError:
            raise HTTPException(400, "日期无效")
    match = re.search(r"(?<!\d)(6)[/月](\d{1,2})(?!\d)", text)
    if match:
        try:
            return date(2026, int(match[1]), int(match[2]))
        except ValueError:
            raise HTTPException(400, "日期无效")
    if "昨天" in text or "昨日" in text:
        return date(2026, 6, 18)
    if "前天" in text or "前日" in text:
        return date(2026, 6, 17)
    return previous


@contextmanager
def readonly():
    con = sqlite3.connect(_path().resolve().as_uri() + "?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        con.execute("PRAGMA query_only=ON")
        con.execute("BEGIN")
        yield con
    finally:
        con.rollback()
        con.close()


def _result(con, day, metric, detail):
    if day > date(2026, 6, 18):
        return {"day": day.isoformat(), "state": "数据未齐", "value": None, "orders": None, "flows": None}
    start, end = day.isoformat(), (day + timedelta(days=1)).isoformat()
    params = ("A店", start, end, CLOCK)
    row = dict(con.execute(AGGREGATE_SQL, params).fetchone())
    return {"day": start, "state": "已更新", "orders": row["orders"], "flows": row["flows"],
            "value": row[metric], "details": [dict(r) for r in con.execute(DETAIL_SQL, params)] if detail else None}


def ask(cid, user, text):
    if not text.strip() or len(text) > 1000:
        raise HTTPException(400, "请输入 1–1000 字问题")
    with transaction() as con:
        row = conversation(cid, user)
        if any(m.group(1).upper() != "A" for m in re.finditer(r"(?<![A-Za-z])([A-Z])\s*店", text, re.I)):
            raise HTTPException(403, "无权访问该店铺的经营数据")
        detail = access(user, row["store"])
        past = q("SELECT payload FROM enterprise_messages WHERE conversation_id=? AND speaker='assistant' ORDER BY created_at DESC,id DESC LIMIT 1", (cid,))
        previous = loads(past[0]["payload"], {}) if past else {}
        if classify(text) == "clarify":
            payload = {"answer": "你想写售后话术，还是查询退款制度？请选择后再继续。", "clarify": ["查退款制度", "写售后话术"]}
        elif re.fullmatch(r"(?:退了多少|退款多少)[？?。 ]*", text.strip()) and not previous:
            payload = {"answer": "你想查退款金额、退款订单数，还是成功退款流水数？请补充日期。"}
        elif re.search(r"退款金额|退款多少钱", text):
            payload = {"answer": "当前样例未提供退款金额，可以查退款订单数或成功流水数。"}
        elif re.search(r"订阅|定时|每天.*发送", text):
            payload = {"answer": "本批次仅支持查询；订阅须经确认，后续批次再实现。"}
        else:
            metric = _metric(text, previous.get("metric"))
            day = _day(text, date.fromisoformat(previous["day"]) if previous.get("day") else None)
            docs = retrieve(text + ("退款" if previous.get("day") or previous.get("citations") else ""), user)
            if len({(d["id"], d["section"]) for d in docs}) != len(docs):
                payload = {"answer": "同一制度段落存在多个版本，生效版本不明，请转人工核对。", "citations": docs}
            elif not docs:
                payload = {"answer": "没有找到足够的授权制度证据，请补充问题或转人工核实。"}
            elif (re.search(r"同一(?:笔)?订单.*(?:退|算)", text) or
                  (re.search(r"怎么算|制度|规则|口径|依据|SOP", text)
                   and not re.search(r"多少|几单|几条|只看|昨天|前天|6[/月]|2026[-年/]", text))):
                answer = "；".join(f"{d['title']} {d['section']}（{d['version']}）：{d['body']}" for d in docs)
                if "德国站" in text:
                    answer += "；现有证据未说明德国站专项差异，不能据此断言德国站特殊规则。"
                payload = {"answer": answer, "citations": docs}
            elif not day and re.search(r"退款|流水|订单", text):
                payload = {"answer": "请明确要查询的店铺和日期（例如：A 店昨天退款多少单）。", "citations": docs}
            elif not day:
                payload = {"answer": "请明确要查询的日期和指标。", "citations": docs}
            elif "B店" in text or "B 店" in text:
                raise HTTPException(403, "无权访问该店铺的经营数据")
            else:
                with readonly() as read_con:
                    current = _result(read_con, day, metric, detail)
                    prior = _result(read_con, day - timedelta(days=1), metric, False)
                unit = "条成功流水" if metric == "flows" else "单成功退款订单"
                answer = (f"A 店 {day} 数据未齐（截至 {CLOCK}），不计算差值。" if current["value"] is None else
                          f"A 店 {day}：{current['value']} {unit}；前日 {prior['value']} {unit}，" +
                          (f"差值 {current['value'] - prior['value']:+d}。" if prior["value"] is not None else "前日数据未齐，不计算差值。"))
                payload = {"answer": answer, "metric": metric, "day": day.isoformat(),
                           "chart": [prior, {k: v for k, v in current.items() if k != "details"}],
                           "details": current.get("details"), "citations": docs,
                           "query": {"sql": AGGREGATE_SQL, "params": ["A店", day.isoformat(), (day + timedelta(days=1)).isoformat(), CLOCK],
                                     "previous_params": ["A店", (day - timedelta(days=1)).isoformat(), day.isoformat(), CLOCK],
                                     "detail_sql": DETAIL_SQL if detail else None},
                           "watermark": CLOCK, "definition": "按 A 店当地日的退款成功时间归属；订单数去重，流水逐条计数，待处理不计。"}
        stamp = time.time()
        con.execute("INSERT INTO enterprise_messages VALUES (?,?,?,?,?,?)", (nid("em"), cid, "user", text.strip(), "{}", stamp))
        con.execute("INSERT INTO enterprise_messages VALUES (?,?,?,?,?,?)", (nid("em"), cid, "assistant", payload["answer"], dumps(payload), stamp + .001))
    return history(cid, user)


def create(user, text, store="A店", linked_task=None):
    access(user, store)
    if linked_task:
        if not one("SELECT 1 FROM tasks WHERE id=?", (linked_task,)):
            raise HTTPException(404, "来源任务不存在")
    cid = nid("ec")
    with transaction() as con:
        con.execute("INSERT INTO enterprise_conversations VALUES (?,?,?,?,?,?)", (cid, user["id"], store, text.strip()[:40] or "经营问答", linked_task, time.time()))
        if text.strip():
            return ask(cid, user, text)
    return history(cid, user)
