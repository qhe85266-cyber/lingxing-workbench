export type CatalogExpert = {
  id: string;
  name: string;
  platform: "amazon" | "tiktok" | "video" | "other" | "service";
  uses: string;
  duties: [string, string, string];
  experts: string[];
  prompt: string;
  design?: boolean;
  taskType?: "new_listing" | "localize";
  color: string;
};

export const CATALOG: CatalogExpert[] = [
  {
    id: "title",
    name: "亚马逊搜索词与标题顾问",
    platform: "amazon",
    uses: "3786次使用",
    duties: ["关键词挖掘：找出高相关热搜词、长尾词和购买词", "竞品分析：对比竞品关键词布局与核心卖点", "Listing 优化：优标题、五点描述和关键词布局"],
    experts: ["fact", "copy", "review"],
    prompt: "优化这个 SKU 的亚马逊美国站标题和五点。先校验资料，禁止编参数。",
    color: "#c9846a",
  },
  {
    id: "promo",
    name: "亚马逊黑五促销操盘手",
    platform: "amazon",
    uses: "3091次使用",
    duties: ["大促规划：制定黑五促销策略，统筹商品、Listing", "销量预测：结合历史销售与活动计划，预测销量", "运营复盘：分析销量、利润与广告表现，定位问题"],
    experts: ["fact", "copy", "design", "review"],
    prompt: "给这个 SKU 做一套美国站大促 Listing。先校验资料，再写标题、五点并出场景图。",
    color: "#d7a15a",
  },
  {
    id: "design",
    name: "亚马逊商品主图与 A+ 设计师",
    platform: "amazon",
    uses: "1664次使用",
    duties: ["主图设计：按 Amazon 规范生成清晰、突出商品的主图", "卖点图设计：展示功能、场景、细节和产品优势", "A+ 页面：给出模块布局与配套文案"],
    experts: ["fact", "design", "review"],
    prompt: "为这个 SKU 设计亚马逊主图和场景图。主体保留，卖点文字后期贴上。",
    design: true,
    color: "#8d6a58",
  },
  {
    id: "research",
    name: "亚马逊竞品研究顾问",
    platform: "amazon",
    uses: "2410次使用",
    duties: ["整理样本：从用户提供的 ASIN、价格和评论选样", "对照卖点：比较规格、价格、主图和反馈中的差异", "给出机会：提出可验证的商品页和定位建议"],
    experts: ["fact", "review"],
    prompt: "先核对这个 SKU 的资料冲突，再给出可以写进 Listing 的事实和禁写字段。",
    color: "#6f8f9a",
  },
  {
    id: "pick",
    name: "亚马逊选品研究员",
    platform: "amazon",
    uses: "980次使用",
    duties: ["划定市场：确认销售站点、品类、价格带和成本", "比较候选：基于现有报表评估需求、竞争和履约", "验证假设：交付优先级和补充数据清单"],
    experts: ["fact", "copy"],
    prompt: "按已确认事实，给这个 SKU 写一版美国站标题和五点，缺失认证不要写。",
    color: "#7d8a6a",
  },
  {
    id: "video",
    name: "短视频脚本顾问",
    platform: "video",
    uses: "860次使用",
    duties: ["拆解爆款：抽出前三秒钩子和卖点顺序", "写成口播：每句只使用已确认事实", "给出分镜：对应主图和场景，不改商品外观"],
    experts: ["fact", "copy", "review"],
    prompt: "用已确认事实写一版 15 秒口播脚本，不要编参数和认证。",
    color: "#b56b78",
  },
  {
    id: "tiktok-title",
    name: "TikTok 商品标题顾问",
    platform: "tiktok",
    uses: "1320次使用",
    duties: ["压缩卖点：把标题写成适合短视频的一句", "保留事实：功率、容量、接口必须来自资料", "避开禁用词：不写 best、认证和绝对化承诺"],
    experts: ["fact", "copy", "review"],
    prompt: "把这个 SKU 写成 TikTok 商品标题和三条卖点。先校验资料。",
    color: "#5f6f8a",
  },
  {
    id: "tiktok-video",
    name: "TikTok 爆款视频研究员",
    platform: "tiktok",
    uses: "740次使用",
    duties: ["找结构：拆开同类爆款的开头、证明和结尾", "对上商品：只保留这个 SKU 能证明的卖点", "交给设计：标出需要出的场景画面"],
    experts: ["fact", "design", "review"],
    prompt: "按这个 SKU 的事实出一张场景图，并写一句可以压在画面上的卖点。",
    design: true,
    color: "#8a6248",
  },
  {
    id: "site",
    name: "独立站详情顾问",
    platform: "other",
    uses: "540次使用",
    duties: ["改写详情：不把亚马逊五点原样搬过去", "核对单位：沿用已确认的数值", "留出修改点：一次只改一个模块"],
    experts: ["fact", "copy", "review"],
    prompt: "用已确认事实写一版独立站商品简介，不要编认证。",
    color: "#6a7d6e",
  },
  {
    id: "service",
    name: "售后话术顾问",
    platform: "service",
    uses: "410次使用",
    duties: ["对齐事实：回复里的参数必须来自资料", "不越权：认证和退款规则没有确认就不写", "给出可复制的一段回复"],
    experts: ["fact", "copy", "review"],
    prompt: "根据已确认的商品事实，写一段售后可以复制的参数说明。",
    color: "#8a735c",
  },
  {
    id: "local",
    name: "多语种本地化顾问",
    platform: "amazon",
    uses: "640次使用",
    duties: ["按目标站点改写，不逐句直译", "使用当地搜索词和计量单位", "专有名词走术语表"],
    experts: ["fact", "local", "review"],
    prompt: "把已定稿的美国站内容本地化到德国站，不要直译。",
    taskType: "localize",
    color: "#6a4d78",
  },
];

export function catalogByPlatform(platform: string, query: string) {
  return CATALOG.filter((item) => {
    const ok = platform === "all" || item.platform === platform;
    return ok && (item.name.includes(query) || item.duties.some((duty) => duty.includes(query)));
  });
}
