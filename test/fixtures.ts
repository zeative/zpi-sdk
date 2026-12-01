// Error responses exactly as zpi-backend sends them today (routes/v1.ts dispatch +
// bulkSubmit, rate-limit-middleware, api-key-middleware, utils/response, server
// onError). Keep in sync with the backend: these drive the error-mapping tests.

export interface Fixture {
	status: number;
	body: unknown;
	headers?: Record<string, string>;
}

export const fixtures = {
	invalidParams: {
		status: 400,
		body: { content: null, message: "Invalid params", errors: [{ path: "username", message: "Required" }] },
	},
	invalidTtl: {
		status: 400,
		body: {
			content: { code: "invalid_ttl" },
			message: 'Invalid ttl "abc" — expected a whole number of seconds, 0 or more.',
			errors: [],
		},
	},
	clientError: {
		status: 400,
		body: {
			content: { code: "client_error", project: "social:instagram:profile", context: { field: "username" } },
			message: "Account not found",
			errors: [],
		},
	},
	scraperError: {
		status: 502,
		body: {
			content: { code: "scraper_error", project: "social:instagram:profile" },
			message: "Upstream timed out",
			errors: [],
		},
		headers: { "Retry-After": "3", "X-Request-Id": "01JREQ" },
	},
	unauthorized: {
		status: 401,
		body: {
			content: null,
			message: "API key required (x-api-key, Authorization: Bearer, or api-key header)",
			errors: [],
		},
	},
	forbiddenIp: {
		status: 403,
		body: { content: null, message: "IP address not allowed for this API key", errors: [] },
	},
	planGate: {
		status: 403,
		body: {
			content: { code: "plan_upgrade_required", required_plan: "pro", upgrade_url: "https://zapi.ink/pricing" },
			message: "This endpoint requires the Pro plan.",
			errors: [],
		},
		headers: { "Cache-Control": "no-store, private" },
	},
	bulkNotEnabled: {
		status: 403,
		body: { content: { code: "bulk_not_enabled" }, message: "Bulk is not enabled for this endpoint.", errors: [] },
	},
	notFound: {
		status: 404,
		body: { content: null, message: 'Scraper "nope" not found', errors: [] },
	},
	methodNotAllowed: {
		status: 405,
		body: { content: { code: "method_not_allowed", expected: "PUT" }, message: "Method POST not allowed. Use PUT.", errors: [] },
		headers: { Allow: "PUT" },
	},
	rateLimited: {
		status: 429,
		body: {
			content: { code: "rate_limited", limit: 60, used: 60, window: "minute", retryAfterSec: 60 },
			message: "Rate limit exceeded — 60 requests/minute (used 60). Upgrade plan or wait ~60s.",
			errors: [],
		},
	},
	quotaExceeded: {
		status: 429,
		body: {
			content: { code: "quota_exceeded", limit: 1000, used: 998, window: "month", unit: "zap", zapCost: 5 },
			message: "Monthly quota exceeded — 1000 Zap/month (used 998, this call costs 5). Top up Zap or wait for the reset.",
			errors: [],
		},
	},
	errorBudget: {
		status: 429,
		body: {
			content: { code: "error_budget_exhausted", limit: 200, used: 200, window: "unbilled" },
			message: "Too many failed calls this month.",
			errors: [],
		},
	},
	bulkQuota: {
		status: 429,
		body: {
			content: { code: "quota_exceeded", used: 30, limit: 50, requested: 40, unit: "zap" },
			message: "Monthly quota cannot cover this batch.",
			errors: [],
		},
	},
	bulkCap: {
		status: 400,
		body: { content: { code: "bulk_cap_exceeded", cap: 50, submitted: 80 }, message: "Bulk cap is 50 items on your plan.", errors: [] },
	},
	idempotencyReuse: {
		status: 422,
		body: {
			content: { code: "idempotency_key_reuse" },
			message: "Idempotency-Key already used with a different request body.",
			errors: [],
		},
	},
	moduleNotRegistered: {
		status: 500,
		body: { content: { code: "module_not_registered" }, message: "Scraper module not registered", errors: [] },
	},
	disabled: {
		status: 503,
		body: { content: { code: "disabled", scope: "endpoint" }, message: "This endpoint is temporarily disabled.", errors: [] },
	},
	dependencyDown: {
		status: 503,
		body: { content: null, message: "Service is temporarily unavailable, please retry in a few seconds.", errors: [] },
		headers: { "Retry-After": "5" },
	},
	legacyPlanGate: {
		status: 403,
		body: {
			error: { code: "plan_upgrade_required", message: "Pro plan required." },
			required_plan: "pro",
			upgrade_url: "https://zapi.ink/pricing",
		},
	},
	htmlGateway: {
		status: 502,
		body: "<html><body>502 Bad Gateway</body></html>",
	},
} satisfies Record<string, Fixture>;
