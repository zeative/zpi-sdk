<div align="center">

<img alt="zpi-sdk" src="https://raw.githubusercontent.com/zeative/zpi-sdk/main/.github/assets/logo.png" width="80" height="80">

<h1>zpi-sdk</h1>

<p>The TypeScript SDK for <a href="https://zapi.ink">Zapi</a>: call any scraper with one line.<br>Zero dependencies. Node, Bun, Deno, browsers and edge.</p>

<a href="https://www.npmjs.com/package/zpi-sdk"><img src="https://img.shields.io/npm/v/zpi-sdk.svg" alt="npm"></a>
<a href="https://github.com/zeative/zpi-sdk/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT"></a>
<img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="zero dependencies">

[Docs](https://zapi.ink/docs) · [Catalog](https://zapi.ink/apis) · [Get an API key](https://zapi.ink/dashboard/keys) · [Migrating from 0.x](https://github.com/zeative/zpi-sdk/blob/main/MIGRATION.md)

</div>

## Quick start

```bash
npm i zpi-sdk
export ZPI_API_KEY=zpi_...
```

```ts
import { Zpi } from "zpi-sdk";

const zpi = new Zpi();

const profile = await zpi.run("social-media:instagram-scraper/profile", { username: "instagram" });
```

That is the whole API for most apps. Every endpoint has an id, `"category:scraper/endpoint"`, the same string as its URL (`/v1/social-media:instagram-scraper/profile`). Find ids in the [catalog](https://zapi.ink/apis) or from the terminal:

```bash
npx zpi search instagram
npx zpi schema social-media:instagram-scraper/profile
npx zpi run social-media:instagram-scraper/profile username=instagram
```

## Recipes

### Know what a call cost

```ts
const { data, meta } = await zpi.run("finance:goldprice/spot", { currency: "IDR" }).withMeta();

meta.cache;          // "HIT" | "MISS" | …
meta.zap;            // { cost: 2, remaining: 178 }
meta.rateLimit;      // { minute: { limit, remaining }, month: { limit, remaining } }
meta.requestId;      // matches the entry in your dashboard logs

const { quota } = await zpi.usage();   // free, works even when the quota is spent
console.log(`${quota.remaining} ${quota.unit} left until ${quota.resetAt}`);
```

### Stream

```ts
const messages = [{ role: "user", content: "Why is the sky blue?" }];

for await (const chunk of zpi.stream("ai:copilot/chat", { messages })) {
  console.log(chunk.event, chunk.data);   // SSE events, NDJSON lines or text, one shape
}

const all = await zpi.stream("ai:copilot/chat", { messages }).text();
```

`stream()` sends `stream: true` for you on endpoints that support it.

### Run many inputs at once (bulk)

```ts
const job = await zpi.bulk.run(
  "social-media:instagram-scraper/profile",
  [{ username: "instagram" }, { username: "zapi" }],
  { onProgress: (j) => console.log(`${j.succeeded + j.failed}/${j.total}`) },
);

for (const item of job.items) console.log(item.status, item.data ?? item.error);
```

### Upload a file

Pass a `File` or `Blob` as a param and the request goes out as multipart:

```ts
const image = new File([await readFile("photo.jpg")], "photo.jpg", { type: "image/jpeg" });
const result = await zpi.run("ai:nsfw-checker/check", { image });
```

### Verify webhooks

```ts
import { verifyWebhook } from "zpi-sdk/webhooks";

// Next.js route handler, Hono, Bun, Deno, Workers
export async function POST(request: Request) {
  const event = await verifyWebhook(request, { secret: process.env.ZPI_WEBHOOK_SECRET! });
  if (event.event === "bulk.completed") console.log(event.data.jobId, event.data.succeeded);
  return new Response("ok");
}
```

On Express, read the body raw (`express.raw({ type: "application/json" })`) and pass `{ body: req.body, signature: req.headers["x-zpi-signature"] }`.

### Typed params

```bash
npx zpi types    # scans your code for zpi.run("…") calls and writes zpi.d.ts
```

After that, ids autocomplete in your editor and params are checked:

```ts
await zpi.run("social-media:instagram-scraper/profile", {});
//                                                       ~~ Property 'username' is missing
```

Results stay `any` (a scraper's response is the upstream site's shape and can change). Annotate the variable, or add `result: YourType` to the entry in `zpi.d.ts`.

### Browse the catalog

```ts
const { items } = await zpi.catalog.list({ q: "instagram" });
const { endpoints } = await zpi.catalog.get("social-media:instagram-scraper");
const { fields } = await zpi.catalog.schema("social-media:instagram-scraper/profile");
for await (const scraper of zpi.catalog.all({ category: "social-media" })) console.log(scraper.slug);
```

### MCP

```ts
import { createMcpClient } from "zpi-sdk/mcp";

const mcp = createMcpClient();
const tools = await mcp.listTools();
const out = await mcp.callTool("search_scrapers", { query: "instagram" });
```

## Errors

Every failure is a `ZpiError` with a stable `code`, `status`, `retryable`, and the server's own `message`. Subclasses tell you what to do:

```ts
import { ZpiError, ZpiPlanError, ZpiRateLimitError } from "zpi-sdk";

try {
  await zpi.run("social-media:instagram-scraper/profile", { username: "instagram" });
} catch (e) {
  if (e instanceof ZpiRateLimitError && e.code === "rate_limited") await sleep(e.retryAfter! * 1000);
  else if (e instanceof ZpiPlanError) console.log(`Needs ${e.requiredPlan}: ${e.upgradeUrl}`);
  else if (e instanceof ZpiError) console.log(e.code, e.message, e.requestId);
  else throw e;
}
```

| Class | `code` | What to do |
| --- | --- | --- |
| `ZpiAuthError` | `missing_api_key`, `unauthorized`, `forbidden` | Check the key |
| `ZpiPlanError` | `plan_upgrade_required`, `bulk_not_enabled` | Upgrade (`requiredPlan`, `upgradeUrl`) |
| `ZpiRateLimitError` | `rate_limited` | Wait `retryAfter` seconds |
| | `quota_exceeded`, `error_budget_exhausted` | Top up Zap, or wait for the monthly reset |
| `ZpiValidationError` | `invalid_params`, `invalid_ttl`, `bulk_cap_exceeded`, `idempotency_key_reuse` | Fix the input (`issues`) |
| `ZpiNotFoundError` | `not_found` | Check the id (`npx zpi search`) |
| `ZpiScraperError` | `scraper_error`, `client_error` | The upstream source failed; often transient |
| `ZpiServiceError` | `disabled`, `unavailable`, `server_error`, … | Zapi's side; try later |
| `ZpiConnectionError` | `network_error`, `aborted` | Network, or you cancelled |
| `ZpiTimeoutError` | `timeout` | The call outlived `timeout` |

**Retries are automatic** for network errors, 502/503/504 and short rate limits (2 by default, with backoff). The SDK never waits more than 10 seconds for a retry: when the server asks for longer, you get the error at once with `retryAfter`. Timeouts are not retried, since the call may still be running and billed.

## Configuration

Everything is optional when `ZPI_API_KEY` is set.

```ts
const zpi = new Zpi({
  apiKey: "zpi_...",                  // default: ZPI_API_KEY
  baseURL: "https://api.zapi.ink",    // default: ZPI_BASE_URL, else api.zapi.ink
  timeout: 180_000,                   // ms per request; above the longest server-side run
  maxRetries: 2,
  headers: { "x-app": "my-app" },
  fetch: customFetch,                 // tests, proxies, instrumentation
  debug: true,                        // log every request (key never printed); or ZPI_DEBUG=1
});
```

Per call: `zpi.run(id, params, { ttl, timeout, signal, headers })`. `ttl` asks for a fresher cached result (paid plans).

**In the browser**, keep the key on a server: point `baseURL` at your own proxy that adds the `x-api-key` header, and leave `apiKey` out.

## Requirements

Node 20+, Bun, Deno (`npm:zpi-sdk`), modern browsers, Cloudflare Workers and other edge runtimes. ESM and CommonJS, with types for both.

## License

MIT © zaadevofc · [Issues](https://github.com/zeative/zpi-sdk/issues) · [Saweria](https://saweria.co/zaadevofc) · [Ko-fi](https://ko-fi.com/zaadevofc) · [Trakteer](https://trakteer.id/zaadevofc)
