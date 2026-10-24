# pi-provider-sicau-pmt

[Pi](https://pi.dev) provider for a self-hosted [qoder2api](https://github.com/shuishuipingan/qoder2api-hub) gateway. Adds the gateway's models to Pi with correct thinking-effort support, and asks for the API key through `/login` instead of hand-editing config files.

## Install

```bash
pi install npm:pi-provider-sicau-pmt
```

Then log in:

```
/login
```

Pick **SICAU-PMT**, paste your gateway API key. It is stored in `~/.pi/agent/auth.json` as an `api_key` credential for the `sicau-pmt` provider.

To try it without installing:

```bash
pi -e npm:pi-provider-sicau-pmt
```

## What it registers

| Model | Context | Thinking effort |
|---|---|---|
| DeepSeek-Flash | 1M | low / high / max, off |
| GLM-5.3-Flash | 1M | high / max |
| Qwen-3.8-Flash | 180K | low / medium / xhigh, off |

The gateway's `/v1/models` publishes no capability metadata, so context windows and effort tables are declared statically from Qoder's official catalog.

`compat.supportsDeveloperRole` is disabled on every model. Pi switches the system prompt to the `developer` role on any model with `reasoning: true`, and the upstream Qoder API validates message roles against a serde enum that accepts only `system`, `assistant`, `user` and `tool` — a `developer` message rejects the whole request.

## Point it at your own gateway

`BASE_URL` in `src/index.ts` is pinned to `https://api.hhy.homes/v1`. To use a different qoder2api deployment, fork this package, change `BASE_URL` and the model table, and install your fork.

## Requirements

- Pi 1.4.0 or newer.
- A qoder2api gateway that forwards `reasoning_effort` and reads `max_completion_tokens`. Gateways without that plumbing still work, but the thinking selector has no effect and the output limit falls back to the server default.

## License

MIT
