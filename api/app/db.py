# -*- coding: utf-8 -*-
"""SQLite 是演示进程里的事实来源。生产方案里对应 PostgreSQL。"""

import json
import os
import sqlite3
import threading
import time
import uuid
from pathlib import Path

from app.content import (
    EXPERTS,
    FACTS,
    KNOWLEDGE,
    PILOT_PRODUCTS,
    US_BULLETS,
    US_TITLE,
)

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
FILES = DATA / "files"

_LOCK = threading.RLock()
_CON: sqlite3.Connection | None = None
_READY = False


def _path() -> Path:
    return Path(os.environ.get("LX_DB", str(DATA / "app.db")))


def connect() -> sqlite3.Connection:
    global _CON, _READY
    with _LOCK:
        if _CON is None:
            _path().parent.mkdir(parents=True, exist_ok=True)
            FILES.mkdir(parents=True, exist_ok=True)
            _CON = sqlite3.connect(_path(), check_same_thread=False)
            _CON.row_factory = sqlite3.Row
        if not _READY:
            _READY = True
            _create(_CON)
        return _CON


def init():
    connect()


def _create(con: sqlite3.Connection):
    with _LOCK:
        con.executescript(
            """
            create table if not exists kv (k text primary key, v text);
            create table if not exists tasks (
              id text primary key,
              title text,
              site text,
              sku text,
              product_name text,
              task_type text,
              status text,
              cohort text,
              expert_ids text,
              source_task_id text,
              partial_edit_count integer default 0,
              partial_at_submit integer,
              first_review_eligible integer default 1,
              first_review_result text,
              reject_reason text,
              run_lock text,
              model_cost real default 0,
              active_minutes real,
              template_label text,
              focus_card_id text,
              model_override text,
              created_at real,
              finalized_at real,
              exported_at real
            );
            create table if not exists messages (
              id text primary key,
              task_id text,
              text text,
              created_at real
            );
            create table if not exists cards (
              id text primary key,
              task_id text,
              expert_id text,
              type text,
              status text,
              payload text,
              version integer,
              parent_card_id text,
              created_at real
            );
            create table if not exists facts (
              task_id text,
              name text,
              label text,
              kind text,
              erp text,
              spec text,
              value text,
              forbid integer,
              acknowledged integer,
              primary key (task_id, name)
            );
            create table if not exists events (
              id integer primary key autoincrement,
              task_id text,
              name text,
              payload text,
              created_at real
            );
            create table if not exists usages (
              id integer primary key autoincrement,
              task_id text,
              node text,
              tier text,
              cost real,
              retry_index integer,
              escalated integer,
              created_at real
            );
            create table if not exists spans (
              id integer primary key autoincrement,
              task_id text,
              start real,
              end real
            );
            create table if not exists runs (
              id text primary key,
              task_id text,
              start real,
              end real
            );
            create table if not exists files (
              id text primary key,
              path text,
              w integer,
              h integer
            );
            create table if not exists custom_experts (
              id text primary key,
              name text,
              platform text,
              duties text,
              sop text,
              created_at real
            );
            create table if not exists knowledge (
              id integer primary key autoincrement,
              kind text,
              title text,
              body text,
              published integer
            );
            create table if not exists providers (
              id text primary key,
              vendor text,
              model_name text,
              tier text,
              endpoint text,
              secret_last4 text,
              tested integer,
              enabled integer,
              local_only integer
            );
            create table if not exists members (
              id text primary key,
              name text,
              role text
            );
            """
        )
        con.commit()
        n = con.execute("select count(*) c from tasks").fetchone()["c"]
        if n == 0:
            _seed(con)
            con.commit()


def _seed(con: sqlite3.Connection):
    now = time.time()
    for kind, rows in (("knowledge", KNOWLEDGE),):
        pass
    for item in KNOWLEDGE:
        con.execute(
            "insert into knowledge(kind, title, body, published) values (?,?,?,1)",
            (item["kind"], item["title"], item["body"]),
        )
    providers = [
        ("local-qwen", "本机模型", "Qwen2.5 0.5B", "local", "llama.cpp", "", 1, 1, 1),
        ("ollama", "Ollama", "接入本机已安装的模型", "local", "http://127.0.0.1:11434", "", 0, 0, 1),
        ("gpt-6-2-sol", "OpenAI", "GPT-6.2 Sol", "gpt-6.2-sol", "https://api.openai.com/v1", "", 0, 0, 0),
        ("gpt-6-2-astra", "OpenAI", "GPT-6.2 Astra", "gpt-6.2-astra", "https://api.openai.com/v1", "", 0, 0, 0),
        ("gpt-6-1-terra", "OpenAI", "GPT-6.1 Terra", "gpt-6.1-terra", "https://api.openai.com/v1", "", 0, 0, 0),
        ("gpt-5-3-codex", "OpenAI", "GPT-5.3-Codex", "gpt-5.3-codex", "https://api.openai.com/v1", "", 0, 0, 0),
        ("ds-v41-flash", "DeepSeek", "DeepSeek V4.1 Flash", "deepseek-v4-flash", "https://api.deepseek.com/v1", "", 0, 0, 0),
        ("ds-v4-pro", "DeepSeek", "DeepSeek V4 Pro", "deepseek-v4-pro", "https://api.deepseek.com/v1", "", 0, 0, 0),
    ]
    for row in providers:
        con.execute(
            "insert into providers(id, vendor, model_name, tier, endpoint, secret_last4, tested, enabled, local_only) values (?,?,?,?,?,?,?,?,?)",
            row,
        )
    for uid, u in __import__("app.content", fromlist=["USERS"]).USERS.items():
        con.execute("insert into members(id, name, role) values (?,?,?)", (uid, u["name"], u["role"]))

    costs = [2.90, 3.00, 3.12, 3.24, 3.34] * 5
    minutes = [18, 19, 20, 21, 22] * 5
    reasons = ["fact_error", "fact_error", "tone", "image_distortion", "site_rule"]
    for i, product in enumerate(PILOT_PRODUCTS):
        tid = f"pilot_{i:02d}"
        site = "amazon_us" if i % 5 != 4 else "amazon_de"
        exported = i < 22
        first = i < 20
        status = "exported" if exported else "finalized"
        reason = None if first else reasons[i - 20]
        if not first:
            result = "reject"
        elif i % 5 == 0:
            result = "revise_pass"
        else:
            result = "pass"
        title = f"{'US' if site == 'amazon_us' else 'DE'} · 岚川 {product}"
        if i == 0:
            title = "US · 岚川 10000mAh 移动电源（已定稿）"
            product = "10000mAh 移动电源"
        sku = "VL-PB10K" if i == 0 else f"VL-{1200 + i}"
        con.execute(
            """insert into tasks(id, title, site, sku, product_name, task_type, status, cohort, expert_ids,
               partial_edit_count, partial_at_submit, first_review_eligible, first_review_result, reject_reason,
               model_cost, active_minutes, template_label, created_at, finalized_at, exported_at)
               values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                tid,
                title,
                site,
                sku,
                product,
                "new_listing" if site == "amazon_us" else "localize",
                status,
                "pilot",
                json.dumps(["fact", "copy", "design", "review"]),
                (i % 3) + 1,
                (i % 3) + 1,
                1,
                result,
                reason,
                costs[i],
                minutes[i],
                "客户层 岚川语气 v3",
                now - (26 - i) * 86400,
                now - (20 - i) * 3600,
                now - (18 - i) * 3600 if exported else None,
            ),
        )
        con.execute(
            "insert into usages(task_id, node, tier, cost, retry_index, escalated, created_at) values (?,?,?,?,?,?,?)",
            (tid, "archive", "medium", costs[i], 0, 0, now),
        )
        payload = {
            "title": US_TITLE if site == "amazon_us" else "岚川 Powerbank，已按德国站术语表改写",
            "bullets": US_BULLETS if site == "amazon_us" else [],
            "note": "试点归档。这套已经定稿，打开后只能查看。",
            "locked": True,
            "exported": exported,
        }
        con.execute(
            "insert into cards(id, task_id, expert_id, type, status, payload, version, created_at) values (?,?,?,?,?,?,?,?)",
            (f"card_{tid}", tid, "review", "finalize", "ready", json.dumps(payload, ensure_ascii=False), 1, now),
        )
        con.execute(
            "insert into events(task_id, name, payload, created_at) values (?,?,?,?)",
            (tid, "generate_submit", "{}", now),
        )
        if exported:
            con.execute(
                "insert into events(task_id, name, payload, created_at) values (?,?,?,?)",
                (tid, "content_export", json.dumps({"channel": "erp" if i % 2 == 0 else "xlsx"}), now),
            )

    # 一条待审核，方便直接切到审核角色看三个决定。
    rid = "task_review_demo"
    con.execute(
        """insert into tasks(id, title, site, sku, product_name, task_type, status, cohort, expert_ids,
           partial_edit_count, first_review_eligible, template_label, model_cost, created_at)
           values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            rid,
            "US · 岚川 67W 氮化镓",
            "amazon_us",
            "VL-GAN67",
            "67W 氮化镓充电器",
            "new_listing",
            "in_review",
            "demo",
            json.dumps(["fact", "copy", "design", "review"]),
            1,
            1,
            "客户层 岚川语气 v3",
            3.1,
            now - 3600,
        ),
    )
    con.execute(
        "insert into messages(id, task_id, text, created_at) values (?,?,?,?)",
        ("m_review", rid, "给 67W 氮化镓充电器做一套美国站 Listing。", now - 3600),
    )
    con.execute(
        "insert into cards(id, task_id, expert_id, type, status, payload, version, created_at) values (?,?,?,?,?,?,?,?)",
        (
            "card_review_copy",
            rid,
            "copy",
            "copy",
            "ready",
            json.dumps(
                {"title": "岚川 67W GaN Charger, 3-Port Fast Charging USB-C", "bullets": US_BULLETS, "tier": "medium", "retries": 0, "template": "客户层 岚川语气 v3"},
                ensure_ascii=False,
            ),
            1,
            now - 3500,
        ),
    )
    con.execute(
        "insert into cards(id, task_id, expert_id, type, status, payload, version, created_at) values (?,?,?,?,?,?,?,?)",
        (
            "card_review_human",
            rid,
            "review",
            "human_review",
            "ready",
            json.dumps({"waiting": True}, ensure_ascii=False),
            1,
            now - 3400,
        ),
    )


def reset():
    global _CON, _READY
    with _LOCK:
        if _CON is not None:
            _CON.close()
            _CON = None
        _READY = False
        db = _path()
        if db.exists():
            db.unlink()
        if FILES.exists() and not os.environ.get("LX_DB"):
            for p in FILES.glob("*"):
                if p.is_file():
                    p.unlink()
    init()


def q(sql: str, args: tuple = ()):
    with _LOCK:
        cur = connect().execute(sql, args)
        return [dict(r) for r in cur.fetchall()]


def one(sql: str, args: tuple = ()):
    rows = q(sql, args)
    return rows[0] if rows else None


def run(sql: str, args: tuple = ()):
    with _LOCK:
        cur = connect().execute(sql, args)
        connect().commit()
        return cur.lastrowid


def changed(sql: str, args: tuple = ()) -> int:
    with _LOCK:
        cur = connect().execute(sql, args)
        connect().commit()
        return cur.rowcount


def nid(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def dumps(obj) -> str:
    return json.dumps(obj, ensure_ascii=False)


def loads(text, default=None):
    if not text:
        return default
    return json.loads(text)


def touch(task_id: str):
    now = time.time()
    last = one("select * from spans where task_id=? order by id desc limit 1", (task_id,))
    if last and now - last["end"] <= 120:
        run("update spans set end=? where id=?", (now, last["id"]))
    else:
        run("insert into spans(task_id, start, end) values (?,?,?)", (task_id, now, now))


def active_seconds(task_id: str) -> int:
    spans = q("select start, end from spans where task_id=?", (task_id,))
    runs = q("select start, end from runs where task_id=? and end is not null", (task_id,))
    total = 0.0
    for s in spans:
        dur = max(0.0, s["end"] - s["start"])
        for r in runs:
            dur -= max(0.0, min(s["end"], r["end"]) - max(s["start"], r["start"]))
        total += max(0.0, dur)
    return int(total)


def event(task_id: str, name: str, payload: dict | None = None):
    run(
        "insert into events(task_id, name, payload, created_at) values (?,?,?,?)",
        (task_id, name, dumps(payload or {}), time.time()),
    )


def add_usage(task_id: str, node: str, tier: str, cost: float, retry_index: int, escalated: bool):
    run(
        "insert into usages(task_id, node, tier, cost, retry_index, escalated, created_at) values (?,?,?,?,?,?,?)",
        (task_id, node, tier, cost, retry_index, 1 if escalated else 0, time.time()),
    )
    total = one("select coalesce(sum(cost),0) c from usages where task_id=?", (task_id,))["c"]
    run("update tasks set model_cost=? where id=?", (total, task_id))


def extra_banned() -> list[str]:
    rows = q("select body from knowledge where kind='banned' and published=1")
    words = []
    for row in rows:
        for part in row["body"].replace("，", ",").split(","):
            w = part.strip()
            if len(w) >= 2 and w.lower() not in {x.lower() for x in __import__("app.content", fromlist=["BANNED_BASE"]).BANNED_BASE}:
                # 种子禁用词已经在规则里。这里只加后来写进去的词。
                if w.lower() not in {"best", "#1", "guaranteed", "cheapest", "fda approved"}:
                    words.append(w)
    # 用户新增的整段如果就是种子原文，不再重复。额外条目用 title 以「补充」开头。
    extras = q("select body from knowledge where kind='banned' and published=1 and title like '补充%'")
    out = []
    for row in extras:
        for part in row["body"].replace("，", ",").split(","):
            w = part.strip()
            if len(w) >= 2:
                out.append(w)
    return out


def quota_used() -> int:
    row = one("select count(*) c from events where name='generate_submit'")
    return int(row["c"] if row else 0)


def experts_public():
    custom = q("select * from custom_experts order by created_at desc")
    base = []
    for e in EXPERTS:
        base.append({**e, "custom": False})
    for c in custom:
        base.append(
            {
                "id": c["id"],
                "name": c["name"],
                "platform": c["platform"] or "amazon",
                "uses": one("select count(*) c from cards where expert_id=?", (c["id"],))["c"],
                "can_start": True,
                "duties": loads(c["duties"], []),
                "sop": c["sop"],
                "custom": True,
            }
        )
    return base
