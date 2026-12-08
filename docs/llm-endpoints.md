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

## Cost estimates, usage and the monthly cap

**Before every model call** the app shows what it is about to do: endpoint, model, number of calls, estimated tokens and cost, and, with a cap set, this month's spend. Nothing is sent until you press the button in that dialog. The estimate is computed by the route itself (`dryRun: true` on `/api/suggest`, `/api/parsers/generate`, `/api/rules/compile`, `/api/rules/improve` and `/api/rules/propose`) from the exact requests it would send, so it covers every chunk of a categorisation batch and excludes rows your approved rules settle for free. When rules cover everything, no model is called and no dialog appears.

- **Tokens**: about four characters per token over every message, plus a few tokens of chat framing per message. Real tokenizers differ by model, typically within ±25% for English and more for Greek text.
- **Answer**: bounded by the request's `max_tokens`, so the cost is an upper bound for one attempt. If the answer fails validation, one repair retry can add a second call.
- **Price**: from the endpoint's model catalogue (`GET {base}/models`, cached for an hour). OpenRouter publishes prices; local servers do not, and models missing from the catalogue have unknown pricing. Unknown pricing shows tokens only, never a fake $0.
- **Logged cost**: OpenRouter reports the actual cost of each call. Otherwise the cost is computed from the reported tokens and catalogue prices when both are known, and left `NULL` (unknown) when not.

**Usage** (Settings → Model usage and spend cap, or `GET /api/usage`) sums `llm_calls` per task, for the current month and all time: calls, failures, tokens in and out, known cost, and how many calls had no known cost.

**Monthly spend cap** (Settings, `monthlySpendCapUsd`; empty means no cap). The month is the calendar month in UTC. Before every request, retries included, the app refuses the call with a clear message (HTTP 402, nothing sent, nothing logged) when this month's known spend has reached the cap, or when the call's estimated upper-bound cost would take it past the cap. The confirm dialog shows the same refusal before you try.

The cap applies to **known costs only**, a deliberate choice: calls with unknown pricing (a local endpoint, or a model without published prices) add nothing to the month and are never blocked for their own unknown cost. A cap cannot protect spend that cannot be measured; if you use a paid gateway without published prices, set limits at the gateway.

## Privacy

With a local endpoint, the data described in [threat-model.md](threat-model.md#trust-boundaries-and-data-flows) goes to that server only. With OpenRouter it goes to OpenRouter and the upstream provider of the model you picked.
