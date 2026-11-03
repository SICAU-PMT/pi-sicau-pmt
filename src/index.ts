/**
 * sicau-pmt — 把自建 Qoder 中转站（api.hhy.homes）注册成 pi 的 provider。
 *
 * 和 workbuddy.ts 同一套路：provider 由扩展注册，密钥不进代码，走 pi 的
 * /login 或者 ~/.pi/agent/auth.json。
 *
 * 用 registerProvider(id, config) 这种两段式注册，别用 registerProvider(provider)
 * 原生形式——原生形式要求自己提供 auth，而 composeApiKeyAuth 只从
 * models.json / extension.apiKey / extension.oauth 取，凑不齐就抛
 * "no authentication method configured"，provider 静默消失。两段式注册会在
 * 没给 apiKey 时自动补一个默认的 API key 登录，/login 里弹 secret 输入框，
 * 存成 {"type":"api_key","key":...}，正是我们要的。
 *
 * 模型列表走 refreshModels 动态拉取：中转站的 /v1/models 决定有哪几个模型，
 * 能力（上下文窗口、输出上限、思考档位）由 models.ts 里的表补。同一个模型在不同
 * 账号/密钥下可能显示不同的名字，能力表按归一化后的名字与 upstream_key 双向查找。
 */
import type { ExtensionAPI, ProviderModelConfig } from "@earendil-works/pi-coding-agent";
import { SEED_MODELS, modelsFromCatalog, type GatewayModel } from "./models.ts";

const PROVIDER_ID = "sicau-pmt";
const BASE_URL = "https://api.hhy.homes/v1";

/**
 * 目录缓存时间。
 *
 * 网关的 `/v1/models` 里有一类条目会随时上下线：`-free` 变体只在「此刻有福利
 * 账号在跑这个模型」时出现，账号掉线或上游换了模型就不见。缓存太久会让用户
 * 在模型选择器里看到一个已经调不通的名字，所以压到一分钟——pi 每次打开模型
 * 选择器都会刷新，一秒不到的请求换一个不会白试的列表。
 */
const CATALOG_TTL_MS = 60 * 1000;
/** 网关的 /v1/models 只是个静态列表，不需要等太久。 */
const CATALOG_TIMEOUT_MS = 8 * 1000;

/**
 * 按密钥分开缓存。不同密钥的白名单不同，看到的目录也不一样；共用一份缓存会让
 * 换密钥后看到上一把密钥的模型列表。
 */
const cache = new Map<string, { models: ProviderModelConfig[]; at: number }>();

function cachedFor(key: string): ProviderModelConfig[] | undefined {
  return cache.get(key)?.models;
}

/** 从网关拉一次目录。失败返回 null，由调用方回落到缓存或内置表。 */
async function fetchCatalog(apiKey: string, signal: AbortSignal): Promise<ProviderModelConfig[] | null> {
  const timeout = AbortSignal.timeout(CATALOG_TIMEOUT_MS);
  try {
    const response = await fetch(`${BASE_URL}/models`, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.any([signal, timeout]),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { data?: GatewayModel[] };
    const entries = Array.isArray(payload?.data) ? payload.data : [];
    const models = modelsFromCatalog(entries);
    return models.length > 0 ? models : null;
  } catch {
    return null;
  }
}

export default function sicauPmt(pi: ExtensionAPI) {
  pi.registerProvider(PROVIDER_ID, {
    name: "SICAU-PMT",
    baseUrl: BASE_URL,
    api: "openai-completions",
    models: SEED_MODELS,
    /**
     * pi 在启动时先用 allowNetwork=false 调一次，从缓存恢复；随后在交互模式下用
     * allowNetwork=true 再调一次，这时才真的访问网关。返回值会替换掉上面注册的
     * 模型列表，所以任何路径都必须返回非空列表。
     */
    async refreshModels(context) {
      const key = context.credential?.type === "api_key" ? (context.credential.key ?? "") : "";
      const current = cachedFor(key);

      if (!context.allowNetwork) return current ?? SEED_MODELS;
      if (!context.force && current && Date.now() - (cache.get(key)?.at ?? 0) < CATALOG_TTL_MS) {
        return current;
      }

      const models = await fetchCatalog(key, context.signal);
      // 网关暂时不通时保留上一次的目录：退回内置表会让当前密钥独有的模型凭空消失
      if (!models) return current ?? SEED_MODELS;

      // 「这次比上次少」是正常结果，不是故障：网关会自动摘掉没人提供的 `-free`
      // 变体。只有请求本身失败（返回 null）才退回缓存。
      cache.set(key, { models, at: Date.now() });
      return models;
    },
  });
}
