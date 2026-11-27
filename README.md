# pi-sicau-pmt

[Pi](https://pi.dev) provider for the `oh-pmt-api` gateway (`https://api.pmtlab.cn/v1`, OpenAI-compatible). Adds the gateway's models to Pi with accurate context windows, output limits, multimodal inputs and thinking-effort tables, and prompts for the API key through `/login` instead of hand-editing config files.

## Install

```bash
pi install npm:pi-sicau-pmt
```

Then log in:

```
/login
```

Pick **SICAU-PMT** and paste your gateway API key. It is stored in `~/.pi/agent/auth.json` as an `api_key` credential for the `sicau-pmt` provider.

To try it without installing:

```bash
pi -e npm:pi-sicau-pmt
```

## What it registers

The model list comes from the gateway's `/v1/models` at startup, using the API key you logged in with. Two keys can see different subsets — the gateway filters the catalog by the member's model allowlist — so a model you cannot use simply does not appear. Models added to the gateway show up in Pi without updating this package.

| Model | Context | Output | Thinking effort | Image input |
|---|---|---|---|---|
| DeepSeek-V4.1-Flash | 1M | 128000 | low / high / max, off | yes |
| DeepSeek-V4-Pro | 1M | 128000 | high / xhigh / max, off | yes |
| GLM-5.3-Flash | 1M | 131072 | low / high / max | yes |
| GLM-5.3 | 1M | 64000 | low / high / max | yes |
| Kimi-K3.1-Pro | 1M | 32000 | low / high / max | yes |
| Kimi-K2.8-Preview | 1M | 64000 | low / high / max | yes |
| MiniMax-M3.1-Flash | 1M | 128000 | low / medium / high / xhigh / max | yes |
| Xiaomi MiMo-V2.6-Pro | 1M | 128000 | low / medium / high | yes |
| Hy4 | 960K | 64000 | high | yes |
| Step-5-Preview | 1M | 64000 | low / medium / high | yes |

The gateway also publishes `<model>-free` variants for welfare channels. Lookup strips the trailing `-free` and falls back to the base model's capability entry so both ids expose the same thinking effort levels and input modalities.

Free variants are **live**, not a fixed list: the gateway only publishes one while an upstream welfare account is serving that model, and withdraws it after health check failures. The per-key catalog cache TTL is therefore 1 minute (with concurrent request deduplication), and a shorter list from the gateway is treated as the new truth — only a failed request retains the previous cached catalog.

`compat.supportsDeveloperRole` is disabled on every model as a safeguard so system prompts always stay in the `system` role.

Model names come straight from the gateway: an id listed as `DeepSeek-V4.1-Flash` is registered with that exact name so the picker and the `Model Name:` footer always match. Context windows and output limits come from the gateway's `context` / `max_output` fields when present, falling back to `src/models.ts` otherwise.

A model missing from `src/models.ts` still appears and still thinks: the fallback registers it as a reasoning model with `low` / `medium` / `high` and conservative length limits.

## Point it at your own gateway

`DEFAULT_BASE_URL` in `src/index.ts` points to `https://api.pmtlab.cn/v1`. To target another `oh-pmt-api` deployment without forking, set `SICAU_PMT_BASE_URL`:

```bash
export SICAU_PMT_BASE_URL="https://your-gateway.example.com/v1"
```

## Tests

```bash
npm test
```

## Requirements

- Node.js 22.6.0 or newer.
- Pi 1.4.0 or newer (`ProviderConfig.refreshModels`).
- A gateway that forwards `reasoning_effort` and reads `max_completion_tokens`.

## License

MIT
