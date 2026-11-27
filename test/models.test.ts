import assert from "node:assert/strict";
import test from "node:test";
import sicauPmt, {
  DEFAULT_BASE_URL,
  PROVIDER_ID,
  clearCatalogCache,
  fetchCatalog,
  resolveBaseUrl,
} from "../src/index.ts";
import { SEED_MODELS, modelsFromCatalog, toProviderModel } from "../src/models.ts";

test("默认网关地址已切换到 api.pmtlab.cn 且支持环境变量覆写", () => {
  assert.equal(DEFAULT_BASE_URL, "https://api.pmtlab.cn/v1");
  assert.equal(resolveBaseUrl({}), "https://api.pmtlab.cn/v1");
  assert.equal(
    resolveBaseUrl({ SICAU_PMT_BASE_URL: " https://custom.example.com/v1/ " }),
    "https://custom.example.com/v1",
  );
});

test("SEED_MODELS 与当前 oh-pmt-api 线上 10 个模型目录完全对齐", () => {
  assert.deepEqual(
    SEED_MODELS.map((m) => m.id),
    [
      "DeepSeek-V4.1-Flash",
      "DeepSeek-V4-Pro",
      "GLM-5.3-Flash",
      "GLM-5.3",
      "Kimi-K3.1-Pro",
      "Kimi-K2.8-Preview",
      "MiniMax-M3.1-Flash",
      "Xiaomi MiMo-V2.6-Pro",
      "Hy4",
      "Step-5-Preview",
    ],
  );
  for (const model of SEED_MODELS) {
    assert.equal(model.compat?.supportsDeveloperRole, false);
    assert.equal(model.reasoning, true);
    assert.deepEqual(model.input, ["text", "image"]);
  }
});

test("Hy4、Hy4-free 与旧名 Hy4 preview 均命中正确能力表", () => {
  for (const id of ["Hy4", "Hy4-free", "hy4free", "Hy4 preview"]) {
    const model = toProviderModel({ id });
    assert.equal(model.contextWindow, 960000);
    assert.equal(model.maxTokens, 64000);
    assert.deepEqual(model.input, ["text", "image"]);
    assert.equal(model.thinkingLevelMap?.off, null);
    assert.equal(model.thinkingLevelMap?.high, "high");
    assert.equal(model.thinkingLevelMap?.low, null);
  }
});

test("可关闭思考的模型发送标准 none，-free 变体沿用基础模型能力", () => {
  const ds = toProviderModel({ id: "DeepSeek-V4.1-Flash-free" });
  assert.equal(ds.thinkingLevelMap?.off, "none");
  assert.equal(ds.thinkingLevelMap?.low, "low");
  assert.equal(ds.thinkingLevelMap?.high, "high");
  assert.equal(ds.thinkingLevelMap?.max, "max");
  assert.equal(ds.maxTokens, 128000);

  const glm = toProviderModel({ id: "GLM-5.3-Flash-free" });
  assert.equal(glm.thinkingLevelMap?.off, null);
  assert.equal(glm.maxTokens, 131072);
});

test("长度上限优先取网关目录，非法值退回能力表", () => {
  const fromGw = toProviderModel({ id: "GLM-5.3", context: 512000, max_output: 16384 });
  assert.equal(fromGw.contextWindow, 512000);
  assert.equal(fromGw.maxTokens, 16384);

  const invalid = toProviderModel({ id: "GLM-5.3", context: 0, max_output: -10 });
  assert.equal(invalid.contextWindow, 1000000);
  assert.equal(invalid.maxTokens, 64000);
});

test("目录去重忽略大小写与分隔符并保留首个显示名", () => {
  const models = modelsFromCatalog([
    { id: "Xiaomi MiMo-V2.6-Pro" },
    { id: "xiaomi-mimo-v2.6-pro" },
    { id: "Unknown-Welfare-free", context: 128000, max_output: 32000 },
  ]);
  assert.deepEqual(
    models.map((m) => m.id),
    ["Xiaomi MiMo-V2.6-Pro", "Unknown-Welfare-free"],
  );
  assert.equal(models[1].contextWindow, 128000);
  assert.equal(models[1].maxTokens, 32000);
  assert.equal(models[1].reasoning, true);
});

test("fetchCatalog 正常解析并在网络异常或非 200 时返回 null", async () => {
  const okFetch = (async (url: string | URL, init?: RequestInit) => {
    assert.equal(String(url), "https://api.pmtlab.cn/v1/models");
    assert.equal((init?.headers as Record<string, string>)?.authorization, "Bearer k-test");
    return new Response(
      JSON.stringify({ data: [{ id: "Hy4", context: 960000, max_output: 64000 }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  const list = await fetchCatalog("k-test", undefined, DEFAULT_BASE_URL, okFetch);
  assert.equal(list?.length, 1);
  assert.equal(list?.[0].id, "Hy4");

  const failFetch = (async () => new Response("err", { status: 503 })) as typeof fetch;
  assert.equal(await fetchCatalog("k-test", undefined, DEFAULT_BASE_URL, failFetch), null);
});

test("registerProvider 注册正确地址，refreshModels 按密钥缓存且并发去重", async () => {
  clearCatalogCache();
  let registeredId = "";
  let registeredConfig: any;
  sicauPmt({
    registerProvider(id: string, cfg: any) {
      registeredId = id;
      registeredConfig = cfg;
    },
  } as any);

  assert.equal(registeredId, PROVIDER_ID);
  assert.equal(registeredConfig.baseUrl, DEFAULT_BASE_URL);

  const origFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 20));
    return new Response(JSON.stringify({ data: [{ id: "GLM-5.3-Flash" }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  try {
    const ctx = {
      allowNetwork: true,
      force: false,
      credential: { type: "api_key", key: "k-1" },
      signal: new AbortController().signal,
    };
    const [a, b] = await Promise.all([
      registeredConfig.refreshModels(ctx),
      registeredConfig.refreshModels(ctx),
    ]);
    assert.equal(calls, 1);
    assert.deepEqual(a.map((m: any) => m.id), ["GLM-5.3-Flash"]);
    assert.deepEqual(b.map((m: any) => m.id), ["GLM-5.3-Flash"]);

    // 网关故障时保留上一次成功缓存，不退回内置表
    globalThis.fetch = (async () => new Response("down", { status: 502 })) as typeof fetch;
    const kept = await registeredConfig.refreshModels({ ...ctx, force: true });
    assert.deepEqual(kept.map((m: any) => m.id), ["GLM-5.3-Flash"]);
  } finally {
    globalThis.fetch = origFetch;
    clearCatalogCache();
  }
});
