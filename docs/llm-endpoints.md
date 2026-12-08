# Model endpoints

Pennyloom talks to one OpenAI-compatible chat completions endpoint for its three AI tasks (parser author, categoriser, rule compiler). [OpenRouter](https://openrouter.ai) is the default. Any server that implements `POST {base}/chat/completions` (and, for the model picker, `GET {base}/models`) can replace it, including a local one, so no transaction text has to leave your machine.

Nothing changes unless you set an endpoint: with no base URL configured, requests go to `https://openrouter.ai/api/v1` exactly as before.

## Configure

**Settings → Model endpoint → Base URL**, or the environment:

| variable | meaning |
| --- | --- |
| `LLM_BASE_URL` | Base URL used when Settings leaves it empty, e.g. `http://localhost:11434/v1`. |
| `LLM_API_KEY` | Key for a custom endpoint, used when Settings has no key. Optional. |
| `OPENROUTER_API_KEY` | Key for OpenRouter. Only ever sent to OpenRouter, never to a custom endpoint. |

Resolution order: the base URL in Settings, then `LLM_BASE_URL`, then OpenRouter. An invalid value in either place is ignored rather than used.

The base URL is the part before `/chat/completions`. Rules:

- `http://` or `https://` only. `file:`, `ftp:`, `gopher:` and every other scheme is refused.
- No credentials in the URL (`http://user:pass@host`); use the API key field, which is never shown back.
- No `?query` or `#fragment`, at most 300 characters.
- Loopback and LAN hosts (`localhost`, `127.0.0.1`, `192.168.x.x`, `[::1]`) are allowed on purpose: you are configuring your own server, behind the app sign-in.

An invalid URL is rejected with a message saying why (`422` from `PATCH /api/settings`).

Changing the endpoint to a different server (scheme, host or port) **clears the stored API key**, unless you send a new key in the same request, so a key issued for one provider is never replayed to another. Requests never follow redirects, for the same reason.

## API key

OpenRouter needs a key. A custom endpoint does not: without a key, Pennyloom sends no `Authorization` header at all, and the AI buttons are enabled. If your server does want a key (vLLM `--api-key`, a gateway), enter it in Settings or set `LLM_API_KEY`.

## What differs from OpenRouter

- No OpenRouter attribution headers (`HTTP-Referer`, `X-OpenRouter-Title`) and no `usage: { include: true }` extension are sent.
- `response_format: { type: "json_object" }` is sent first. If the server rejects it with a 4xx that mentions `response_format` (LM Studio does for `json_object`), the call is retried once without it; the system prompt already asks for one bare JSON object, and the reply is still zod-validated and repaired once like any other.
- Local servers report token counts but no price. The model list shows **Pricing unknown**, and calls are logged in `llm_calls` with `cost_usd` left `NULL` (unknown, not zero).
- Model ids are whatever the server serves, e.g. `llama3.1:8b` on Ollama. Set them per task in Settings.

## Ollama

```bash
ollama pull llama3.1:8b
ollama serve                         # listens on http://localhost:11434
```

Base URL `http://localhost:11434/v1`, no key, models `llama3.1:8b` (or any model you pulled). Ollama supports JSON mode, so no fallback is needed. Larger models categorise noticeably better than 1-3B ones; batches of 20 transactions need a context of a few thousand tokens.

## LM Studio

Load a model, then start the server from the Developer tab (or `lms server start`). Base URL `http://localhost:1234/v1`, no key, and the model id shown in LM Studio. LM Studio rejects `json_object` mode; Pennyloom detects that and retries without it.

## Others

llama.cpp (`llama-server`, `http://localhost:8080/v1`), vLLM (`http://host:8000/v1`), LocalAI and hosted OpenAI-compatible gateways work the same way. If Pennyloom runs in a container and the model server on the host, `localhost` means the container: use the host's address instead.

## Privacy

With a local endpoint, the data described in [threat-model.md](threat-model.md#trust-boundaries-and-data-flows) goes to that server only. With OpenRouter it goes to OpenRouter and the upstream provider of the model you picked.
