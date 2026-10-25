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
 * 能力（上下文窗口、输出上限、思考档位）由 models.ts 里的表按 upstream_key 补。
 */
import type { ExtensionAPI, ProviderModelConfig } from "@earendil-works/pi-coding-agent";
import { SEED_MODELS, modelsFromCatalog, type GatewayModel } from "./models.ts";

const PROVIDER_ID = "sicau-pmt";
const BASE_URL = "https://api.hhy.homes/v1";

/** 目录缓存时间。同一个会话里 pi 会多次触发刷新，没必要每次都打网关。 */
const CATALOG_TTL_MS = 5 * 60 * 1000;
/** 网关的 /v1/models 只是个静态列表，不需要等太久。 */
const CATALOG_TIMEOUT_MS = 8 * 1000;

let cached: ProviderModelConfig[] = SEED_MODELS;
let cachedAt = 0;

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
      if (!context.allowNetwork) return cached;
      if (!context.force && Date.now() - cachedAt < CATALOG_TTL_MS) return cached;

      const key = context.credential?.type === "api_key" ? (context.credential.key ?? "") : "";
      const models = await fetchCatalog(key, context.signal);
      if (!models) return cached;

      cached = models;
      cachedAt = Date.now();
      return models;
    },
  });
}
