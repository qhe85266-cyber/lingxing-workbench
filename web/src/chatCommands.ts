export type PartialEdit = {
  action: "rewrite" | "change_bg" | "inpaint" | "overlay";
  target: string;
  instruction: string;
  variant?: number;
  base_card_id?: string;
};

type SceneRequest = { action: "choose_scene"; instruction: string };

const workflowAliases = {
  facts: ["校验", "核对参数", "打开校验单", "查看校验单", "商品参数", "查看商品参数", "查看商品依据"],
  generate: ["生成", "开始生成", "确认生成", "确认并开始生成", "开始做"],
  retry: ["重试", "重试生成", "重新生成"],
  submit: ["提交审核", "送审", "提交品牌审核", "可以送审了"],
  reviewer: ["切换到林审", "切换到审核员", "切换审核员", "切换到审核", "交给林审", "转林审"],
  operator: ["切换到陈予安", "切回陈予安", "切换到运营", "切回运营", "转给运营"],
  pass: ["通过", "审核通过", "确认通过", "通过审核", "同意通过"],
  reject: ["驳回", "审核驳回", "退回", "退回修改", "打回修改"],
  revise: ["修改后通过", "改后通过", "修改并通过"],
  finalize: ["定稿", "确认定稿", "保存定稿"],
  xlsx: ["导出", "导出excel", "下载excel", "导出xlsx", "下载xlsx"],
  erp: ["推送erp", "推送到erp", "生成erp草稿", "推送erp草稿"],
  localize: ["德国站", "做德国站", "生成德国站", "生成德国站文案", "复用到德国站", "做德语版"],
  refresh: ["老品换图", "创建老品换图任务", "从定稿换图"],
  compare: ["对比首稿", "查看首稿", "查看修订过程", "首稿对照", "对比首稿与修订稿"],
  versions: ["修改记录", "查看修改记录", "查看历史版本", "版本记录"],
  next: ["继续", "下一步"],
} as const;

export type WorkflowCommand = keyof typeof workflowAliases;

export function flowCommand(text: string): WorkflowCommand | null {
  const normalized = text.trim().replace(/^\/\s*/, "").replace(/\s+/g, "")
    .replace(/^(?:请帮我|麻烦帮我|请|帮我|麻烦)/, "").replace(/[。！!.]+$/, "").toLowerCase();
  for (const [command, aliases] of Object.entries(workflowAliases)) {
    if ((aliases as readonly string[]).includes(normalized)) return command as WorkflowCommand;
  }
  return null;
}

const NUMBERED_TARGET = /第\s*([一二三四五1-5])\s*(?:条|点|个)(?:卖点)?/g;
const COPY_REPLACE = /^(?:把|将)?\s*(?:(第\s*[一二三四五1-5]\s*(?:条|点|个)(?:卖点)?)|((?:商品|listing\s*)?标题)|(长描述|商品描述|描述))\s*(?:替换为|替换成|改为|改成|写成)\s*[：:]?\s*(\S[\s\S]*)$/i;
const SELECTED_REPLACE = /^(?:改成|改为|替换为|替换成|重写)\s*[：:]?\s+(\S[\s\S]*)$/;
const DIRECT_TEXT = /^[^\u3400-\u9fff]*[A-Za-zÀ-ÖØ-öø-ÿ][^\u3400-\u9fff]*$/;
const SHORTEN = /^(?:帮我|再)?(?:精简|简短|更短|简洁|缩短|精炼|重写|改写|优化|润色)/;
const RESTORE = /^(?:把|将|帮我)?(?:恢复|按事实|按规格|纠错|修正|还原)/;

function bulletTarget(number: string) {
  return "bullet:" + ("一二三四五".includes(number) ? "一二三四五".indexOf(number) + 1 : number);
}

function isCopyTarget(target: string) {
  return target === "title" || target === "description" || /^bullet:[1-5]$/.test(target);
}

function unquote(text: string) {
  const value = text.trim();
  const quote = ({ '"': '"', "“": "”", "「": "」", "『": "』" } as Record<string, string>)[value[0]];
  return quote && value.endsWith(quote) ? value.slice(1, -1).trim() : value;
}

export function editCommand(text: string, selection: string): PartialEdit | SceneRequest | null {
  const instruction = text.trim();
  const request = instruction.replace(/^\/\s*/, "").replace(/^(?:请帮我|麻烦帮我|请|帮我|麻烦)\s*/, "");
  if (!request || /[?？]/.test(request) || /(?:吗|么|呢)[。！!]?$/.test(request)
    || /^(?:先别|别|(?:先|暂时?)?不(?:要|用|需要|必|改|换)|能否|是否|可否|能不能|可以.*吗|为什么|怎么|如何)/.test(request)) {
    return null;
  }

  // Parse an explicit replacement before scanning its literal text for targets.
  const replace = request.match(COPY_REPLACE);
  if (replace) {
    const replacement = unquote(replace[4]);
    const number = replace[1]?.match(/[一二三四五1-5]/)?.[0];
    const target = number ? bulletTarget(number) : replace[2] ? "title" : "description";
    return DIRECT_TEXT.test(replacement) ? { action: "rewrite", target, instruction: replacement } : null;
  }

  const selectedReplace = request.match(SELECTED_REPLACE);
  if (selectedReplace && isCopyTarget(selection)) {
    const replacement = unquote(selectedReplace[1]);
    if (DIRECT_TEXT.test(replacement)) return { action: "rewrite", target: selection, instruction: replacement };
  }

  const overlay = request.match(/^(?:改文字|改贴字|(?:把|将)?(?:图上|场景图上?)(?:的)?(?:文字|贴字)(?:改成|换成|改为))\s*[：:]?\s*(\S[\s\S]*)$/);
  if (overlay) {
    const value = unquote(overlay[1]);
    return value ? { action: "overlay", target: "scene", instruction: value } : null;
  }

  const targets = new Set(Array.from(request.matchAll(NUMBERED_TARGET), match => bulletTarget(match[1])));
  const named = targets.values().next().value;
  const hasTitle = /标题/.test(request);
  const hasDescription = /描述/.test(request);
  if (targets.size > 1 || /第\s*[一二三四五1-5]\s*(?:、|和|及|与|到|至|[-~～])\s*第?\s*[一二三四五1-5]/.test(request)
      || (hasTitle && (named || hasDescription))
      || /(?:[、，,]|再|并且?|同时|顺便)\s*(?:把|将)?\s*(?:换|改|重写|精简|优化|还原|恢复|润色|修正|调整|(?:场景图?|背景)\s*(?:换|改))/.test(request)) {
    return null;
  }

  const clause = request.replace(/^(?:把|将)?\s*(?:第\s*[一二三四五1-5]\s*(?:条|点|个)(?:卖点)?|(?:商品)?标题|长描述|商品描述|描述)\s*/, "");
  if (SHORTEN.test(clause) || RESTORE.test(clause)) {
    if (named && /(?:[、，,]|与|和|以及|还有)\s*(?:商品标题|标题|长描述|商品描述|场景图|主图|图片)/.test(request)) return null;
    const target = named || (hasTitle ? "title" : hasDescription ? "description" : selection);
    return isCopyTarget(target) ? { action: "rewrite", target, instruction: request } : null;
  }

  if (named || /标题|长描述|商品描述/.test(request)) return null;
  if (/^(?:局部重绘|局部|重绘|换视角|换角度)(?:[。！!]|\s|$)/.test(request)) {
    return { action: "inpaint", target: "scene", instruction: request };
  }
  if (request.match(SCENE_NEGATION)) return null;
  const sceneRequest = /^(?:换(?:个|一张|张)?(?:背景|场景图?)|换一张(?:图)?[。！!]*$|选(?:个|一张)?场景|看看(?:其他|可选)?场景|(?:把|将)?(?:场景图?|背景)?\s*(?:换成|换到|改成|改为)\s*(?:假日|节日|圣诞|出行|差旅|旅行|桌面|办公|日常))/.test(request);
  if (sceneRequest || (selection === "scene" && /^(?:假日出行|桌面设备|办公桌)$/.test(request))) {
    const scenes = [
      /桌面设备|日常|(?:换成|换到|改成|改为)\s*桌面/.test(request),
      /假日|节日|圣诞|出行|差旅|旅行/.test(request),
      /办公桌|办公场景|(?:换成|换到|改成|改为)\s*办公/.test(request),
    ];
    if (scenes.filter(Boolean).length === 1) {
      return { action: "change_bg", target: "scene", instruction: request, variant: scenes.indexOf(true) };
    }
    return { action: "choose_scene", instruction: request };
  }

  const literal = unquote(instruction);
  if (!DIRECT_TEXT.test(literal) || /^(?:please\b|rewrite\b|shorten\b|replace\b|change\b|don't\b|do not\b)/i.test(literal)) {
    return null;
  }
  if (isCopyTarget(selection)) return { action: "rewrite", target: selection, instruction: literal };
  return selection === "scene" ? { action: "overlay", target: "scene", instruction: literal } : null;
}

const SCENE_ALIASES = [
  /桌面设备|日常|桌面/,
  /假日出行|假日|节日|圣诞|出行|差旅|旅行/,
  /办公桌|办公场景|办公/,
];
const SCENE_WORDS = /桌面设备|假日出行|办公桌|办公场景|日常|桌面|假日|节日|圣诞|出行|差旅|旅行|办公/g;
const SCENE_NEGATION = /(?:不要|别(?:用|选|换成)|不(?:想用|用|选|考虑)|排除|去掉)\s*(桌面设备|假日出行|办公桌|办公场景|日常|桌面|假日|节日|圣诞|出行|差旅|旅行|办公)/g;

export type SceneIntent =
  | { type: "open"; excluded: number[] }
  | { type: "select"; variant: number }
  | { type: "number"; index: number }
  | { type: "clarify" };

export function sceneIntent(text: string, active: boolean, selection = ""): SceneIntent | null {
  const request = text.trim().replace(/^\/\s*/, "").replace(/^(?:请帮我|麻烦帮我|请|帮我|麻烦)\s*/, "").replace(/[。！!]+$/, "");
  if (!request || /[?？]/.test(request) || /(?:吗|么|呢)$/.test(request)) return null;
  const number = active && request.match(/^(?:就|那|我)?(?:用|选|选择)?\s*第\s*([一二三1-3])\s*张(?:图|场景)?$/);
  if (number) {
    const index = "一二三".includes(number[1]) ? "一二三".indexOf(number[1]) : Number(number[1]) - 1;
    return { type: "number", index };
  }
  const excluded = [...request.matchAll(SCENE_NEGATION)].map(match => SCENE_ALIASES.findIndex(alias => alias.test(match[1])));
  const positive = request.replace(SCENE_NEGATION, "").match(SCENE_WORDS) || [];
  const variants = [...new Set(positive.map(word => SCENE_ALIASES.findIndex(alias => alias.test(word))))];
  const trigger = /^(?:换(?:个|一张|张)?(?:背景|场景图?)|换一张(?:图)?|选(?:个|一张)?场景|看看(?:其他|可选)?场景|(?:把|将)?(?:场景图?|背景)?\s*(?:换成|换到|改成|改为)|(?:就|那|我)?(?:用|选|选择)\s*)/.test(request);
  if (!trigger && !active && selection !== "scene") return null;
  if (!trigger && !active && !positive.length && !excluded.length) return null;
  if (!trigger && active && !positive.length && !excluded.length) return null;
  if (/(?:或者|或|都行|任选|随便)/.test(request) && variants.length) return { type: "clarify" };
  if (variants.length > 1 || variants.some(variant => excluded.includes(variant))) return { type: "clarify" };
  if (excluded.length) return variants.length ? { type: "clarify" } : { type: "open", excluded };
  if (variants.length === 1) {
    const choice = request.replace(
      /^(?:(?:就|那|我)?(?:用|选择|选)|(?:把|将)?(?:场景图?|背景)?\s*(?:换成|换到|改成|改为))\s*/,
      "",
    ).replace(/(?:场景图?|背景)$/, "");
    return !SCENE_ALIASES.some(alias => new RegExp(`^(?:${alias.source})$`).test(choice))
      ? { type: "clarify" }
      : { type: "select", variant: variants[0] };
  }
  if (trigger && /(?:场景|背景|换一张)/.test(request)) return { type: "open", excluded: [] };
  return null;
}
