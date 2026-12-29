"""Offline sample templates. Only a value confirmed for this SKU may appear as output power."""

import re

from app.content import CHARGER_SKU


def _charger(power: str, german: bool, short: bool):
    if german:
        title = f"Ladegerät mit 3 Anschlüssen, bis zu {power} bei alleiniger Nutzung von USB-C1, Schwarz"
        description = (
            "Die beiden USB-C-Anschlüsse liegen über dem USB-A-Anschluss. "
            f"Für eine Leistung von bis zu {power} verwenden Sie USB-C1 allein. "
            "Das mattschwarze Ladegerät eignet sich für den Schreibtisch und für Geschäftsreisen."
        )
        items = [
            (f"LEISTUNG: USB-C1 liefert bei alleiniger Nutzung bis zu {power}.",
             f"USB-C1: Allein genutzt bis zu {power}.", ["power", "power_condition"]),
            ("ANSCHLÜSSE: Zwei USB-C-Anschlüsse und ein USB-A-Anschluss stehen zur Auswahl.",
             "ANSCHLÜSSE: 2 × USB-C und 1 × USB-A.", ["ports"]),
            ("USB-A: Ihre vorhandenen USB-A-Kabel können Sie am unteren Anschluss weiterverwenden.",
             "USB-A: Für vorhandene USB-A-Kabel.", ["ports"]),
            ("GEHÄUSE: Das Ladegerät hat eine mattschwarze Oberfläche.",
             "GEHÄUSE: Mattschwarz.", ["color"]),
            ("IM BÜRO UND UNTERWEGS: Für den Schreibtisch und für Geschäftsreisen.",
             "EINSATZ: Büro und Reise.", ["scene"]),
        ]
        if short:
            title = "Ladegerät, 2 × USB-C und 1 × USB-A, Schwarz"
            description = f"Schwarzes Ladegerät mit drei Anschlüssen. USB-C1 allein liefert bis zu {power}."
    else:
        title = f"3-Port Charger, Up to {power} on USB-C1 Alone, 2 USB-C Ports and 1 USB-A Port, Black"
        description = (
            "Two USB-C ports sit above the USB-A port on the front of this matte black wall charger. "
            f"For up to {power} of output, use USB-C1 alone. "
            "Keep it at your desk or pack it for a business trip."
        )
        items = [
            (f"POWER OUTPUT: USB-C1 delivers up to {power} when used alone.",
             f"OUTPUT: Up to {power} on USB-C1 alone.", ["power", "power_condition"]),
            ("PORT LAYOUT: Choose from two USB-C ports and one USB-A port.",
             "PORTS: 2 USB-C and 1 USB-A.", ["ports"]),
            ("USB-A SUPPORT: The bottom port lets you keep using your existing USB-A cables.",
             "USB-A: For existing USB-A cables.", ["ports"]),
            ("MATTE FINISH: The charger has a matte black housing.",
             "FINISH: Matte black.", ["color"]),
            ("DESK AND TRAVEL: Keep the charger at your desk or pack it for business trips.",
             "USE: At your desk or on the go.", ["scene"]),
        ]
        if short:
            title = "Black 3-Port Charger with 2 USB-C Ports and 1 USB-A Port"
            description = f"Black 3-port charger. Get up to {power} on USB-C1 alone."
    return title, description, items


def _power_bank(power: str, german: bool, short: bool):
    if german:
        title = f"Voltline Powerbank 10000 mAh, bis zu {power}, USB-C und USB-A"
        description = f"Diese Powerbank mit 10000 mAh wiegt 180 g und liefert bis zu {power}."
        items = [
            (f"LEISTUNG: Die Ausgangsleistung beträgt bis zu {power}.", f"LEISTUNG: Bis zu {power}.", ["power"]),
            ("KAPAZITÄT: Die Powerbank bietet 10000 mAh.", "KAPAZITÄT: 10000 mAh.", ["capacity"]),
            ("ANSCHLÜSSE: Ein USB-C-Anschluss und ein USB-A-Anschluss.", "ANSCHLÜSSE: USB-C und USB-A.", ["ports"]),
            ("USB-C: Der Anschluss dient als Ein- und Ausgang.", "USB-C: Ein- und Ausgang.", ["ports"]),
            ("GEWICHT: Die Powerbank wiegt 180 g.", "GEWICHT: 180 g.", ["weight"]),
        ]
        if short:
            title = f"Voltline Powerbank 10000 mAh, bis zu {power}"
            description = f"10000 mAh, 180 g und bis zu {power}."
    else:
        title = f"Voltline 10000mAh Power Bank, Up to {power} Output, USB-C and USB-A, 180g"
        description = f"This 10000mAh power bank weighs 180g and delivers up to {power}."
        items = [
            (f"POWER OUTPUT: Get up to {power} of output from this power bank.", f"OUTPUT: Up to {power}.", ["power"]),
            ("CAPACITY: A 10000mAh power bank for everyday use.", "CAPACITY: 10000mAh.", ["capacity"]),
            ("PORTS: Choose from one USB-C port and one USB-A port.", "PORTS: USB-C and USB-A.", ["ports"]),
            ("TWO-WAY USB-C: Use the USB-C port for both input and output.", "USB-C: Input and output.", ["ports"]),
            ("WEIGHT: This portable power bank weighs 180g.", "WEIGHT: 180g.", ["weight"]),
        ]
        if short:
            title = f"Voltline 10000mAh Power Bank, Up to {power}"
            description = f"10000mAh, 180g and up to {power} output."
    return title, description, items


def draft_copy(sku: str, power: str, site: str, *, short: bool = False, holiday: bool = False) -> dict:
    if not power:
        raise RuntimeError("请先确认本款商品的输出功率。")
    template = _charger if sku == CHARGER_SKU else _power_bank
    title, description, items = template(power, site == "amazon_de", short)
    if holiday and sku == CHARGER_SKU and site == "amazon_us":
        items[4] = (
            "HOLIDAY TRAVEL: Pack one charger for your USB-C and USB-A cables when visiting family over the holidays.",
            "HOLIDAY TRAVEL: Pack one charger for both USB-C and USB-A cables.",
            ["scene", "ports"],
        )
    bullets = [
        {"index": i, "text": concise if short else text, "used_facts": facts}
        for i, (text, concise, facts) in enumerate(items, 1)
    ]
    return {"title": title, "description": description, "bullets": bullets}


def sample_first_pass(sku: str, power: str, site: str, *, holiday: bool = False) -> dict:
    draft = draft_copy(sku, power, site, holiday=holiday)
    if sku == CHARGER_SKU:
        draft["bullets"][0] = {
            "index": 1,
            "text": f"POWER OUTPUT: Three USB-C ports deliver {power} each at the same time. Cable included.",
            "used_facts": ["ports", "power", "shared_power", "package_list"],
        }
    else:
        draft["bullets"][4] = {
            "index": 5,
            "text": "BEST IN CLASS: The best power bank, guaranteed and FCC certified.",
            "used_facts": ["certification"],
        }
    return draft


def rewrite_value(instruction: str, standard: str, concise: str) -> str:
    """Distinguish template requests from direct EN/DE edits in the offline demo."""
    text = instruction.strip()
    if not text or re.search("恢复|按事实|按规格|纠错|修正|还原", text):
        return standard
    if not re.search(r"[\u3400-\u9fff]", text):
        return text
    if re.search("精简|简短|更短|简洁|缩短|精炼|重写|改写|优化|润色", text):
        return concise
    raise RuntimeError("可输入“精简这条”“按事实修正”，或直接填写英文、德文成稿。")


def scene_caption(sku: str, power: str) -> str:
    if sku == CHARGER_SKU:
        return f"Up to {power} on USB-C1 alone"
    return f"Up to {power}"
