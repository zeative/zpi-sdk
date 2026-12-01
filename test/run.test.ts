import { describe, expect, it } from "vitest";
import {
	ZpiConnectionError,
	ZpiRateLimitError,
	ZpiScraperError,
	ZpiServiceError,
	ZpiTimeoutError,
	ZpiValidationError,
} from "../src/index";
import { MAX_RETRY_WAIT_MS, retryDelay, USER_AGENT } from "../src/core/transport";
import { ZpiError } from "../src/core/errors";
import { fixtures } from "./fixtures";
import { client, hang, json, mockFetch, ok } from "./helpers";

const reply = (f: { status: number; body: unknown; headers?: Record<string, string> }, extra: Record<string, string> = {}) =>
	json(f.body, f.status, { ...f.headers, ...extra });

describe("zpi.run()", () => {
	it("POSTs the params as JSON to /v1/<id> and returns the data", async () => {
		const { fetch, calls } = mockFetch(ok({ followers: 1 }));
		const data = await client(fetch).run("social:instagram/profile", { username: "instagram" });
		expect(data).toEqual({ followers: 1 });
		expect(calls).toHaveLength(1);
		expect(calls[0]?.method).toBe("POST");
		expect(calls[0]?.url).toBe("https://api.test/v1/social:instagram/profile");
		expect(calls[0]?.body).toEqual({ username: "instagram" });
	});

	it("sends the key, a JSON content type and the SDK user agent", async () => {
		const { fetch, calls } = mockFetch(ok({}));
		await client(fetch, { headers: { "x-app": "demo" } }).run("a:b/c", {}, { headers: { "x-call": "1" } });
		const h = calls[0]?.headers;
		expect(h?.get("x-api-key")).toBe("zpi_test_secret");
		expect(h?.get("content-type")).toBe("application/json");
		expect(h?.get("user-agent")).toBe(USER_AGENT);
		expect(h?.get("x-app")).toBe("demo");
		expect(h?.get("x-call")).toBe("1");
	});

	it("works without params", async () => {
		const { fetch, calls } = mockFetch(ok({ price: 1 }));
		expect(await client(fetch).run("finance:goldprice/latest")).toEqual({ price: 1 });
		expect(calls[0]?.body).toEqual({});
	});

	it("keeps nested params intact", async () => {
		const { fetch, calls } = mockFetch(ok({}));
		await client(fetch).run("a:b/c", { filters: { tags: ["x", "y"] }, limit: 5 });
		expect(calls[0]?.body).toEqual({ filters: { tags: ["x", "y"] }, limit: "5" });
	});

	it("passes ttl in the params bag", async () => {
		const { fetch, calls } = mockFetch(ok({}));
		await client(fetch).run("a:b/c", { q: "x" }, { ttl: 0 });
		expect(calls[0]?.body).toEqual({ q: "x", ttl: "0" });
	});

	it("drops :param placeholders; path params travel in the params", async () => {
		const { fetch, calls } = mockFetch(ok({}));
		await client(fetch).run("bypass-tools:encurtador/resolve/:url", { url: "https://x.y" });
		expect(calls[0]?.url).toBe("https://api.test/v1/bypass-tools:encurtador/resolve");
		expect(calls[0]?.body).toEqual({ url: "https://x.y" });
	});

	it("rejects a malformed id before sending anything", async () => {
		const { fetch, calls } = mockFetch(ok({}));
		await expect(client(fetch).run("social:instagram")).rejects.toThrow(TypeError);
		expect(calls).toHaveLength(0);
	});

	it(".withMeta() returns data and response metadata from one request", async () => {
		const { fetch, calls } = mockFetch(
			ok(
				{ a: 1 },
				{
					"x-cache": "HIT",
					age: "12",
					"x-cache-ttl": "300",
					"x-zap-cost": "2",
					"x-zap-remaining": "178",
					"x-ratelimit-limit-minute": "100",
					"x-ratelimit-remaining-minute": "99",
					"x-ratelimit-limit-month": "1000",
					"x-ratelimit-remaining-month": "800",
					"x-request-id": "01JLOG",
					"x-response-time": "41",
				},
			),
		);
		const { data, meta } = await client(fetch).run("social:instagram/profile", { username: "x" }).withMeta();
		expect(data).toEqual({ a: 1 });
		expect(meta).toMatchObject({
			status: 200,
			cache: "HIT",
			age: 12,
			cacheTtl: 300,
			zap: { cost: 2, remaining: 178 },
			rateLimit: { minute: { limit: 100, remaining: 99 }, month: { limit: 1000, remaining: 800 } },
			requestId: "01JLOG",
			responseTime: 41,
			project: "social:instagram:profile",
			timestamp: "2026-12-01T00:00:00.000Z",
			planExpired: false,
		});
		expect(meta.headers.get("x-cache")).toBe("HIT");
		expect(calls).toHaveLength(1);
	});

	it("leaves zap undefined before Zap is on", async () => {
		const { fetch } = mockFetch(ok({}));
		const { meta } = await client(fetch).run("a:b/c").withMeta();
		expect(meta.zap).toBeUndefined();
	});

	it("runs once even when awaited and asked for meta", async () => {
		const { fetch, calls } = mockFetch(ok({ a: 1 }));
		const p = client(fetch).run("a:b/c");
		const [data, withMeta] = await Promise.all([p, p.withMeta()]);
		expect(data).toEqual({ a: 1 });
		expect(withMeta.data).toEqual({ a: 1 });
		expect(calls).toHaveLength(1);
	});

	it("is a thenable that supports catch and finally", async () => {
		const { fetch } = mockFetch(reply(fixtures.invalidParams));
		let finished = false;
		const caught = await client(fetch)
			.run("a:b/c")
			.catch((e: unknown) => e)
			.finally(() => {
				finished = true;
			});
		expect(caught).toBeInstanceOf(ZpiValidationError);
		expect(finished).toBe(true);
	});

	it("throws typed errors with the server's message", async () => {
		const { fetch } = mockFetch(reply(fixtures.clientError));
		const err = await client(fetch)
			.run("social:instagram/profile", { username: "nobody" })
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ZpiScraperError);
		expect((err as ZpiScraperError).message).toBe("Account not found");
	});
});

describe("retries", () => {
	it("retries a network error, then succeeds", async () => {
		const { fetch, calls } = mockFetch(new TypeError("fetch failed"), ok({ a: 1 }));
		expect(await client(fetch, { maxRetries: 1 }).run("a:b/c")).toEqual({ a: 1 });
		expect(calls).toHaveLength(2);
	});

	it("retries a 502/503 honouring a short Retry-After", async () => {
		const { fetch, calls } = mockFetch(
			reply(fixtures.scraperError, { "Retry-After": "0" }),
			reply(fixtures.dependencyDown, { "Retry-After": "0" }),
			ok({ a: 1 }),
		);
		expect(await client(fetch).run("a:b/c")).toEqual({ a: 1 });
		expect(calls).toHaveLength(3);
	});

	it("gives up after maxRetries and throws the last error", async () => {
		const { fetch, calls } = mockFetch(reply(fixtures.scraperError, { "Retry-After": "0" }));
		await expect(client(fetch, { maxRetries: 2 }).run("a:b/c")).rejects.toBeInstanceOf(ZpiScraperError);
		expect(calls).toHaveLength(3);
	});

	it("fails fast when the server asks for a long wait (no 2-minute hang)", async () => {
		const { fetch, calls } = mockFetch(reply(fixtures.rateLimited));
		const started = Date.now();
		const err = (await client(fetch).run("a:b/c").catch((e: unknown) => e)) as ZpiRateLimitError;
		expect(err).toBeInstanceOf(ZpiRateLimitError);
		expect(err.retryAfter).toBe(60);
		expect(calls).toHaveLength(1);
		expect(Date.now() - started).toBeLessThan(1_000);
	});

	it("retries a rate limit whose wait is short", async () => {
		const { fetch, calls } = mockFetch(reply(fixtures.rateLimited, { "Retry-After": "0" }), ok({ a: 1 }));
		expect(await client(fetch).run("a:b/c")).toEqual({ a: 1 });
		expect(calls).toHaveLength(2);
	});

	it.each([
		["quota_exceeded", fixtures.quotaExceeded],
		["error_budget_exhausted", fixtures.errorBudget],
		["invalid_params", fixtures.invalidParams],
		["disabled", fixtures.disabled],
		["module_not_registered", fixtures.moduleNotRegistered],
		["plan_upgrade_required", fixtures.planGate],
	])("never retries %s", async (_code, f) => {
		const { fetch, calls } = mockFetch(reply(f));
		await expect(client(fetch).run("a:b/c")).rejects.toBeInstanceOf(ZpiError);
		expect(calls).toHaveLength(1);
	});

	it("maxRetries: 0 turns retries off", async () => {
		const { fetch, calls } = mockFetch(new TypeError("fetch failed"));
		const err = await client(fetch, { maxRetries: 0 })
			.run("a:b/c")
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ZpiConnectionError);
		expect((err as ZpiConnectionError).code).toBe("network_error");
		expect((err as Error).message).toContain("fetch failed");
		expect(calls).toHaveLength(1);
	});

	it("retryDelay: backoff grows, server waits are capped", () => {
		const retryable = new ZpiError({ code: "network_error", message: "x", retryable: true });
		expect(retryDelay(retryable, 0, 2)).toBeGreaterThanOrEqual(500);
		expect(retryDelay(retryable, 1, 2)).toBeGreaterThanOrEqual(1000);
		expect(retryDelay(retryable, 2, 2)).toBeUndefined();
		const shortWait = new ZpiError({ code: "rate_limited", message: "x", retryable: true, retryAfter: 3 });
		expect(retryDelay(shortWait, 0, 2)).toBe(3000);
		const longWait = new ZpiError({ code: "rate_limited", message: "x", retryable: true, retryAfter: 60 });
		expect(retryDelay(longWait, 0, 2)).toBeUndefined();
		expect(MAX_RETRY_WAIT_MS).toBe(10_000);
		expect(retryDelay(new ZpiError({ code: "x", message: "x" }), 0, 2)).toBeUndefined();
	});
});

describe("timeouts and cancellation", () => {
	it("times out, and does not retry a timeout (the call may still be billed)", async () => {
		const { fetch, calls } = mockFetch(hang);
		const err = await client(fetch, { timeout: 30 })
			.run("a:b/c")
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ZpiTimeoutError);
		expect(err).toBeInstanceOf(ZpiConnectionError);
		expect((err as ZpiTimeoutError).code).toBe("timeout");
		expect(calls).toHaveLength(1);
	});

	it("a per-call timeout overrides the client's", async () => {
		const { fetch } = mockFetch(hang);
		const err = await client(fetch)
			.run("a:b/c", {}, { timeout: 20 })
			.catch((e: unknown) => e);
		expect((err as Error).message).toContain("20ms");
	});

	it("aborts with the caller's signal", async () => {
		const { fetch } = mockFetch(hang);
		const ctrl = new AbortController();
		const p = client(fetch).run("a:b/c", {}, { signal: ctrl.signal });
		ctrl.abort();
		const err = await p.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ZpiConnectionError);
		expect(err).not.toBeInstanceOf(ZpiTimeoutError);
		expect((err as ZpiConnectionError).code).toBe("aborted");
	});

	it("an already-aborted signal sends nothing", async () => {
		const { fetch, calls } = mockFetch(ok({}));
		const err = await client(fetch)
			.run("a:b/c", {}, { signal: AbortSignal.abort() })
			.catch((e: unknown) => e);
		expect((err as ZpiConnectionError).code).toBe("aborted");
		expect(calls).toHaveLength(0);
	});

	it("abort during a retry wait stops the retries", async () => {
		const { fetch, calls } = mockFetch(reply(fixtures.dependencyDown, { "Retry-After": "5" }));
		const ctrl = new AbortController();
		const p = client(fetch).run("a:b/c", {}, { signal: ctrl.signal });
		setTimeout(() => ctrl.abort(), 20);
		const err = await p.catch((e: unknown) => e);
		expect((err as ZpiConnectionError).code).toBe("aborted");
		expect(calls).toHaveLength(1);
	});

	it("a non-JSON 2xx error page still maps", async () => {
		const { fetch } = mockFetch(new Response("<html>bad gateway</html>", { status: 502 }));
		const err = await client(fetch, { maxRetries: 0 })
			.run("a:b/c")
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ZpiServiceError);
	});
});

describe("how params go on the wire", () => {
	it("sends top-level numbers and booleans as the strings a query string would carry", async () => {
		const { fetch, calls } = mockFetch(ok({}));
		await client(fetch).run("a:b/c", {
			id: 12345,
			audioOnly: true,
			when: new Date("2026-01-02T03:04:05.000Z"),
			skip: undefined,
			none: null,
			messages: [{ role: "user", content: "hi", n: 1 }],
			filters: { deep: true },
		});
		expect(calls[0]?.body).toEqual({
			id: "12345",
			audioOnly: "true",
			when: "2026-01-02T03:04:05.000Z",
			messages: [{ role: "user", content: "hi", n: 1 }],
			filters: { deep: true },
		});
	});

	it("uploads a File as multipart/form-data", async () => {
		const { fetch, calls } = mockFetch(ok({ url: "https://cdn/x.jpg" }));
		const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
		await client(fetch).run("uploader:cutout/upload", { file, note: "hi", quality: 90 });
		const body = calls[0]?.body as FormData;
		expect(body).toBeInstanceOf(FormData);
		expect(calls[0]?.headers.has("content-type")).toBe(false);
		const sent = body.get("file") as File;
		expect(sent.name).toBe("photo.jpg");
		expect(new Uint8Array(await sent.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
		expect(body.get("note")).toBe("hi");
		expect(body.get("quality")).toBe("90");
	});

	it("uploads raw bytes too", async () => {
		const { fetch, calls } = mockFetch(ok({}));
		await client(fetch).run("uploader:x/upload", { file: new Uint8Array([9]) });
		expect((calls[0]?.body as FormData).get("file")).toBeInstanceOf(Blob);
	});

	it("bulk items are encoded like single calls", async () => {
		const { fetch, calls } = mockFetch(json({ jobId: "j", status: "QUEUED", total: 2 }, 202));
		await client(fetch).bulk.submit("a:b/c", [{ id: 1, flag: false }, "https://x.y"]);
		expect(calls[0]?.body).toEqual({ items: [{ id: "1", flag: "false" }, "https://x.y"] });
	});
});
