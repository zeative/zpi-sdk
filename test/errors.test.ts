import { describe, expect, it } from "vitest";
import {
	ZpiAuthError,
	ZpiError,
	ZpiNotFoundError,
	ZpiPlanError,
	ZpiRateLimitError,
	ZpiScraperError,
	ZpiServiceError,
	ZpiValidationError,
} from "../src/index";
import { toZpiError } from "../src/core/errors";
import { type Fixture, fixtures } from "./fixtures";

const map = (f: Fixture) => toZpiError(f.status, f.body, new Headers(f.headers));

describe("toZpiError against the current backend envelopes", () => {
	it("invalid params → ZpiValidationError with issues", () => {
		const e = map(fixtures.invalidParams);
		expect(e).toBeInstanceOf(ZpiValidationError);
		expect(e.code).toBe("invalid_params");
		expect(e.message).toBe("Invalid params");
		expect((e as ZpiValidationError).issues).toEqual([{ path: "username", message: "Required" }]);
		expect(e.retryable).toBe(false);
	});

	it("invalid ttl → ZpiValidationError with the server's message", () => {
		const e = map(fixtures.invalidTtl);
		expect(e).toBeInstanceOf(ZpiValidationError);
		expect(e.code).toBe("invalid_ttl");
		expect(e.message).toContain("Invalid ttl");
	});

	it("client_error → ZpiScraperError with project and context", () => {
		const e = map(fixtures.clientError) as ZpiScraperError;
		expect(e).toBeInstanceOf(ZpiScraperError);
		expect(e.code).toBe("client_error");
		expect(e.message).toBe("Account not found");
		expect(e.project).toBe("social:instagram:profile");
		expect(e.context).toEqual({ field: "username" });
		expect(e.retryable).toBe(false);
	});

	it("scraper_error on 502 is retryable and carries retryAfter + requestId", () => {
		const e = map(fixtures.scraperError);
		expect(e).toBeInstanceOf(ZpiScraperError);
		expect(e.retryable).toBe(true);
		expect(e.retryAfter).toBe(3);
		expect(e.requestId).toBe("01JREQ");
	});

	it("401 → ZpiAuthError unauthorized", () => {
		const e = map(fixtures.unauthorized);
		expect(e).toBeInstanceOf(ZpiAuthError);
		expect(e.code).toBe("unauthorized");
		expect(e.message).toContain("API key required");
	});

	it("a 403 without a plan code is about the key, not the plan", () => {
		const e = map(fixtures.forbiddenIp);
		expect(e).toBeInstanceOf(ZpiAuthError);
		expect(e.code).toBe("forbidden");
	});

	it("plan gate → ZpiPlanError with requiredPlan and upgradeUrl", () => {
		const e = map(fixtures.planGate) as ZpiPlanError;
		expect(e).toBeInstanceOf(ZpiPlanError);
		expect(e.code).toBe("plan_upgrade_required");
		expect(e.message).toBe("This endpoint requires the Pro plan.");
		expect(e.requiredPlan).toBe("pro");
		expect(e.upgradeUrl).toBe("https://zapi.ink/pricing");
	});

	it("bulk_not_enabled → ZpiPlanError", () => {
		const e = map(fixtures.bulkNotEnabled);
		expect(e).toBeInstanceOf(ZpiPlanError);
		expect(e.code).toBe("bulk_not_enabled");
	});

	it("404 → ZpiNotFoundError", () => {
		const e = map(fixtures.notFound);
		expect(e).toBeInstanceOf(ZpiNotFoundError);
		expect(e.code).toBe("not_found");
		expect(e.message).toBe('Scraper "nope" not found');
	});

	it("405 → ZpiServiceError method_not_allowed", () => {
		const e = map(fixtures.methodNotAllowed);
		expect(e).toBeInstanceOf(ZpiServiceError);
		expect(e.code).toBe("method_not_allowed");
	});

	it("rate_limited → retryable ZpiRateLimitError with the wait", () => {
		const e = map(fixtures.rateLimited) as ZpiRateLimitError;
		expect(e).toBeInstanceOf(ZpiRateLimitError);
		expect(e.code).toBe("rate_limited");
		expect(e.retryable).toBe(true);
		expect(e.retryAfter).toBe(60);
		expect(e).toMatchObject({ limit: 60, used: 60, window: "minute" });
	});

	it("quota_exceeded is not retryable and names the unit and price", () => {
		const e = map(fixtures.quotaExceeded) as ZpiRateLimitError;
		expect(e).toBeInstanceOf(ZpiRateLimitError);
		expect(e.code).toBe("quota_exceeded");
		expect(e.retryable).toBe(false);
		expect(e).toMatchObject({ limit: 1000, used: 998, window: "month", unit: "zap", zapCost: 5 });
	});

	it("error_budget_exhausted is a non-retryable rate limit", () => {
		const e = map(fixtures.errorBudget);
		expect(e).toBeInstanceOf(ZpiRateLimitError);
		expect(e.code).toBe("error_budget_exhausted");
		expect(e.retryable).toBe(false);
	});

	it("bulk quota keeps `requested`", () => {
		const e = map(fixtures.bulkQuota) as ZpiRateLimitError;
		expect(e.requested).toBe(40);
	});

	it("bulk_cap_exceeded → ZpiValidationError with cap and submitted", () => {
		const e = map(fixtures.bulkCap) as ZpiValidationError;
		expect(e).toBeInstanceOf(ZpiValidationError);
		expect(e.code).toBe("bulk_cap_exceeded");
		expect(e.cap).toBe(50);
		expect(e.submitted).toBe(80);
	});

	it("idempotency_key_reuse → ZpiValidationError", () => {
		const e = map(fixtures.idempotencyReuse);
		expect(e).toBeInstanceOf(ZpiValidationError);
		expect(e.code).toBe("idempotency_key_reuse");
	});

	it("module_not_registered → non-retryable ZpiServiceError", () => {
		const e = map(fixtures.moduleNotRegistered);
		expect(e).toBeInstanceOf(ZpiServiceError);
		expect(e.retryable).toBe(false);
	});

	it("a disabled endpoint's 503 is a refusal, not an outage", () => {
		const e = map(fixtures.disabled);
		expect(e).toBeInstanceOf(ZpiServiceError);
		expect(e.code).toBe("disabled");
		expect(e.retryable).toBe(false);
	});

	it("a dependency outage's 503 is retryable after its Retry-After", () => {
		const e = map(fixtures.dependencyDown);
		expect(e).toBeInstanceOf(ZpiServiceError);
		expect(e.code).toBe("unavailable");
		expect(e.retryable).toBe(true);
		expect(e.retryAfter).toBe(5);
	});

	it("still reads the older { error: { code, message } } shape", () => {
		const e = map(fixtures.legacyPlanGate) as ZpiPlanError;
		expect(e).toBeInstanceOf(ZpiPlanError);
		expect(e.message).toBe("Pro plan required.");
		expect(e.requiredPlan).toBe("pro");
	});

	it("survives a non-JSON body from a proxy", () => {
		const e = map(fixtures.htmlGateway);
		expect(e).toBeInstanceOf(ZpiServiceError);
		expect(e.retryable).toBe(true);
		expect(e.raw).toBe(fixtures.htmlGateway.body);
	});

	it("every mapped error is a ZpiError with its status and raw body", () => {
		for (const f of Object.values(fixtures)) {
			const e = map(f);
			expect(e).toBeInstanceOf(ZpiError);
			expect(e).toBeInstanceOf(Error);
			expect(e.status).toBe(f.status);
			expect(e.raw).toEqual(f.body);
			expect(e.name).toMatch(/^Zpi\w+Error$/);
		}
	});

	it("an unknown 4xx stays a plain ZpiError", () => {
		const e = toZpiError(418, { content: { code: "teapot" }, message: "short and stout", errors: [] });
		expect(e.constructor).toBe(ZpiError);
		expect(e.code).toBe("teapot");
		expect(e.message).toBe("short and stout");
	});
});
