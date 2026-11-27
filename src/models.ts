/**
 * 模型能力表 + 目录合并规则。
 *
 * 中转站的 /v1/models 给出 id、显示名，以及 context / max_output 两个长度上限，但
 * 没有思考档位。所以档位写在这张表里，长度上限优先用网关给的值、网关没给才退回表里
 * 的数值。有哪几个模型、每个叫什么，一律以网关返回的目录为准。
 *
 * 表要覆盖「网关可能发布的全部模型」，不能只写当前密钥看到的那几个：成员能用哪些
 * 模型由白名单决定，不同账号/密钥拿到的目录并不相同，同一个显示名背后还可能是
 * Qoder 或 WorkBuddy 两条路由。查不到的能力一律落 FALLBACK，它的保守值只影响
 * 长度上限，思考能力按「能思考」给——漏一条记录的表现是模型不能思考，那是用户
 * 直接能感觉到的故障。
 *
 * 同名模型有两家路由时，上下文窗口与输出上限取两家都能满足的下限（超上限是上游
 * 直接报错），思考档位取并集（网关会按当前路由再归一化一次）。
 */
import type { ProviderModelConfig } from "@earendil-works/pi-coding-agent";

/**
 * 档位表类型。ProviderChatModelConfig 没有从包入口导出，所以从联合类型里按
 * 「有 reasoning 字段」把 chat 分支取出来。
 */
type LevelMap = NonNullable<Extract<ProviderModelConfig, { reasoning: boolean }>["thinkingLevelMap"]>;

/** 一条模型的能力描述。 */
interface Capability {
  contextWindow: number;
  maxTokens: number;
  /** 是否按思考模型注册。false 时 pi 只给「关」，也不下发 reasoning_effort。 */
  reasoning: boolean;
  thinkingLevelMap?: LevelMap;
  input: ("text" | "image")[];
}

/** 上游 WorkBuddy 关闭思考的标准写法为 none（网关同样兼容 off / disabled）。 */
const OFF = "none";

/**
 * 由厂商声明的档位列表生成 thinkingLevelMap。
 *
 * pi 的规则：到 high 为止的标准档位，没写等于「用上游默认值」；xhigh 与 max 必须
 * 显式写非 null 才可选。所以没声明的档位一律写 null，避免选了 max 却静默退回默认档。
 * off 传 null 表示该模型关不掉思考，pi 就不显示关闭选项。
 */
function levelMap(efforts: string[], off: LevelMap["off"]): LevelMap {
  const supported = new Set(efforts);
  const map: LevelMap = { off };
  for (const level of ["minimal", "low", "medium", "high", "xhigh", "max"] as const) {
    map[level] = supported.has(level) ? level : null;
  }
  return map;
}

/**
 * 该模型关不掉思考：off 写 null，pi 就不显示关闭选项，也不下发 reasoning_effort。
 *
 * pi 要求至少有一个可选档位（全是 null 会被 clampThinkingLevel 退成 off，反而把
 * 思考模型当成关闭思考用）。
 */
function alwaysThinking(efforts: string[]): LevelMap {
  return levelMap(efforts, null);
}

// ---------------- 各模型能力 ----------------
// 数值来源：Qoder 官方目录缓存（~/.pi/agent/qoder*-models-cache.json，思考档位取自
// thinking_config）与 WorkBuddy 产品配置（~/.workbuddy/cache/acc-product-config-v3.json，
// 字段是 maxInputTokens / maxOutputTokens / reasoning.supportedEfforts）。

/**
 * Qwen-3.8 系列只有 Qoder 路由：180000 输入、64000 输出，档位 low / medium / xhigh。
 *
 * off 写 null 是实测结论：网关传 reasoning_effort=none / disabled / off，上游照样吐
 * reasoning_content，给出关闭选项只会让人以为关掉了。
 * 只声明文本输入：Qoder 的 build_chat_body 把 content 数组拼成纯字符串，图片会被
 * 静默丢掉，不如让 pi 直接替换成占位符。
 */
const QWEN_38: Capability = {
  contextWindow: 180000,
  maxTokens: 64000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "medium", "xhigh"]),
  input: ["text"],
};

/** GLM-5.3-Flash：两家都是 1M 输入、131072 输出，档位并集 low / high / max。 */
const GLM_53_FLASH: Capability = {
  contextWindow: 1000000,
  maxTokens: 131072,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "high", "max"]),
  input: ["text", "image"],
};

/** GLM-5.3：1M 输入，输出取两家下限 64000。 */
const GLM_53: Capability = {
  contextWindow: 1000000,
  maxTokens: 64000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "high", "max"]),
  input: ["text", "image"],
};

/** DeepSeek-V4.1-Flash：两家都是 1M / 128000，都能关思考。 */
const DEEPSEEK_V41_FLASH: Capability = {
  contextWindow: 1000000,
  maxTokens: 128000,
  reasoning: true,
  thinkingLevelMap: levelMap(["low", "high", "max"], OFF),
  input: ["text", "image"],
};

/** DeepSeek-V4-Pro：1M / 128000，档位并集 high / xhigh / max。 */
const DEEPSEEK_V4_PRO: Capability = {
  contextWindow: 1000000,
  maxTokens: 128000,
  reasoning: true,
  thinkingLevelMap: levelMap(["high", "xhigh", "max"], OFF),
  input: ["text", "image"],
};

/** Kimi-K3（WorkBuddy 的 kimi-k3-1）：1M 输入、32000 输出，能关思考。 */
const KIMI_K3: Capability = {
  contextWindow: 1000000,
  maxTokens: 32000,
  reasoning: true,
  thinkingLevelMap: levelMap(["low", "high", "xhigh"], OFF),
  input: ["text", "image"],
};

/** Kimi-K3.1-Pro：1M 输入，输出取两家下限 32000。 */
const KIMI_K31_PRO: Capability = {
  contextWindow: 1000000,
  maxTokens: 32000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "high", "max"]),
  input: ["text", "image"],
};

/** Kimi-K2.8-Preview：1M 输入，输出取两家下限 64000。 */
const KIMI_K28_PREVIEW: Capability = {
  contextWindow: 1000000,
  maxTokens: 64000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "high", "max"]),
  input: ["text", "image"],
};

/** MiniMax-M3.1-Flash：1M / 128000，五档都认。 */
const MINIMAX_M31_FLASH: Capability = {
  contextWindow: 1000000,
  maxTokens: 128000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "medium", "high", "xhigh", "max"]),
  input: ["text", "image"],
};

/** Xiaomi MiMo-V2.6-Pro：1M / 128000，产品配置只给了默认档 high。 */
const MIMO_V26_PRO: Capability = {
  contextWindow: 1000000,
  maxTokens: 128000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "medium", "high"]),
  input: ["text", "image"],
};

/** Hy3：192000 / 64000，档位 low / high。 */
const HY3: Capability = {
  contextWindow: 192000,
  maxTokens: 64000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "high"]),
  input: ["text", "image"],
};

/** Hy4（含旧名 Hy4 preview 及上游限免 hy4free）：960000 / 64000，产品配置只声明 high 一档。 */
const HY4: Capability = {
  contextWindow: 960000,
  maxTokens: 64000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["high"]),
  input: ["text", "image"],
};

/** Step-5-Preview：1M / 64000，档位 low / medium / high。 */
const STEP_5_PREVIEW: Capability = {
  contextWindow: 1000000,
  maxTokens: 64000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "medium", "high"]),
  input: ["text", "image"],
};

/** Space-Bunny：1M / 128000，五档都认。 */
const SPACE_BUNNY: Capability = {
  contextWindow: 1000000,
  maxTokens: 128000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "medium", "high", "xhigh", "max"]),
  input: ["text", "image"],
};

/**
 * Qoder 目录里没有对外显示名的内部 key（网关的 DISPLAY_NAMES 没收录时会直接拿 key
 * 当 id 发布）。长度取自网关 qoder.MODEL_META，档位上游不声明，按通用三档给，
 * 真要发错档 Qoder 侧会自己裁到支持的集合。
 */
const QODER_INTERNAL_180K: Capability = {
  contextWindow: 180000,
  maxTokens: 64000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "medium", "high"]),
  input: ["text", "image"],
};

const QODER_INTERNAL_1M: Capability = {
  contextWindow: 1000000,
  maxTokens: 128000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "medium", "high"]),
  input: ["text", "image"],
};

/** mmodel：Qoder 1M 输入、128000 输出。 */
const QODER_INTERNAL_MMODEL: Capability = {
  ...QODER_INTERNAL_1M,
  contextWindow: 180000,
};

/**
 * 能力表。key 是归一化后的名字（见 normalizeKey），同一个模型把显示名、上游 key、
 * 改名前的旧名都列进来：网关给人的 id 是显示名，但换一家上游或改名后同一个模型会
 * 换个写法，只按一种写法人认不全。
 */
const CAPABILITIES: Record<string, Capability> = {
  "qwen-3.8-flash": QWEN_38,
  "qwen3.8-flash": QWEN_38,
  qfmodel: QWEN_38,
  "qwen-3.8-max": QWEN_38,
  "qwen3.8-max": QWEN_38,
  qmodel_38max: QWEN_38,

  "glm-5.3-flash": GLM_53_FLASH,
  gfmodel: GLM_53_FLASH,
  "glm-5.3": GLM_53,

  "deepseek-v4.1-flash": DEEPSEEK_V41_FLASH,
  dfmodel: DEEPSEEK_V41_FLASH,
  // 改名前的写法，老密钥的目录里可能还是它
  "deepseek-flash": DEEPSEEK_V41_FLASH,
  "deepseek-v4-pro": DEEPSEEK_V4_PRO,

  "kimi-k3": KIMI_K3,
  "kimi-k3-1": KIMI_K3,
  kmodel_latest: KIMI_K3,
  "kimi-k3.1-pro": KIMI_K31_PRO,
  "kimi-k3.1pro": KIMI_K31_PRO,
  "kimi-k2.8-preview": KIMI_K28_PREVIEW,
  kmodel: KIMI_K28_PREVIEW,

  "minimax-m3.1-flash": MINIMAX_M31_FLASH,
  "mimo-v2.6-pro": MIMO_V26_PRO,
  "xiaomi-mimo-v2.6-pro": MIMO_V26_PRO,

  hy3: HY3,
  hy4: HY4,
  hy4free: HY4,
  "hy4-preview": HY4,
  "step-5-preview": STEP_5_PREVIEW,
  "space-bunny": SPACE_BUNNY,

  smodel: QODER_INTERNAL_180K,
  cmodel: QODER_INTERNAL_180K,
  gmodel: QODER_INTERNAL_180K,
  dmodel: QODER_INTERNAL_1M,
  mmodel: QODER_INTERNAL_MMODEL,
};

/**
 * 表里查不到时用的默认值。
 *
 * reasoning 给 true：网关现在这两家上游的模型全是思考模型，而 pi 在 reasoning 为
 * false 时既不显示档位也不发 reasoning_effort，漏配一条记录的后果就是这个模型永远
 * 不思考。反过来给 true 是安全的——Qoder 侧会把不认识的档位裁到模型支持的那一档，
 * WorkBuddy 侧对不认识的档位静默忽略，「关」也不下发。
 *
 * 长度给保守值：中转站不校验 max_tokens，设大了不会报错，但真按 1M 输出截断会很难
 * 排查。输入只声明文本：图片在 Qoder 链路上会被静默丢掉。
 */
const FALLBACK: Capability = {
  contextWindow: 200000,
  maxTokens: 32000,
  reasoning: true,
  thinkingLevelMap: alwaysThinking(["low", "medium", "high"]),
  input: ["text"],
};

/**
 * supportsDeveloperRole 保持关闭：pi 在 reasoning 模型上会把系统提示词的角色换成
 * developer，而 Qoder 那条链路用 serde 枚举校验 role，只认 system / assistant /
 * user / tool，多一个 developer 整条请求会被拒。网关现在会把 developer 转成 system，
 * 但关掉这个开关没有代价，留着当保险。
 */
const COMPAT = { supportsDeveloperRole: false } as const;

/** /v1/models 里我们用到的那几个字段。 */
export interface GatewayModel {
  id: string;
  name?: string;
  /** 上下文窗口，网关按上游目录合并后给出。 */
  context?: number;
  /** 输出上限，同上。 */
  max_output?: number;
  upstream_key?: string;
  owned_by?: string;
}

/**
 * 归一化：小写并去掉空格、连字符、点、下划线、斜杠。
 *
 * 于是 Qwen-3.8-Flash / Qwen3.8-Flash / Qwen3.8 Flash 落到同一个 key，Hy4 preview 与
 * hy4-preview 也一样——网关的显示名与上游 key 本来就是两套写法。
 */
function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[\s._/:-]+/g, "");
}

const CAPABILITIES_BY_KEY = new Map(
  Object.entries(CAPABILITIES).map(([key, cap]) => [normalizeKey(key), cap]),
);

/**
 * 网关给「走免费渠道」的同一个模型另开一个 `-free` 的名字（见 oh-pmt-api 的
 * FreeSuffix），能力与基础模型完全相同。归一化只差一个后缀，不这样退回就会落
 * FALLBACK，同一个模型在界面上两套档位。
 */
const FREE_SUFFIX = "free";

/** 按归一化名字查能力，查不到再按 `-free` 变体退回基础模型。 */
function lookupByKey(value: string | undefined): Capability | undefined {
  if (!value) return undefined;
  const key = normalizeKey(value);
  if (key === "") return undefined;
  const direct = CAPABILITIES_BY_KEY.get(key);
  if (direct) return direct;
  if (!key.endsWith(FREE_SUFFIX)) return undefined;
  return CAPABILITIES_BY_KEY.get(key.slice(0, -FREE_SUFFIX.length));
}

/**
 * 查出这条目录项对应的能力。
 *
 * 先按 id（显示名）查，命不中再退回 upstream_key：网关合并目录时显示名不变，但同一
 * 个模型换一家上游就换了 key，而不同密钥看到的 id 写法也可能不同。都查不到时用保守
 * 默认值，网关将来新增模型也不会从列表里消失。
 */
function capabilityFor(entry: GatewayModel): Capability {
  return lookupByKey(entry.id) ?? lookupByKey(entry.upstream_key) ?? FALLBACK;
}

/**
 * 取网关给的长度上限。非正整数当作没给：网关在目录里漏字段时会给 0，直接采用会让
 * 模型变成「上下文 0」，整条路由不可用。
 */
function limit(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

/** 把网关返回的一条目录项补成 pi 的模型定义。 */
export function toProviderModel(entry: GatewayModel): ProviderModelConfig {
  const cap = capabilityFor(entry);
  // 网关是权威来源，能力表是兜底：中转上新模型后不用改包就能拿到正确的长度上限。
  const contextWindow = limit(entry.context) ?? cap.contextWindow;
  const maxTokens = limit(entry.max_output) ?? cap.maxTokens;
  return {
    // 名字用网关的 id：pi 的模型选择器底部（"Model Name: …"）显示的就是 name，
    // 用能力表里的别名会跟列表里选中的那行字对不上
    id: entry.id,
    name: entry.id,
    reasoning: cap.reasoning,
    ...(cap.thinkingLevelMap ? { thinkingLevelMap: cap.thinkingLevelMap } : {}),
    input: cap.input,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens,
    compat: COMPAT,
  };
}

/**
 * 把网关目录去重成 pi 模型列表。
 *
 * 网关已经按显示名合并过了，同一个 id 正常只会出现一条；这里仍然按归一化后的名字
 * 去重，避免网关某次改动把大小写不同的同一项漏出来，导致 pi 里出现两个同模型。
 */
export function modelsFromCatalog(entries: GatewayModel[]): ProviderModelConfig[] {
  const seen = new Set<string>();
  const models: ProviderModelConfig[] = [];
  for (const entry of entries) {
    if (!entry.id) continue;
    const key = normalizeKey(entry.id);
    if (seen.has(key)) continue;
    seen.add(key);
    models.push(toProviderModel(entry));
  }
  return models;
}

/**
 * 内置目录。启动瞬间、离线、或网关暂时不可用时先用它，保证模型始终可选。
 *
 * 与 oh-pmt-api 的 workbuddy.Catalog 保持一致，只放当前线上确实会发布的模型：
 * 写进已下架模型会在离线或首屏选中时直接 404/410。
 * 各密钥看到的子集可能不一样，联网后由 refreshModels 用真实目录替换掉这份。
 */
export const SEED_MODELS: ProviderModelConfig[] = modelsFromCatalog([
  { id: "DeepSeek-V4.1-Flash", upstream_key: "deepseek-v4.1-flash" },
  { id: "DeepSeek-V4-Pro", upstream_key: "deepseek-v4-pro" },
  { id: "GLM-5.3-Flash", upstream_key: "glm-5.3-flash" },
  { id: "GLM-5.3", upstream_key: "glm-5.3" },
  { id: "Kimi-K3.1-Pro", upstream_key: "kimi-k3.1-pro" },
  { id: "Kimi-K2.8-Preview", upstream_key: "kimi-k2.8-preview" },
  { id: "MiniMax-M3.1-Flash", upstream_key: "minimax-m3.1-flash" },
  { id: "Xiaomi MiMo-V2.6-Pro", upstream_key: "mimo-v2.6-pro" },
  { id: "Hy4", upstream_key: "hy4" },
  { id: "Step-5-Preview", upstream_key: "step-5-preview" },
  // 这里不写任何 -free 变体：它们取决于此刻有没有福利账号在跑，
  // 写进内置表只会在离线时给出一个大概调不通的名字。
]);
