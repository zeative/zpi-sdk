// What a response says about itself, read from its headers (and the envelope).
import { num, obj, str } from "./util";

export type CacheStatus = "HIT" | "MISS" | "STALE" | "BYPASS" | "SKIP" | "COALESCED" | "SKIP-STREAM" | (string & {});

export interface RateWindow {
	limit?: number;
	remaining?: number;
}

/** Everything a call's response tells you beyond its data. */
export interface ResponseMeta {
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
	zap?: { cost?: number; remaining?: number };
	rateLimit: { minute: RateWindow; month: RateWindow };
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

export function readMeta(res: Response, body?: unknown): ResponseMeta {
	const h = res.headers;
	const n = (name: string) => num(h.get(name));
	const b = obj(body);
	const zapCost = n("x-zap-cost");
	const zapRemaining = n("x-zap-remaining");
	return {
		status: res.status,
		requestId: h.get("x-request-id") ?? undefined,
		cache: h.get("x-cache") ?? undefined,
		age: n("age"),
		cacheTtl: n("x-cache-ttl"),
		maxAge: n("x-cache-max-age"),
		zap: zapCost === undefined && zapRemaining === undefined ? undefined : { cost: zapCost, remaining: zapRemaining },
		rateLimit: {
			minute: { limit: n("x-ratelimit-limit-minute"), remaining: n("x-ratelimit-remaining-minute") },
			month: { limit: n("x-ratelimit-limit-month"), remaining: n("x-ratelimit-remaining-month") },
		},
		planExpired: h.get("x-plan-expired") === "true",
		responseTime: n("x-response-time"),
		project: str(b.project),
		timestamp: str(b.timestamp),
		headers: h,
	};
}
