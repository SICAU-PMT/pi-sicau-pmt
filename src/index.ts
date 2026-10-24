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
 * 上游能力（思考档位、上下文窗口）取自 Qoder 官方目录，中转站的 /v1/models
 * 不公布这些信息，所以写死在下面的表里。
 */
import type { ExtensionAPI, ProviderModelConfig } from "@earendil-works/pi-coding-agent";

const PROVIDER_ID = "sicau-pmt";
const BASE_URL = "https://api.hhy.homes/v1";

/**
 * 每个模型官方的思考档位，取自 Qoder 目录的 thinking_config：
 *   Qwen3.8-Flash     low / medium / xhigh，默认 medium，可关闭
 *   GLM-5.3-Flash     high / max，默认 max，不能关闭
 *   DeepSeek-Flash    low / high / max，默认 high，可关闭
 * 关不掉的模型 off 留 null，pi 就不显示关闭选项。
 *
 * supportsDeveloperRole 必须关掉：pi 在 reasoning 模型上会把系统提示词的
 * 角色换成 developer，而上游只认 system，整条请求会被拒。
 */
const MODELS: ProviderModelConfig[] = [
  {
    id: "Qwen-3.8-Flash",
    name: "Qwen 3.8 Flash",
    reasoning: true,
    thinkingLevelMap: {
      off: "disabled",
      minimal: null,
      low: "low",
      medium: "medium",
      high: null,
      xhigh: "xhigh",
      max: null,
    },
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 180000,
    maxTokens: 8192,
    compat: { supportsDeveloperRole: false },
  },
  {
    id: "GLM-5.3-Flash",
    name: "GLM 5.3 Flash",
    reasoning: true,
    thinkingLevelMap: {
      off: null,
      minimal: null,
      low: null,
      medium: null,
      high: "high",
      xhigh: null,
      max: "max",
    },
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 1000000,
    maxTokens: 8192,
    compat: { supportsDeveloperRole: false },
  },
  {
    id: "DeepSeek-Flash",
    name: "DeepSeek Flash",
    reasoning: true,
    thinkingLevelMap: {
      off: "disabled",
      minimal: null,
      low: "low",
      medium: null,
      high: "high",
      xhigh: null,
      max: "max",
    },
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 1000000,
    maxTokens: 8192,
    compat: { supportsDeveloperRole: false },
  },
];

export default function sicauPmt(pi: ExtensionAPI) {
  pi.registerProvider(PROVIDER_ID, {
    name: "SICAU-PMT",
    baseUrl: BASE_URL,
    api: "openai-completions",
    models: MODELS,
  });
}
