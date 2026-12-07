# -*- coding: utf-8 -*-
"""站点规则与事实约束。能用规则判定的，不交给模型。"""

import re

from app.content import BANNED_BASE, CERT_WORDS


def _lead_ok(text: str) -> bool:
    head = text.split(":", 1)[0]
    return bool(re.match(r"^[A-Z0-9][A-Z0-9 '&./-]{1,}$", head.strip()))


def check_copy(site: str, title: str, bullets: list, forbid_cert: bool, extra_banned: list | None = None) -> list:
    issues = []
    banned = [w.lower() for w in BANNED_BASE + (extra_banned or []) if len(w.strip()) >= 2]
    blob = " ".join([title] + [b["text"] for b in bullets]).lower()

    for word in banned:
        if word in blob:
            issues.append({"type": "禁用词", "text": word, "suggest": "删掉这个词，改成可核对的事实"})

    if forbid_cert:
        for word in CERT_WORDS:
            if word in blob:
                issues.append({"type": "幻觉宣称", "text": word, "suggest": "认证字段为空，禁止提及"})

    if site == "amazon_us":
        if len(bullets) != 5:
            issues.append({"type": "站点规范", "text": f"{len(bullets)} 条", "suggest": "美国站五点必须是 5 条"})
        for b in bullets:
            if len(b["text"]) > 200:
                issues.append({"type": "站点规范", "text": f"第 {b['index']} 条超长", "suggest": "每条不超过 200 字符"})
            if not _lead_ok(b["text"]):
                issues.append({"type": "站点规范", "text": f"第 {b['index']} 条开头", "suggest": "以大写卖点短语开头"})
            if "20W" in b["text"] or "20 W" in b["text"]:
                issues.append({"type": "事实错误", "text": "20W", "suggest": "已确认最大输出是 30W"})
    else:
        if len(title) > 200:
            issues.append({"type": "站点规范", "text": "标题超长", "suggest": "德国站标题不超过 200 字符"})
        if "schnellladen" not in title.lower() and "powerbank" not in title.lower():
            issues.append({"type": "本地化", "text": title[:40], "suggest": "使用当地搜索词 Powerbank / Schnellladen"})
        if len(bullets) != 5:
            issues.append({"type": "站点规范", "text": f"{len(bullets)} 条", "suggest": "保持 5 条"})

    return issues


def strip_banned(bullets: list, extra_banned: list | None = None) -> list:
    banned = BANNED_BASE + (extra_banned or []) + ["fcc", "certified", "guaranteed", "best"]
    cleaned = []
    for b in bullets:
        text = b["text"]
        for word in banned:
            text = re.sub(re.escape(word), "", text, flags=re.I)
        text = re.sub(r"\s{2,}", " ", text).strip(" ,")
        facts = [f for f in b.get("used_facts", []) if f != "certification"]
        cleaned.append({**b, "text": text, "used_facts": facts})
    return cleaned
