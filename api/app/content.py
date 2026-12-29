# -*- coding: utf-8 -*-
"""演示用的固定文案、专家、技能和单价。模型供应商不写死。"""

USERS = {
    "chen": {"id": "chen", "name": "陈予安", "role": "operator", "title": "Listing 运营"},
    "zhou": {"id": "zhou", "name": "周晚", "role": "designer", "title": "美工"},
    "lin": {"id": "lin", "name": "林审", "role": "reviewer", "title": "品牌审核"},
    "zhao": {"id": "zhao", "name": "赵总", "role": "owner", "title": "运营总监"},
    "shi": {"id": "shi", "name": "施然", "role": "implementer", "title": "领星实施"},
}

ROLE_LABEL = {
    "operator": "运营",
    "designer": "美工",
    "reviewer": "审核",
    "owner": "负责人",
    "implementer": "实施",
}

OPS = {"operator", "implementer"}
DESIGN = {"designer", "operator", "implementer"}
REVIEW = {"reviewer", "implementer"}
STAFF = OPS | REVIEW
ACTOR = {"operator", "designer", "reviewer", "owner", "implementer"}
ADMIN = {"implementer"}

PRICE = {
    "small": 0.05,
    "medium": 0.35,
    "strong": 0.72,
    "image_std": 0.90,
    "image_hi": 1.28,
}

PARTIAL_PRICE = {"rewrite": ("medium", 0.18), "change_bg": ("image_std", 0.40), "inpaint": ("image_std", 0.55), "overlay": ("small", 0.06)}

BANNED_BASE = ["best", "#1", "guaranteed", "cheapest", "fda approved", "fda"]

CERT_WORDS = ["fcc", "ul", "ce certified", "certified"]

US_TITLE = "岚川 10000mAh Power Bank, 30W PD Fast Charging Portable Charger with USB-C"

US_BULLETS = [
    {
        "index": 1,
        "text": "30W FAST CHARGING: Power up compatible phones and tablets quickly with up to 30W PD output via the USB-C port.",
        "used_facts": ["power", "ports"],
    },
    {
        "index": 2,
        "text": "COMPACT & LIGHTWEIGHT: At just 180g with 10000mAh capacity, it slips easily into a bag or pocket for daily commutes and travel.",
        "used_facts": ["weight", "capacity"],
    },
    {
        "index": 3,
        "text": "CHARGE TWO DEVICES: Equipped with one USB-C and one USB-A port to charge two devices at the same time.",
        "used_facts": ["ports"],
    },
    {
        "index": 4,
        "text": "TWO-WAY USB-C: The USB-C port works as both input and output, so one cable recharges the power bank and your phone.",
        "used_facts": ["ports"],
    },
    {
        "index": 5,
        "text": "WHAT'S IN THE BOX: Power bank, USB-C to USB-C cable, and user manual.",
        "used_facts": ["package_list"],
    },
]

US_BULLETS_BAD = [
    *US_BULLETS[:4],
    {
        "index": 5,
        "text": "BEST IN CLASS: The best power bank, guaranteed, and FCC certified for every trip.",
        "used_facts": ["certification"],
    },
]

US_BULLET3_REWRITE = "TWO DEVICES AT ONCE: One USB-C and one USB-A port charge a phone and a tablet together."

DE_TITLE = "岚川 Powerbank 10000mAh, 30W PD Schnellladen, kompakte Powerbank mit USB-C für Handy und Tablet"

DE_BULLETS = [
    {"index": 1, "text": "SCHNELLLADEN 30W: Bis zu 30W PD über USB-C für Handy und Tablet.", "used_facts": ["power", "ports"]},
    {"index": 2, "text": "KOMPAKT: 180 g und 10000 mAh, passt in die Tasche für Pendeln und Reise.", "used_facts": ["weight", "capacity"]},
    {"index": 3, "text": "ZWEI GERÄTE: Ein USB-C- und ein USB-A-Anschluss laden gleichzeitig.", "used_facts": ["ports"]},
    {"index": 4, "text": "USB-C IN BEIDE RICHTUNGEN: Derselbe Anschluss lädt die Powerbank und das Handy.", "used_facts": ["ports"]},
    {"index": 5, "text": "LIEFERUMFANG: Powerbank, USB-C-Kabel und Anleitung.", "used_facts": ["package_list"]},
]

TEMPLATE_US = "通用层 v1 · 站点层 Amazon US · 品类层 移动电源 · 客户层 岚川语气 v3"
TEMPLATE_DE = "通用层 v1 · 站点层 Amazon DE · 品类层 移动电源 · 客户层 岚川语气 v3 · 术语表"

FACTS = [
    {"name": "category", "label": "品类", "erp": "移动电源", "spec": "移动电源", "kind": "matched"},
    {"name": "capacity", "label": "容量", "erp": "10000mAh", "spec": "10000mAh", "kind": "matched", "value": "10000mAh"},
    {"name": "power", "label": "最大输出", "erp": "20W", "spec": "30W", "kind": "conflict"},
    {"name": "weight", "label": "重量", "erp": "180g", "spec": "180g", "kind": "matched", "value": "180g"},
    {"name": "size", "label": "尺寸", "erp": "10.2×6.8×1.6cm", "spec": "10.2×6.8×1.6cm", "kind": "matched", "value": "10.2×6.8×1.6cm"},
    {"name": "ports", "label": "接口", "erp": "1×USB-C（输入/输出），1×USB-A", "spec": "1×USB-C（输入/输出），1×USB-A", "kind": "matched", "value": "1×USB-C（输入/输出），1×USB-A"},
    {"name": "material", "label": "材质", "erp": "阻燃 PC", "spec": "阻燃 PC", "kind": "matched", "value": "阻燃 PC"},
    {"name": "certification", "label": "认证", "erp": "", "spec": "", "kind": "missing"},
    {"name": "package_list", "label": "包装清单", "erp": "移动电源×1，C to C 线×1，说明书×1", "spec": "移动电源×1，C to C 线×1，说明书×1", "kind": "matched", "value": "移动电源×1，C to C 线×1，说明书×1"},
    {"name": "scene", "label": "适用场景", "erp": "通勤、出行", "spec": "通勤、出行", "kind": "matched", "value": "通勤、出行"},
]

CHARGER_SKU = "CH-03-BK"
CHARGER_NAME = "黑色三口充电器"
CHARGER_FACTS = [
    {"name": "category", "label": "品类", "kind": "matched", "value": "三口充电器"},
    {"name": "color", "label": "机身", "kind": "matched", "value": "哑光黑色"},
    {"name": "ports", "label": "接口", "kind": "matched", "value": "2 × USB-C，1 × USB-A"},
    {"name": "power", "label": "最高输出", "kind": "conflict", "erp": "45W", "spec": "65W"},
    {"name": "power_condition", "label": "适用条件", "kind": "matched", "value": "仅 USB-C1 单独使用"},
    {"name": "shared_power", "label": "多口功率分配", "kind": "missing"},
    {"name": "package_list", "label": "包装清单", "kind": "missing"},
    {"name": "certification", "label": "认证", "kind": "missing"},
    {"name": "scene", "label": "使用场景", "kind": "matched", "value": "桌面办公、差旅"},
]


def product_facts(sku: str) -> list[dict]:
    rows = []
    for item in CHARGER_FACTS if sku == CHARGER_SKU else FACTS:
        value = item.get("value", "")
        rows.append({
            "name": item["name"], "label": item["label"], "kind": item["kind"],
            "erp": item.get("erp", value), "spec": item.get("spec", value),
            "value": value, "acknowledged": int(item["kind"] == "matched"),
            "forbid": int(item["kind"] == "missing"),
        })
    return rows


EXPERTS = [
    {
        "id": "fact",
        "name": "商品资料校验顾问",
        "platform": "amazon",
        "uses": 1286,
        "can_start": True,
        "duties": ["对照 ERP 和规格书，列出缺失和冲突", "冲突交给人确认，不代选", "输出本套可用事实和禁写字段"],
    },
    {
        "id": "copy",
        "name": "亚马逊文案顾问",
        "platform": "amazon",
        "uses": 2408,
        "can_start": True,
        "duties": ["按站点规范写标题、五点和 Search Terms", "只使用已确认事实，并标出用到的字段", "按品牌语气和卖点顺序写"],
    },
    {
        "id": "design",
        "name": "亚马逊商品主图与 A+ 设计师",
        "platform": "amazon",
        "uses": 1664,
        "can_start": True,
        "duties": ["对照机身和接口，选用同款商品图", "卖点文字从已确认的参数中提取", "给出可下载的主图和场景图"],
    },
    {
        "id": "review",
        "name": "内容审核顾问",
        "platform": "amazon",
        "uses": 1902,
        "can_start": True,
        "duties": ["核对事实、禁用词和站点规格", "核对商品还原度和图文是否一致", "不通过时只打回出错的那一块"],
    },
    {
        "id": "local",
        "name": "多语种本地化顾问",
        "platform": "amazon",
        "uses": 640,
        "can_start": True,
        "duties": ["按目标站点改写，不逐句直译", "使用当地搜索词和计量单位", "专有名词走术语表"],
    },
    {
        "id": "tiktok-video",
        "name": "TikTok 短视频顾问",
        "platform": "tiktok",
        "uses": 420,
        "can_start": False,
        "duties": ["本期不进入验收", "入口与目录保留", "不创建任务"],
    },
    {
        "id": "select-research",
        "name": "选品研究顾问",
        "platform": "other",
        "uses": 210,
        "can_start": False,
        "duties": ["本期不进入验收", "入口与目录保留", "不创建任务"],
    },
    {
        "id": "creator",
        "name": "达人合作顾问",
        "platform": "service",
        "uses": 96,
        "can_start": False,
        "duties": ["本期不进入验收", "入口与目录保留", "不创建任务"],
    },
]

SKILLS = [
    {"id": "erp", "name": "从 ERP 导入", "who": "资料校验", "detail": "按 SKU 和站点拉取白名单字段"},
    {"id": "confirm", "name": "确认事实", "who": "资料校验", "detail": "把人工选择写回本套事实"},
    {"id": "bullets", "name": "写标题与五点", "who": "文案", "detail": "只使用已确认事实，输出 used_facts"},
    {"id": "rewrite", "name": "重写这一条", "who": "文案", "detail": "只重跑一条 bullet"},
    {"id": "subject", "name": "主体保留出图", "who": "设计师", "detail": "以同款白底图为参照，核对机身与接口类型"},
    {"id": "image_edit", "name": "换场景 / 换视角 / 改文字", "who": "设计师", "detail": "不重跑已通过的文案"},
    {"id": "review", "name": "自动审核", "who": "审核", "detail": "规则引擎、还原度、图文一致"},
    {"id": "export", "name": "导出", "who": "定稿后的运营", "detail": "Excel，或推送领星 Listing 草稿"},
]

KNOWLEDGE = [
    {"kind": "tone", "title": "品牌语气与卖点优先级", "body": "语气专业、简洁、可信。卖点顺序：快充 > 便携 > 多设备 > 安全。不使用夸张比较级。"},
    {"kind": "banned", "title": "禁用词", "body": "best, #1, guaranteed, cheapest, FDA approved"},
    {"kind": "glossary", "title": "术语表 · 德国站", "body": "Charger → Ladegerät，when used alone → bei alleiniger Nutzung，Power Bank → Powerbank。保留功率条件。"},
    {"kind": "site_rule", "title": "站点规则 · Amazon US", "body": "五点正好 5 条，每条不超过 200 字符，以大写卖点短语开头。标题品牌名在前。"},
    {"kind": "example", "title": "已确认的英文卖点", "body": "USB-C1 delivers up to 65 W when used alone. 功率与接口、使用条件同时出现。"},
]

LAYERS = [
    {"id": "universal", "name": "通用层", "owner": "领星", "body": "只用已确认事实。缺失字段禁止提及。输出 JSON，并给出 used_facts。"},
    {"id": "site", "name": "站点层 · Amazon US", "owner": "领星", "body": "5 条 bullet，每条 ≤ 200 字符，大写短语开头。禁用符号按站点表。"},
    {"id": "category", "name": "品类层 · 充电配件", "owner": "领星", "body": "功率与适用条件一起表述，核对接口型号和包装清单。"},
    {"id": "customer", "name": "客户层 · 岚川语气 v3", "owner": "客户管理员 / 实施", "body": "已发布。快充优先。禁用词与品牌语气自动带入下一次生成。"},
]

REASONS = [
    ("fact_error", "事实错误"),
    ("tone", "品牌语气不符"),
    ("image_distortion", "图片商品失真"),
    ("site_rule", "违反站点规范"),
    ("localization", "本地化不地道"),
    ("other", "其他"),
]

STATUS_LABEL = {
    "draft": "待导入",
    "awaiting_facts": "待确认事实",
    "generating": "生成中",
    "failed": "生成中断",
    "ready_to_edit": "待修改",
    "in_review": "待审核",
    "approved": "已通过",
    "finalized": "已定稿",
    "exported": "已导出",
}

DEFAULT_EXPERTS = ["fact", "copy", "design", "review"]
LOCAL_EXPERTS = ["fact", "local", "review"]

PILOT_PRODUCTS = [
    "10000mAh 移动电源",
    "65W 充电器",
    "编织数据线",
    "磁吸支架",
    "氮化镓插座",
    "车载充电器",
    "旅行转换插头",
    "桌面无线充",
    "相机电池",
    "读卡器",
    "扩展坞",
    "键鼠套装",
    "降噪耳塞",
    "音箱",
    "台灯",
    "加湿器",
    "收纳包",
    "屏幕挂灯",
    "三脚架",
    "微单手柄",
    "移动硬盘盒",
    "网线",
    "插座分控",
    "筋膜枪",
    "剃须充电座",
]
