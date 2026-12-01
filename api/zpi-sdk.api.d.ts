// ==== catalog-HASH.d.ts ====
import { b as RequestOptions } from './types-HASH.js';

interface SchemaField {
    name: string;
    type: string;
    required: boolean;
    description?: string;
    default?: unknown;
    example?: unknown;
    enumValues?: unknown[];
    in?: string;
}
interface EndpointSchema {
    fields: SchemaField[];
}
/** A scraper as listed in the catalog. Its id prefix is `${category}:${slug}`. */
interface CatalogItem {
    id: string;
    slug: string;
    category: string;
    displayName: string;
    description: string | null;
    tags: string[];
    iconUrl: string | null;
    endpointCount: number;
    totalRequests: number;
    maxCacheTtl: number;
    minPlan: string | null;
    hasBulk: boolean;
    hasGatedEndpoint: boolean;
}
interface CatalogPage {
    items: CatalogItem[];
    nextCursor: string | null;
    total: number;
}
interface ScraperEndpoint {
    id: string;
    slug: string;
    displayName: string | null;
    description: string | null;
    method: string;
    paramsSchema: unknown;
    cacheTtl: number | null;
    pathTemplate: string | null;
    exampleResponse: unknown;
    requestCount: number | null;
    lastRequestAt: string | null;
    enabled: boolean;
    minPlan: string | null;
    bulkEnabled: boolean;
}
interface ScraperDetail {
    id: string;
    slug: string;
    category: string;
    displayName: string;
    description: string | null;
    tags: string[];
    iconUrl: string | null;
    iconUrlPng: string | null;
    enabled: boolean;
    minPlan: string | null;
    createdAt?: string;
    updatedAt?: string;
    endpoints: ScraperEndpoint[];
}
interface Category {
    slug: string;
    displayName: string;
    iconUrl: string | null;
    color: string | null;
    description: string | null;
}
interface ScraperStats {
    /** Lifetime calls across the scraper's endpoints. */
    requests: number;
    /** Percent of calls in the last 30 days that succeeded. */
    successRate: number;
}
interface CatalogListOptions extends RequestOptions {
    /** Search text (names, descriptions, endpoints). */
    q?: string;
    /** Category slug, e.g. `"social"`. */
    category?: string;
    /** Page size. */
    limit?: number;
    /** `nextCursor` from the previous page. */
    cursor?: string;
}
interface Catalog {
    /**
     * One page of scrapers.
     * @example const { items, nextCursor } = await zpi.catalog.list({ q: "instagram" });
     */
    list(options?: CatalogListOptions): Promise<CatalogPage>;
    /**
     * Every matching scraper, fetching pages as you go.
     * @example for await (const s of zpi.catalog.all({ category: "social" })) console.log(`${s.category}:${s.slug}`);
     */
    all(options?: Omit<CatalogListOptions, "cursor">): AsyncIterable<CatalogItem>;
    /**
     * A scraper with all its endpoints. Accepts `"social:instagram"` or any endpoint id of it.
     * @example const { endpoints } = await zpi.catalog.get("social:instagram");
     */
    get(source: string, options?: RequestOptions): Promise<ScraperDetail>;
    /**
     * The params an endpoint takes.
     * @example const { fields } = await zpi.catalog.schema("social:instagram/profile");
     */
    schema(id: string, options?: RequestOptions): Promise<EndpointSchema>;
    /** All categories. */
    categories(options?: RequestOptions): Promise<Category[]>;
    /** Call count and 30-day success rate of a scraper. */
    stats(source: string, options?: RequestOptions): Promise<ScraperStats>;
}

export type { Catalog as C, EndpointSchema as E, SchemaField as S, CatalogItem as a, CatalogListOptions as b, CatalogPage as c, Category as d, ScraperDetail as e, ScraperEndpoint as f, ScraperStats as g };

// ==== codegen.d.ts ====
import { E as EndpointSchema, S as SchemaField } from './catalog-HASH.js';
import './types-HASH.js';

interface EmitEndpoint {
    /** "category:scraper/endpoint" */
    id: string;
    schema: EndpointSchema;
}
declare function mapFieldType(field: SchemaField): string;
declare function emitParams(fields: SchemaField[]): string;
declare function emitTypes(endpoints: EmitEndpoint[], opts: {
    baseURL: string;
    command: string;
}): string;

/** Endpoint ids found, grouped by source: "social:instagram" → {"profile", …}. */
type ScanHits = Map<string, Set<string>>;
declare function scanText(text: string, hits?: ScanHits): ScanHits;
declare function scanSource(dir: string): ScanHits;

declare const DEFAULT_OUT = "./zpi.d.ts";
interface GenerateOptions {
    /** Where to write the declaration file. Default `./zpi.d.ts`. */
    out?: string;
    /** Directory to scan for the endpoint ids your code calls. Default `"."`. Ignored with `all`. */
    scan?: string;
    /** Emit the whole catalog instead of what the code calls. */
    all?: boolean;
    /** Keep only scrapers whose `category:slug` contains this text. */
    filter?: string;
    /** API origin. Default `ZPI_BASE_URL`, else `https://api.zapi.ink`. */
    baseURL?: string;
    fetch?: (input: string, init: RequestInit) => Promise<Response>;
    /** Called for each non-fatal problem (an endpoint whose schema could not be read). */
    onWarning?: (message: string) => void;
}
interface GenerateResult {
    written: string;
    scrapers: number;
    endpoints: number;
    /** Ids found in the code that the catalog does not know (typos, removed endpoints). */
    unknown: string[];
}
/**
 * Write a declaration file that types `zpi.run()` for the endpoints you use.
 * @example await generate({ scan: "src", out: "src/zpi.d.ts" });
 */
declare function generate(options?: GenerateOptions): Promise<GenerateResult>;

export { DEFAULT_OUT, type EmitEndpoint, type GenerateOptions, type GenerateResult, type ScanHits, emitParams, emitTypes, generate, mapFieldType, scanSource, scanText };

// ==== config-HASH.d.ts ====
interface ZpiOptions {
    /** Your API key (`zpi_…`). Defaults to the `ZPI_API_KEY` environment variable. */
    apiKey?: string;
    /**
     * API origin. Defaults to `ZPI_BASE_URL`, else `https://api.zapi.ink`.
     * Point it at your own proxy to keep the key off the browser; the key is then optional.
     */
    baseURL?: string;
    /** Per-request timeout in ms. Default `180000`, above the longest server-side run. */
    timeout?: number;
    /** Automatic retries for transient failures (network, 502/503/504, short rate limits). Default `2`. */
    maxRetries?: number;
    /** Headers sent with every request. */
    headers?: Record<string, string>;
    /** A custom `fetch` (tests, proxies, instrumentation). Defaults to the global `fetch`. */
    fetch?: (input: string, init: RequestInit) => Promise<Response>;
    /**
     * Log each request and response (the key is never printed). `true` logs to the
     * console; pass a function to send the lines elsewhere. Defaults to `ZPI_DEBUG`.
     */
    debug?: boolean | ((line: string) => void);
}
interface Config {
    apiKey?: string;
    baseURL: string;
    timeout: number;
    maxRetries: number;
    headers: Record<string, string>;
    fetch: (input: string, init: RequestInit) => Promise<Response>;
    log?: (line: string) => void;
}

export type { Config as C, ZpiOptions as Z };

// ==== errors-HASH.d.ts ====
/**
 * Stable machine-readable reason. The named ones are what the API sends today;
 * the `string` tail keeps a newer server code from being a type error.
 */
type ZpiErrorCode = "missing_api_key" | "unauthorized" | "forbidden" | "plan_upgrade_required" | "bulk_not_enabled" | "rate_limited" | "quota_exceeded" | "error_budget_exhausted" | "invalid_params" | "invalid_ttl" | "bulk_cap_exceeded" | "idempotency_key_reuse" | "not_found" | "scraper_error" | "client_error" | "disabled" | "unavailable" | "module_not_registered" | "method_not_allowed" | "server_error" | "network_error" | "timeout" | "aborted" | (string & {});
interface ZpiErrorInit {
    code: ZpiErrorCode;
    message: string;
    status?: number;
    raw?: unknown;
    requestId?: string;
    retryable?: boolean;
    retryAfter?: number;
    cause?: unknown;
}
/** Base class of every error the SDK throws. */
declare class ZpiError extends Error {
    name: string;
    /** Stable reason, e.g. `"rate_limited"`, `"quota_exceeded"`, `"not_found"`. */
    readonly code: ZpiErrorCode;
    /** HTTP status, or `0` when no response arrived (network, timeout, abort). */
    readonly status: number;
    /** `true` when trying the same call again later can succeed. */
    readonly retryable: boolean;
    /** Seconds the server asked you to wait before retrying, when it said. */
    readonly retryAfter?: number;
    /** Matches the request in your dashboard logs. Quote it when reporting a problem. */
    readonly requestId?: string;
    /** The parsed response body, untouched. */
    readonly raw: unknown;
    constructor(init: ZpiErrorInit);
}
/** 401, or a 403 that is about the key itself: missing, invalid, disabled, IP not allowed. */
declare class ZpiAuthError extends ZpiError {
    name: string;
}
/** Your plan does not include this: upgrade to use it. */
declare class ZpiPlanError extends ZpiError {
    name: string;
    /** The lowest plan that unlocks the call, e.g. `"pro"`. */
    readonly requiredPlan?: string;
    /** Where to upgrade. */
    readonly upgradeUrl?: string;
    constructor(init: ZpiErrorInit, extra?: {
        requiredPlan?: string;
        upgradeUrl?: string;
    });
}
/**
 * 429. `code` tells the two apart:
 * - `rate_limited`: too many calls this minute. Wait `retryAfter` seconds.
 * - `quota_exceeded` / `error_budget_exhausted`: the month is spent. Top up or wait for the reset.
 */
declare class ZpiRateLimitError extends ZpiError {
    name: string;
    readonly limit?: number;
    readonly used?: number;
    /** `"minute"` or `"month"`. */
    readonly window?: string;
    /** What `limit`/`used` count: `"zap"` or `"request"`. */
    readonly unit?: string;
    /** The Zap price of the refused call, when Zap is on. */
    readonly zapCost?: number;
    /** Items a refused bulk submission asked for. */
    readonly requested?: number;
    constructor(init: ZpiErrorInit, extra?: {
        limit?: number;
        used?: number;
        window?: string;
        unit?: string;
        zapCost?: number;
        requested?: number;
    });
}
interface ValidationIssue {
    path?: string;
    message?: string;
}
/** The input was rejected: fix the params (or the bulk batch) and call again. */
declare class ZpiValidationError extends ZpiError {
    name: string;
    /** Per-field problems, e.g. `[{ path: "username", message: "Required" }]`. */
    readonly issues: ValidationIssue[];
    /** Max items per bulk batch on your plan (`bulk_cap_exceeded`). */
    readonly cap?: number;
    /** Items you sent (`bulk_cap_exceeded`). */
    readonly submitted?: number;
    constructor(init: ZpiErrorInit, extra?: {
        issues?: ValidationIssue[];
        cap?: number;
        submitted?: number;
    });
}
/** No such scraper, endpoint, or bulk job. Browse ids with `zpi.catalog`. */
declare class ZpiNotFoundError extends ZpiError {
    name: string;
}
/** The scraper ran but its upstream source failed. Often transient. */
declare class ZpiScraperError extends ZpiError {
    name: string;
    /** `"category:scraper:endpoint"` that failed. */
    readonly project?: string;
    /** Extra detail the scraper reported. */
    readonly context?: unknown;
    constructor(init: ZpiErrorInit, extra?: {
        project?: string;
        context?: unknown;
    });
}
/** Something on Zapi's side: disabled endpoint, outage, unexpected 5xx. */
declare class ZpiServiceError extends ZpiError {
    name: string;
}
/** No response: the network failed (`network_error`) or you aborted (`aborted`). */
declare class ZpiConnectionError extends ZpiError {
    name: string;
}
/** The request outlived its `timeout`. Not retried: the call may still be running and billed. */
declare class ZpiTimeoutError extends ZpiConnectionError {
    name: string;
}

export { type ValidationIssue as V, ZpiAuthError as Z, ZpiConnectionError as a, ZpiError as b, type ZpiErrorCode as c, ZpiNotFoundError as d, ZpiPlanError as e, ZpiRateLimitError as f, ZpiScraperError as g, ZpiServiceError as h, ZpiTimeoutError as i, ZpiValidationError as j };

// ==== index.d.ts ====
import { C as Config, Z as ZpiOptions } from './config-HASH.js';
import { E as EndpointId, P as Params, a as ParamsOf, R as ResultOf, b as RequestOptions, A as ArgsOf, c as RunOptions } from './types-HASH.js';
export { d as Endpoints } from './types-HASH.js';
import { C as Catalog } from './catalog-HASH.js';
export { a as CatalogItem, b as CatalogListOptions, c as CatalogPage, d as Category, E as EndpointSchema, S as SchemaField, e as ScraperDetail, f as ScraperEndpoint, g as ScraperStats } from './catalog-HASH.js';
export { V as ValidationIssue, Z as ZpiAuthError, a as ZpiConnectionError, b as ZpiError, c as ZpiErrorCode, d as ZpiNotFoundError, e as ZpiPlanError, f as ZpiRateLimitError, g as ZpiScraperError, h as ZpiServiceError, i as ZpiTimeoutError, j as ZpiValidationError } from './errors-HASH.js';

type CacheStatus = "HIT" | "MISS" | "STALE" | "BYPASS" | "SKIP" | "COALESCED" | "SKIP-STREAM" | (string & {});
interface RateWindow {
    limit?: number;
    remaining?: number;
}
/** Everything a call's response tells you beyond its data. */
interface ResponseMeta {
    /** HTTP status. */
    status: number;
    /** Matches the request in your dashboard logs. */
    requestId?: string;
    /** Whether the result came from Zapi's cache. */
    cache?: CacheStatus;
    /** Seconds since a cached result was fetched. */
    age?: number;
    /** The endpoint's cache lifetime in seconds. */
    cacheTtl?: number;
    /** The max-age your `ttl` option was granted after clamping. */
    maxAge?: number;
    /** Present once Zap is on for your account. */
    zap?: {
        cost?: number;
        remaining?: number;
    };
    rateLimit: {
        minute: RateWindow;
        month: RateWindow;
    };
    /** `true` when your paid plan lapsed and free limits apply. */
    planExpired: boolean;
    /** Server-side handling time in ms (the number your dashboard shows). */
    responseTime?: number;
    /** `"category:scraper:endpoint"` that answered (scraper calls only). */
    project?: string;
    /** Server timestamp from the envelope. */
    timestamp?: string;
    /** All response headers, for anything not lifted above. */
    headers: Headers;
}

/**
 * What `zpi.run()` returns: await it for the data, or call `.withMeta()` for the
 * data plus the response metadata (cache status, Zap cost, quota left, request id).
 * The request runs once either way.
 */
declare class ZpiPromise<T> implements PromiseLike<T> {
    #private;
    constructor(result: Promise<{
        data: T;
        meta: ResponseMeta;
    }>);
    /**
     * @example
     * const { data, meta } = await zpi.run("social:instagram/profile", { username }).withMeta();
     * console.log(meta.cache, meta.zap?.cost, meta.requestId);
     */
    withMeta(): Promise<{
        data: T;
        meta: ResponseMeta;
    }>;
    then<A = T, B = never>(onfulfilled?: ((value: T) => A | PromiseLike<A>) | null, onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null): Promise<A | B>;
    catch<B = never>(onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null): Promise<T | B>;
    finally(onfinally?: (() => void) | null): Promise<T>;
    get [Symbol.toStringTag](): string;
}

interface Account {
    /** The tier in force right now (a lapsed paid plan reads as `"free"`). Gate on this. */
    tier: string;
    /** The tier last purchased. Display only. */
    purchasedTier: string;
    planStatus: "free" | "active" | "expired";
    planExpiresAt: string | null;
    /** The calling key's label. The secret is never returned. */
    apiKey: {
        name: string;
        keyPrefix: string;
        enabled: boolean;
    };
}
interface Usage {
    quota: {
        tier: string;
        /** What `used`/`limit` count. */
        unit: "zap" | "request";
        used: number;
        limit: number;
        remaining: number;
        /** When the monthly window resets (ISO). */
        resetAt: string;
    };
    rateLimit: {
        perMinute: {
            used: number;
            limit: number;
            remaining: number;
        };
    };
    /** Totals over your log retention, and the last 24 hours. */
    summary: {
        totalRequests: number;
        requests24h: number;
        errors24h: number;
        successRate24h: number;
    };
}

type BulkJobStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
type BulkItemStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";
/** One input: the endpoint's params, or a URL string as shorthand for `{ url }`. */
type BulkInput<P = Params> = P | string;
interface BulkItem<T = any> {
    /** The params this item ran with. */
    params: Params | null;
    /** Display key the server derived (url, id, q, username…). */
    url: string | null;
    status: BulkItemStatus;
    data: T | null;
    error: unknown;
    latencyMs: number | null;
}
interface BulkJob<T = any> {
    id: string;
    status: BulkJobStatus;
    total: number;
    succeeded: number;
    failed: number;
    scraper?: string;
    endpoint?: string;
    createdAt?: string;
    startedAt?: string | null;
    completedAt?: string | null;
    /** Zap price per item and the batch's ceiling (each item is charged like a call). */
    zap?: {
        perItem: number;
        estimate: number;
    };
    items: BulkItem<T>[];
}
interface BulkSubmitOptions extends RequestOptions {
    /** Reused across retries so a retry never creates a second job. Generated when omitted. */
    idempotencyKey?: string;
}
interface BulkWaitOptions {
    signal?: AbortSignal;
    /** Give up waiting after this many ms (the job keeps running server-side). */
    timeout?: number;
    /** First poll delay in ms; later polls back off to 5s. Default `1000`. */
    pollInterval?: number;
    /** Called after every poll. */
    onProgress?: (job: BulkJob) => void;
}
interface BulkRunOptions extends BulkWaitOptions {
    idempotencyKey?: string;
    headers?: Record<string, string>;
}
/** A submitted job. `wait()` for the result, or `get()` its current state. */
interface BulkSubmission<T = any> {
    id: string;
    status: BulkJobStatus;
    total: number;
    /** Upper bound of what the batch costs, when the server says. */
    quota?: {
        unit: string;
        perItem: number;
        estimate: number;
    };
    wait(options?: BulkWaitOptions): Promise<BulkJob<T>>;
    get(options?: RequestOptions): Promise<BulkJob<T>>;
}
interface Bulk {
    /**
     * Submit a batch and wait for it to finish. Resolves with the final job, also
     * when it ended `FAILED`; per-item outcomes are in `items`.
     *
     * @example
     * const job = await zpi.bulk.run("social:instagram/profile", [{ username: "a" }, { username: "b" }], {
     *   onProgress: (j) => console.log(`${j.succeeded + j.failed}/${j.total}`),
     * });
     * for (const item of job.items) console.log(item.status, item.data ?? item.error);
     */
    run<Id extends EndpointId>(id: Id, items: BulkInput<ParamsOf<Id>>[], options?: BulkRunOptions): Promise<BulkJob<ResultOf<Id>>>;
    /** Submit a batch without waiting. An `Idempotency-Key` makes retries safe. */
    submit<Id extends EndpointId>(id: Id, items: BulkInput<ParamsOf<Id>>[], options?: BulkSubmitOptions): Promise<BulkSubmission<ResultOf<Id>>>;
    /** Read a job's current state, including per-item results. */
    get(jobId: string, options?: RequestOptions): Promise<BulkJob>;
}

interface SendOptions {
    method: "GET" | "POST" | "DELETE";
    /** Path under the base URL (`/v1/...`). */
    path: string;
    query?: Record<string, unknown>;
    /** The request body: FormData as-is, anything else JSON-encoded. */
    body?: unknown;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    timeout?: number;
    /** Retry transient failures. Default `true`. */
    retry?: boolean;
    accept?: string;
}

/** One piece of a streamed response. */
interface StreamChunk {
    /** The chunk's text: an SSE event's data, one NDJSON line, or a run of plain text. */
    data: string;
    /** The SSE event name, when the server named one. */
    event?: string;
    /** The SSE event id, when the server sent one. */
    id?: string;
    /** Parse `data` as JSON. */
    json<T = any>(): T;
}
/**
 * The result of `zpi.stream()`. Iterate it once with `for await`, or collect it
 * with `.text()`. Nothing is sent until you start reading.
 */
declare class ZpiStream implements AsyncIterable<StreamChunk> {
    #private;
    constructor(config: Config, request: SendOptions);
    /** Read the whole stream and join every chunk's `data`. */
    text(): Promise<string>;
    [Symbol.asyncIterator](): AsyncGenerator<StreamChunk>;
}

/**
 * The Zapi client.
 *
 * @example
 * import { Zpi } from "zpi-sdk";
 *
 * const zpi = new Zpi(); // reads ZPI_API_KEY
 * const profile = await zpi.run("social:instagram/profile", { username: "instagram" });
 */
declare class Zpi {
    #private;
    /** Browse scrapers, endpoints and their params. Public, no quota used. */
    readonly catalog: Catalog;
    /** Run one endpoint over many inputs as a server-side job. */
    readonly bulk: Bulk;
    constructor(options?: ZpiOptions);
    /**
     * Call an endpoint and get its data.
     *
     * @param id `"category:scraper/endpoint"`, as shown in the catalog.
     * @param params The endpoint's params. Path params (`resolve/:url`) go here too, and
     *   a `Blob`/`File` value uploads it (the request becomes multipart).
     *
     * @example
     * const profile = await zpi.run("social:instagram/profile", { username: "instagram" });
     *
     * // With response metadata:
     * const { data, meta } = await zpi.run("social:instagram/profile", { username }).withMeta();
     */
    run<Id extends EndpointId>(id: Id, ...args: ArgsOf<Id, RunOptions>): ZpiPromise<ResultOf<Id>>;
    /**
     * Call an endpoint and read its response as it arrives. Sends `stream: true`
     * (unless you set `stream` yourself); endpoints without that param ignore it.
     *
     * @example
     * const messages = [{ role: "user", content: "Hello" }];
     * for await (const chunk of zpi.stream("ai:copilot/chat", { messages })) {
     *   console.log(chunk.data);
     * }
     */
    stream<Id extends EndpointId>(id: Id, ...args: ArgsOf<Id, RequestOptions>): ZpiStream;
    /**
     * Your plan and the calling key's label. Free; works even when your quota is spent.
     * @example const { tier, planStatus } = await zpi.account();
     */
    account(options?: RequestOptions): Promise<Account>;
    /**
     * Quota used and left this month, the per-minute window, and a 24h summary.
     * Free; works even when your quota is spent.
     * @example const { quota } = await zpi.usage(); console.log(`${quota.remaining} ${quota.unit} left`);
     */
    usage(options?: RequestOptions): Promise<Usage>;
    toJSON(): Record<string, never>;
}

declare const VERSION = "<version>";

export { type Account, ArgsOf, type Bulk, type BulkInput, type BulkItem, type BulkItemStatus, type BulkJob, type BulkJobStatus, type BulkRunOptions, type BulkSubmission, type BulkSubmitOptions, type BulkWaitOptions, type CacheStatus, Catalog, EndpointId, Params, ParamsOf, type RateWindow, RequestOptions, type ResponseMeta, ResultOf, RunOptions, type StreamChunk, type Usage, VERSION, Zpi, ZpiOptions, ZpiPromise, ZpiStream };

// ==== mcp.d.ts ====
import { Z as ZpiOptions } from './config-HASH.js';
import { b as ZpiError } from './errors-HASH.js';
import { b as RequestOptions } from './types-HASH.js';

/** MCP protocol version this client speaks. */
declare const PROTOCOL_VERSION = "2025-06-18";
interface McpTool {
    name: string;
    description?: string;
    inputSchema?: unknown;
    annotations?: Record<string, unknown>;
}
interface McpToolResult {
    content: Array<{
        type: string;
        text?: string;
        [key: string]: unknown;
    }>;
    structuredContent?: unknown;
    /** `true` when the tool reports a failure (e.g. a scraper error). */
    isError?: boolean;
}
interface McpClient {
    /** Every tool the server offers. */
    listTools(options?: RequestOptions): Promise<McpTool[]>;
    /**
     * Call a tool by name.
     * @example const out = await mcp.callTool("search_scrapers", { query: "instagram" });
     */
    callTool(name: string, args?: Record<string, unknown>, options?: RequestOptions): Promise<McpToolResult>;
}
/** The server answered with a JSON-RPC error. */
declare class ZpiMcpError extends ZpiError {
    name: string;
    /** The JSON-RPC error code, e.g. `-32602`. */
    readonly rpcCode?: number;
    readonly data?: unknown;
    constructor(message: string, rpcCode: number | undefined, data: unknown, raw: unknown);
}
/**
 * @example
 * import { createMcpClient } from "zpi-sdk/mcp";
 *
 * const mcp = createMcpClient(); // reads ZPI_API_KEY
 * const tools = await mcp.listTools();
 */
declare function createMcpClient(options?: ZpiOptions): McpClient;

export { type McpClient, type McpTool, type McpToolResult, PROTOCOL_VERSION, ZpiMcpError, createMcpClient };

// ==== types-HASH.d.ts ====
/** Params for a call: a plain object, merged into the scraper's input. */
type Params = Record<string, unknown>;
/**
 * Typed endpoints. Empty by default; `npx zpi types` fills it in for the
 * endpoints your code calls, which turns on id autocomplete and param checking:
 *
 * ```ts
 * declare module "zpi-sdk" {
 *   interface Endpoints {
 *     "social:instagram/profile": { params: { username: string } };
 *   }
 * }
 * ```
 *
 * Results stay `any` (a scraper's response is the upstream site's shape and can
 * drift). Add `result: YourType` to an entry to type it.
 */
interface Endpoints {
}
/** An endpoint id, `"category:scraper/endpoint"`. Autocompletes once `Endpoints` is generated. */
type EndpointId = [keyof Endpoints] extends [never] ? string : (keyof Endpoints & string) | (string & {});
/** The params type of an endpoint: generated when known, a plain object otherwise. */
type ParamsOf<Id extends string> = Id extends keyof Endpoints ? Endpoints[Id] extends {
    params: infer P;
} ? P : Params : Params;
/** The result type of an endpoint: whatever you declared, `any` otherwise. */
type ResultOf<Id extends string> = Id extends keyof Endpoints ? Endpoints[Id] extends {
    result: infer R;
} ? R : any : any;
/** Params become a required argument only when the endpoint has required params. */
type ArgsOf<Id extends string, O> = {} extends ParamsOf<Id> ? [params?: ParamsOf<Id>, options?: O] : [params: ParamsOf<Id>, options?: O];
/** Options every call accepts. */
interface RequestOptions {
    /** Cancel the call. */
    signal?: AbortSignal;
    /** Override the client's timeout for this call, in ms. */
    timeout?: number;
    /** Extra headers for this call. */
    headers?: Record<string, string>;
}
interface RunOptions extends RequestOptions {
    /**
     * Max age in seconds you accept for a cached result. Can only ask for something
     * fresher than the endpoint's own cache, never staler; `0` always fetches fresh.
     * Paid plans only (the server clamps it to your plan's floor).
     */
    ttl?: number;
}

export type { ArgsOf as A, EndpointId as E, Params as P, ResultOf as R, ParamsOf as a, RequestOptions as b, RunOptions as c, Endpoints as d };

// ==== webhooks.d.ts ====
import { b as ZpiError } from './errors-HASH.js';

declare const WEBHOOK_EVENTS: readonly ["bulk.completed", "bulk.failed", "bulk.item", "key.created", "key.deleted", "key.disabled", "markets.alert", "quota.exceeded", "quota.warning", "request.error", "webhook.test"];
type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];
/** The `data` each event carries. */
interface WebhookEventData {
    "bulk.completed": {
        jobId: string;
        total: number;
        succeeded: number;
        failed: number;
    };
    "bulk.failed": {
        jobId: string;
        total?: number;
        succeeded?: number;
        failed?: number;
        reason?: string;
    };
    "bulk.item": {
        jobId: string;
        url: string;
        status: "succeeded" | "failed";
        error?: string;
    };
    "key.created": {
        id: string;
        name: string;
        keyPrefix: string;
    };
    "key.deleted": {
        id: string;
    };
    "key.disabled": {
        id: string;
    };
    "markets.alert": {
        instrument: string;
        metric: string;
        op: string;
        threshold: number;
        value: number;
        at: string;
    };
    "quota.exceeded": {
        scraperId: string;
        status: number;
    };
    "quota.warning": {
        kind: "zap";
        balance: number;
        threshold: number;
    } | {
        kind: "balance";
        balanceIdr: number;
        thresholdIdr: number;
    };
    "request.error": {
        scraperId: string;
        status: number;
        errorCode: string | null;
        latencyMs: number;
    };
    "webhook.test": {
        message: string;
        sentBy?: string;
    };
}
/** A verified delivery. Narrow on `event` to type `data`. */
type WebhookEvent = {
    [E in WebhookEventName]: {
        id: string;
        event: E;
        data: WebhookEventData[E];
        deliveredAt: string;
    };
}[WebhookEventName];
/** A delivery whose signature or payload did not check out. Answer it with a 4xx. */
declare class ZpiWebhookError extends ZpiError {
    name: string;
}
type Body = string | Uint8Array | ArrayBuffer;
/** What a delivery looks like when you hold the raw body yourself (Express, Fastify…). */
interface RawDelivery {
    /** The request body EXACTLY as received. Parsing and re-serializing changes the bytes and breaks the signature. */
    body: Body;
    /** The `X-Zpi-Signature` header. */
    signature: string | string[] | null | undefined;
}
interface VerifyWebhookOptions {
    /** Your webhook signing secret (dashboard → Webhook). */
    secret: string;
}
/**
 * `true` when `signature` is the HMAC of `body` under `secret`. Never throws.
 * Use `verifyWebhook` unless you only need the yes/no.
 */
declare function isValidWebhookSignature(delivery: RawDelivery & VerifyWebhookOptions): Promise<boolean>;
/**
 * Verify a delivery and return the parsed event. Throws `ZpiWebhookError` when the
 * signature is wrong or the payload is malformed; answer those with a 400.
 *
 * @example
 * // Next.js route handler, Hono, Bun.serve, Deno, Workers: pass the Request.
 * const event = await verifyWebhook(request, { secret: process.env.ZPI_WEBHOOK_SECRET! });
 * if (event.event === "bulk.completed") console.log(event.data.jobId);
 *
 * @example
 * // Express: use express.raw({ type: "application/json" }) on this route.
 * const event = await verifyWebhook(
 *   { body: req.body, signature: req.headers["x-zpi-signature"] },
 *   { secret: process.env.ZPI_WEBHOOK_SECRET! },
 * );
 */
declare function verifyWebhook(delivery: Request | RawDelivery, options: VerifyWebhookOptions): Promise<WebhookEvent>;

export { type RawDelivery, type VerifyWebhookOptions, WEBHOOK_EVENTS, type WebhookEvent, type WebhookEventData, type WebhookEventName, ZpiWebhookError, isValidWebhookSignature, verifyWebhook };
