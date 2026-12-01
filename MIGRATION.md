# Migrating from 0.x to 1.0

1.0 is a clean break: there are no compatibility aliases. Most apps need four
edits: the import, the constructor, the `run()` calls, and error class names.
Lines marked `// 0.x` show the old code.

## 1. Client

```ts
import { ZpiClient } from "zpi-sdk";                              // 0.x
const client = new ZpiClient({ apiKey: process.env.ZPI_API_KEY! }); // 0.x

import { Zpi } from "zpi-sdk";
const zpi = new Zpi(); // reads ZPI_API_KEY
```

| 0.x option | 1.0 |
| --- | --- |
| `apiKey` (required) | `apiKey`, or the `ZPI_API_KEY` env var |
| `baseURL` (default `https://api.zpi.web.id`) | `baseURL`, or `ZPI_BASE_URL` (default `https://api.zapi.ink`) |
| `timeoutMs` (default 30000) | `timeout` (default 180000, above the longest server-side run) |
| `defaultHeaders` | `headers` |
| `maxRetries` | `maxRetries` (unchanged) |
| `baseRetryDelayMs`, `methodMemo` | removed |
| — | `debug` (or `ZPI_DEBUG=1`) logs every request |

## 2. `run()` takes one id

The scraper key and the endpoint are now one string, the same as the URL path.

```ts
await client.run("social:instagram", "profile", { username: "instagram" }); // 0.x
await zpi.run("social:instagram/profile", { username: "instagram" });
```

Run options:

| 0.x `RunOpts` | 1.0 |
| --- | --- |
| `ttl`, `signal`, `headers` | unchanged |
| `timeoutMs` | `timeout` |
| `method` | removed: the API accepts any call as POST |
| `pathRest` | removed: put path params in the params object, or in the id (`"x:y/resolve/abc"`) |
| `idempotencyKey` | removed from `run()` (the API only honours it on bulk submits) |

`client.useMethods(ZPI_METHODS)` and the `ZPI_METHODS` table are gone; nothing
needs to know an endpoint's HTTP method any more.

**On the wire**, calls are `POST` with a JSON body. Top-level numbers and
booleans are sent as strings, exactly as the 0.x query string carried them, so
endpoints validate them the same way. Arrays and objects now arrive as real JSON
instead of a JSON string inside a query parameter.

**New:** `.withMeta()` gives you the response metadata (cache status, Zap cost,
quota left, request id):

```ts
const { data, meta } = await zpi.run("social:instagram/profile", { username }).withMeta();
```

## 3. Streaming

Every chunk now has the same shape; no more `typeof ev === "string"`.

```ts
for await (const ev of client.stream("ai:copilot", "chat", { messages })) {      // 0.x
  console.log(typeof ev === "string" ? ev : ev.data);                             // 0.x
}                                                                                 // 0.x

for await (const chunk of zpi.stream("ai:copilot/chat", { messages })) {
  console.log(chunk.data); // also chunk.event, chunk.id, chunk.json()
}
```

`stream()` sends `stream: true` for you. NDJSON responses yield one chunk per line.

## 4. Bulk

```ts
const job = await client.bulk.submit("social:instagram", "profile", [{ params: { username: "a" } }]); // 0.x
const result = await job.wait();                                                                      // 0.x

const done = await zpi.bulk.run("social:instagram/profile", [{ username: "a" }, { username: "b" }]);
```

- Items are the params themselves (`{ username: "a" }`), or a URL string. The 0.x
  type suggested `{ params: { … } }`, which the API treated as a param named `params`.
- `bulk.status(id)` → `bulk.get(id)`; `job.jobId` → `job.id`.
- `bulk.run()` submits and waits in one call; `bulk.submit()` + `job.wait()` still exist.

## 5. Errors

Error mapping now matches what the API sends; in 0.x several fields were always
empty (`requiredPlan`, `upgradeUrl`, most `code`s). Every error has `code`,
`status`, `retryable`, `retryAfter` and `requestId`.

| 0.x | 1.0 |
| --- | --- |
| `ZpiPlanGateError`, `ZpiBulkNotEnabledError` | `ZpiPlanError` |
| `ZpiInvalidParamsError`, `ZpiBulkCapError`, `ZpiIdempotencyError` | `ZpiValidationError` (`issues`, `cap`, `submitted`) |
| `ZpiExecError` | `ZpiScraperError` (`project`, `context`) |
| `ZpiServerError`, `ZpiDisabledError`, `ZpiMethodNotAllowedError` | `ZpiServiceError` |
| `ZpiNetworkError`, `ZpiAbortError` | `ZpiConnectionError` (`code: "network_error" \| "aborted"`) |
| `ZpiTimeoutError` | `ZpiTimeoutError` (now a `ZpiConnectionError`) |
| `ZpiRateLimitError` | `ZpiRateLimitError`; check `code`: `rate_limited` vs `quota_exceeded` |
| `ZpiAuthError`, `ZpiNotFoundError`, `ZpiError` | unchanged |
| `ZpiWebhookVerifyError` | `ZpiWebhookError` (from `zpi-sdk/webhooks`) |
| `ZpiMcpError.code` (JSON-RPC number) | `ZpiMcpError.rpcCode`; `code` is `"mcp_error"` |
| `e.errors` (validation) | `e.issues` |

Retries changed for the better: a `rate_limited` answer that asks you to wait 60
seconds is thrown at once (0.x slept up to 2 minutes), and `quota_exceeded` is
never retried.

## 6. Webhooks

```ts
import { parseWebhook } from "zpi-sdk/webhooks";                                       // 0.x
const event = await parseWebhook(rawBody, { signature: req.headers["x-zpi-signature"], secret }); // 0.x

import { verifyWebhook } from "zpi-sdk/webhooks";
const event = await verifyWebhook(request, { secret });                          // a Request
const event2 = await verifyWebhook({ body: rawBody, signature: req.headers["x-zpi-signature"] }, { secret });
```

The 0.x boolean `verifyWebhook({ payload, signature, secret })` is now
`isValidWebhookSignature({ body, signature, secret })`. `event.data` is typed per event.

## 7. Typed params (codegen)

```bash
npx zpi codegen --scan .   # 0.x
npx zpi types              # 1.0: scans "." by default; --all for the whole catalog
```

Regenerate after upgrading: the generated interface is now `Endpoints`, keyed by
id (`"social:instagram/profile"`), instead of the nested `ScraperMap`. If you
declared `result` types by hand, move them:

```ts
declare module "zpi-sdk" {
  interface Endpoints {
    "temp-mail:mail-gw/create": { params: Record<string, unknown>; result: { address: string } };
  }
}
```

`--key` and `--infer` are gone (the catalog is public; `--infer` did nothing).

## 8. MCP

`createMcpClient()` reads `ZPI_API_KEY` like the client, has a timeout, and sends
the SDK's User-Agent. `callTool()` returns `{ content, structuredContent?, isError? }`.

## 9. New in 1.0

- `zpi.account()` and `zpi.usage()`: plan, key label, quota left. Free, and they
  work even when the quota is spent.
- File uploads: pass a `File`/`Blob` as a param.
- `zpi.catalog.all()` walks every page.
- `npx zpi run | search | schema` to try endpoints from the terminal.
