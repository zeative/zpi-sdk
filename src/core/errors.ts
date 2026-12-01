// Every failure the SDK raises is a ZpiError. Subclasses are grouped by what the
// caller should DO about it; `code` says exactly what happened. Web-standard only.
import { num, obj, str } from "./util";

/**
 * Stable machine-readable reason. The named ones are what the API sends today;
 * the `string` tail keeps a newer server code from being a type error.
 */
export type ZpiErrorCode =
	| "missing_api_key"
	| "unauthorized"
	| "forbidden"
	| "plan_upgrade_required"
	| "bulk_not_enabled"
	| "rate_limited"
	| "quota_exceeded"
	| "error_budget_exhausted"
	| "invalid_params"
	| "invalid_ttl"
	| "bulk_cap_exceeded"
	| "idempotency_key_reuse"
	| "not_found"
	| "scraper_error"
	| "client_error"
	| "disabled"
	| "unavailable"
	| "module_not_registered"
	| "method_not_allowed"
	| "server_error"
	| "network_error"
	| "timeout"
	| "aborted"
	| (string & {});

export interface ZpiErrorInit {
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
export class ZpiError extends Error {
	override name = "ZpiError";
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

	constructor(init: ZpiErrorInit) {
		super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
		this.code = init.code;
		this.status = init.status ?? 0;
		this.retryable = init.retryable ?? false;
		this.retryAfter = init.retryAfter;
		this.requestId = init.requestId;
		this.raw = init.raw;
	}
}

/** 401, or a 403 that is about the key itself: missing, invalid, disabled, IP not allowed. */
export class ZpiAuthError extends ZpiError {
	override name = "ZpiAuthError";
}

/** Your plan does not include this: upgrade to use it. */
export class ZpiPlanError extends ZpiError {
	override name = "ZpiPlanError";
	/** The lowest plan that unlocks the call, e.g. `"pro"`. */
	readonly requiredPlan?: string;
	/** Where to upgrade. */
	readonly upgradeUrl?: string;
	constructor(init: ZpiErrorInit, extra: { requiredPlan?: string; upgradeUrl?: string } = {}) {
		super(init);
		this.requiredPlan = extra.requiredPlan;
		this.upgradeUrl = extra.upgradeUrl;
	}
}

/**
 * 429. `code` tells the two apart:
 * - `rate_limited`: too many calls this minute. Wait `retryAfter` seconds.
 * - `quota_exceeded` / `error_budget_exhausted`: the month is spent. Top up or wait for the reset.
 */
export class ZpiRateLimitError extends ZpiError {
	override name = "ZpiRateLimitError";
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
	constructor(
		init: ZpiErrorInit,
		extra: { limit?: number; used?: number; window?: string; unit?: string; zapCost?: number; requested?: number } = {},
	) {
		super(init);
		this.limit = extra.limit;
		this.used = extra.used;
		this.window = extra.window;
		this.unit = extra.unit;
		this.zapCost = extra.zapCost;
		this.requested = extra.requested;
	}
}

export interface ValidationIssue {
	path?: string;
	message?: string;
}

/** The input was rejected: fix the params (or the bulk batch) and call again. */
export class ZpiValidationError extends ZpiError {
	override name = "ZpiValidationError";
	/** Per-field problems, e.g. `[{ path: "username", message: "Required" }]`. */
	readonly issues: ValidationIssue[];
	/** Max items per bulk batch on your plan (`bulk_cap_exceeded`). */
	readonly cap?: number;
	/** Items you sent (`bulk_cap_exceeded`). */
	readonly submitted?: number;
	constructor(init: ZpiErrorInit, extra: { issues?: ValidationIssue[]; cap?: number; submitted?: number } = {}) {
		super(init);
		this.issues = extra.issues ?? [];
		this.cap = extra.cap;
		this.submitted = extra.submitted;
	}
}

/** No such scraper, endpoint, or bulk job. Browse ids with `zpi.catalog`. */
export class ZpiNotFoundError extends ZpiError {
	override name = "ZpiNotFoundError";
}

/** The scraper ran but its upstream source failed. Often transient. */
export class ZpiScraperError extends ZpiError {
	override name = "ZpiScraperError";
	/** `"category:scraper:endpoint"` that failed. */
	readonly project?: string;
	/** Extra detail the scraper reported. */
	readonly context?: unknown;
	constructor(init: ZpiErrorInit, extra: { project?: string; context?: unknown } = {}) {
		super(init);
		this.project = extra.project;
		this.context = extra.context;
	}
}

/** Something on Zapi's side: disabled endpoint, outage, unexpected 5xx. */
export class ZpiServiceError extends ZpiError {
	override name = "ZpiServiceError";
}

/** No response: the network failed (`network_error`) or you aborted (`aborted`). */
export class ZpiConnectionError extends ZpiError {
	override name = "ZpiConnectionError";
}

/** The request outlived its `timeout`. Not retried: the call may still be running and billed. */
export class ZpiTimeoutError extends ZpiConnectionError {
	override name = "ZpiTimeoutError";
}

const RETRYABLE_STATUS = new Set([502, 503, 504]);

type HeaderSource = Headers | Record<string, string> | undefined;

function header(headers: HeaderSource, name: string): string | undefined {
	if (!headers) return undefined;
	if (typeof (headers as Headers).get === "function") return (headers as Headers).get(name) ?? undefined;
	const lower = name.toLowerCase();
	for (const [k, v] of Object.entries(headers as Record<string, string>)) {
		if (k.toLowerCase() === lower) return v;
	}
	return undefined;
}

function defaultCode(status: number): ZpiErrorCode {
	if (status === 400 || status === 422) return "invalid_params";
	if (status === 401) return "unauthorized";
	if (status === 403) return "forbidden";
	if (status === 404) return "not_found";
	if (status === 405) return "method_not_allowed";
	if (status === 429) return "rate_limited";
	if (status === 503) return "unavailable";
	return "server_error";
}

function issuesOf(errors: unknown): ValidationIssue[] {
	if (!Array.isArray(errors)) return [];
	return errors.map((e) =>
		typeof e === "string" ? { message: e } : { path: str(obj(e).path), message: str(obj(e).message) },
	);
}

/**
 * Turn a non-2xx response into the right ZpiError. Reads the current envelope
 * `{ content: { code, ... }, message, errors }`, and still understands the older
 * `{ error: { code, message }, ...fields }` shape so a stale proxy cannot crash it.
 */
export function toZpiError(status: number, body: unknown, headers?: HeaderSource): ZpiError {
	const b = obj(body);
	const content = obj(b.content);
	const legacy = obj(b.error);
	const code: ZpiErrorCode = str(content.code) ?? str(legacy.code) ?? defaultCode(status);
	const message =
		str(b.message) ??
		str(legacy.message) ??
		str(b.error) ??
		(typeof body === "string" && body.length < 300 ? body.trim() : undefined) ??
		`Request failed with status ${status}`;
	const retryAfter = num(header(headers, "retry-after")) ?? num(content.retryAfterSec);
	const field = (name: string) => content[name] ?? b[name];

	const init: ZpiErrorInit = {
		code,
		message,
		status,
		raw: body,
		requestId: header(headers, "x-request-id"),
		retryAfter,
		retryable: code === "rate_limited" || (RETRYABLE_STATUS.has(status) && code !== "disabled"),
	};

	switch (code) {
		case "plan_upgrade_required":
		case "bulk_not_enabled":
			return new ZpiPlanError(init, {
				requiredPlan: str(field("required_plan")),
				upgradeUrl: str(field("upgrade_url")),
			});
		case "rate_limited":
		case "quota_exceeded":
		case "error_budget_exhausted":
		case "markets_token_rate_limited":
			return new ZpiRateLimitError(init, {
				limit: num(field("limit")),
				used: num(field("used")),
				window: str(field("window")),
				unit: str(field("unit")),
				zapCost: num(field("zapCost")),
				requested: num(field("requested")),
			});
		case "invalid_params":
		case "invalid_ttl":
		case "bulk_cap_exceeded":
		case "idempotency_key_reuse":
			return new ZpiValidationError(init, {
				issues: issuesOf(b.errors),
				cap: num(field("cap")),
				submitted: num(field("submitted")),
			});
		case "not_found":
			return new ZpiNotFoundError(init);
		case "scraper_error":
		case "client_error":
			return new ZpiScraperError(init, { project: str(field("project")), context: content.context });
		case "unauthorized":
		case "forbidden":
		case "missing_api_key":
			return new ZpiAuthError(init);
		case "method_not_allowed":
		case "module_not_registered":
		case "disabled":
		case "unavailable":
		case "server_error":
			return new ZpiServiceError(init);
	}
	if (status === 401 || status === 403) return new ZpiAuthError(init);
	if (status === 404) return new ZpiNotFoundError(init);
	if (status === 429) return new ZpiRateLimitError(init);
	if (status === 400 || status === 422) return new ZpiValidationError(init, { issues: issuesOf(b.errors) });
	if (status >= 500) return new ZpiServiceError(init);
	return new ZpiError(init);
}
