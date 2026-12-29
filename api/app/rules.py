"""Listing checks for the offline samples; findings include an editable target."""

import re

from app.content import BANNED_BASE, CERT_WORDS, CHARGER_SKU


WATTAGE = re.compile(r"(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:w(?:atts?)?(?![a-z])|瓦)", re.I)
SINGLE = re.compile(
    r"\balone\b|\bon (?:its|their) own\b|single[- ]port|\busing only (?:USB[- ]?)?C1\b|"
    r"allein|einzeln|单独|单口", re.I,
)
C1 = re.compile(r"(?:USB[- ]?)?C[- ]?1(?![a-z0-9])", re.I)
CEILING = re.compile(r"up to|bis zu|max(?:imum|imal)?\b|最高|至多", re.I)
SHARED = re.compile(
    r"simultaneous|at (?:the )?same time|at once|each port|per port|all (?:three |3 )?ports|"
    r"each (?:deliver|output|provide)|w(?:atts?)? each\b|gleichzeitig|je Anschluss|pro Anschluss|同时|各口|每口",
    re.I,
)
PACKING = re.compile(
    r"(?:includ\w*|comes with|supplied|bundled|in the box|no|without|free).{0,30}\bcables?\b|"
    r"\bcables?\b.{0,20}(?:included|supplied|bundled|in the box)|"
    r"Lieferumfang|(?:Lade)?kabel.{0,15}(?:enthalten|beigelegt)|随附|赠线|附送|含充电线",
    re.I,
)
PORTS = re.compile(
    r"(?<![a-z0-9])(?P<count>[0-9]+|one|two|three|four|ein|zwei|drei|vier|[一二三四])"
    r"\s*(?:[×x个]\s*)?(?:usb[- ]?|type[- ]?)(?P<kind>[ac])(?![a-z0-9])",
    re.I,
)
NUMBERS = {
    "one": 1, "ein": 1, "一": 1, "two": 2, "zwei": 2, "二": 2,
    "three": 3, "drei": 3, "三": 3, "four": 4, "vier": 4, "四": 4,
}
NEGATIVE = re.compile(
    r"\b(?:no|not|none|without|unknown|kein\w*|nicht)\b|无|未|不含|不附|不支持|不包括|没有|缺|待确认|仅主机",
    re.I,
)
CABLE = re.compile(r"cable|kabel|线", re.I)
OTHER_COLOR = re.compile(
    r"(?:white|silver|blue|red|pink)\s+(?:(?:wall|usb[- ]?c|3-port)\s+)?(?:charger|housing|finish|case)|"
    r"(?:wei[ßs]|silbern|blau|rot)\w* (?:ladegerät|gehäuse)|(?:白|银|蓝|红|粉)色(?:机身|充电器)",
    re.I,
)


def _lead_ok(text: str) -> bool:
    head = text.split(":", 1)[0]
    return bool(re.fullmatch(r"[A-Z0-9][A-Z0-9 '&./-]{1,}", head.strip()))


def _matches(text, word):
    return re.search(r"(?<![a-z0-9])" + re.escape(word) + r"(?![a-z0-9])", text, re.I)


def _unsupported_cert(text, evidence):
    claims = [word for word in (*CERT_WORDS, "CE", "zertifiziert", "认证") if _matches(text, word)]
    if not claims:
        return None
    if not evidence or NEGATIVE.search(evidence):
        return claims[0]
    for word in ("FCC", "UL", "CE"):
        if _matches(text, word) and not _matches(evidence, word):
            return word
    return None


def _fact_problems(text, sku, facts):
    charger = sku == CHARGER_SKU
    power = facts.get("power")
    if power:
        for sentence in re.split(r"(?<=[.!?])\s+", text):
            watts = WATTAGE.findall(sentence)
            if not watts:
                continue
            wrong = next((w for w in watts if w + "W" != power), None)
            if wrong:
                yield "事实错误", wrong + "W", f"请使用已确认的功率 {power}。"
            if charger and not SHARED.search(sentence) and not (
                C1.search(sentence) and SINGLE.search(sentence) and CEILING.search(sentence)
            ):
                yield "功率条件", sentence, f"仅 USB-C1 单独使用时最高 {power}，请补齐接口、条件和上限。"

    if not charger:
        return
    color = OTHER_COLOR.search(text)
    if color:
        yield "机身颜色", color[0], "请核对参考图，机身应为哑光黑色。"
    for match in PORTS.finditer(text):
        value = match["count"].lower()
        count = int(value) if value.isdigit() else NUMBERS[value]
        if count != {"c": 2, "a": 1}[match["kind"].lower()]:
            yield "接口冲突", match[0], "参考图为 2 个 USB-C 和 1 个 USB-A。"
            break
    shared = facts.get("shared_power") or ""
    simultaneous = SHARED.search(text)
    if simultaneous and (WATTAGE.search(text) or not shared or NEGATIVE.search(shared)):
        yield "多口功率", simultaneous[0], f"仅 USB-C1 单独使用时最高 {power}，不支持将此上限用于多口承诺。"
    package = facts.get("package_list") or ""
    packing = PACKING.search(text)
    if packing and (not CABLE.search(package) or bool(NEGATIVE.search(package)) != bool(NEGATIVE.search(text))):
        yield "缺少依据", packing[0], "包装清单无法支持此说法，请移除随附配件的承诺。"


def check_copy(
    site: str, title: str, bullets: list, forbid_cert: bool, extra_banned: list | None = None,
    *, sku: str = "", facts: dict | None = None, description: str = "", overlay: str = "",
) -> list:
    issues = []

    def flag(target, kind, text, suggestion):
        issues.append({"target": target, "type": kind, "text": text, "suggest": suggestion})

    if not title.strip() or len(title) > 200:
        flag("title", "站点规范", title, "请填写 200 字符以内的标题。")
    if site == "amazon_de" and not re.search("schnellladen|powerbank|ladegerät", title, re.I):
        flag("title", "本地化", title, "请使用与品类匹配的德文术语。")
    if len(bullets) != 5:
        flag("bullets", "站点规范", f"{len(bullets)} 条", "需要完整的五条卖点。")
    fields = {"title": title, "description": description, "scene": overlay}
    for bullet in bullets:
        target = f"bullet:{bullet['index']}"
        text = bullet["text"]
        fields[target] = text
        if not text.strip() or len(text) > 200:
            flag(target, "站点规范", text, "请填写 200 字符以内的卖点。")
        elif site == "amazon_us" and not _lead_ok(text):
            flag(target, "站点规范", text, "请在开头使用大写卖点短语和英文冒号。")

    banned = [w for w in BANNED_BASE + (extra_banned or []) if len(w.strip()) >= 2]
    for target, text in fields.items():
        for word in banned:
            if _matches(text, word):
                flag(target, "禁用词", word, "删掉这个词，改成可核对的事实。")
        if forbid_cert or facts:
            certification = _unsupported_cert(text, "" if forbid_cert else facts.get("certification"))
            if certification:
                flag(target, "缺少依据", certification, "此认证缺少依据，请移除认证承诺。")
        if facts:
            for problem in _fact_problems(text, sku, facts):
                flag(target, *problem)
    if facts and facts.get("power") and not any(WATTAGE.search(b["text"]) for b in bullets):
        flag("bullet:1", "遗漏卖点", "功率", "请在卖点中保留已确认的功率及适用条件。")
    return issues
