import { describe, expect, it } from "vitest";
import { ZpiTimeoutError, ZpiValidationError } from "../src/index";
import { fixtures } from "./fixtures";
import { client, json, mockFetch } from "./helpers";

const accepted = json(
	{ jobId: "job_1", status: "QUEUED", total: 2, pollUrl: "/v1/bulk/job_1", quota: { unit: "zap", perItem: 2, estimate: 4 } },
	202,
);

const status = (s: string, items: unknown[] = [], extra: Record<string, unknown> = {}) =>
	json({
		jobId: "job_1",
		status: s,
		total: 2,
		succeeded: items.length,
		failed: 0,
		scraperSlug: "instagram",
		endpointSlug: "profile",
		createdAt: "2026-12-01T00:00:00.000Z",
		startedAt: null,
		completedAt: null,
		zap: { perItem: 2, estimate: 4 },
		items,
		...extra,
	});

const item = { url: "a", params: { username: "a" }, status: "SUCCEEDED", data: { id: 1 }, error: null, latencyMs: 10 };

describe("zpi.bulk", () => {
	it("submit POSTs the inputs to <id>/bulk with an idempotency key", async () => {
		const { fetch, calls } = mockFetch(accepted);
		const job = await client(fetch).bulk.submit("social:instagram/profile", [{ username: "a" }, "https://instagram.com/b"]);
		expect(calls[0]?.url).toBe("https://api.test/v1/social:instagram/profile/bulk");
		expect(calls[0]?.method).toBe("POST");
		expect(calls[0]?.body).toEqual({ items: [{ username: "a" }, "https://instagram.com/b"] });
		expect(calls[0]?.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
		expect(job).toMatchObject({ id: "job_1", status: "QUEUED", total: 2, quota: { unit: "zap", perItem: 2, estimate: 4 } });
	});

	it("reuses one idempotency key across retries of the same submit", async () => {
		const { fetch, calls } = mockFetch(json(fixtures.dependencyDown.body, 503, { "Retry-After": "0" }), accepted);
		await client(fetch).bulk.submit("a:b/c", [{ q: "x" }]);
		expect(calls).toHaveLength(2);
		expect(calls[0]?.headers.get("idempotency-key")).toBe(calls[1]?.headers.get("idempotency-key"));
	});

	it("uses the caller's idempotency key when given", async () => {
		const { fetch, calls } = mockFetch(accepted);
		await client(fetch).bulk.submit("a:b/c", [{ q: "x" }], { idempotencyKey: "my-key" });
		expect(calls[0]?.headers.get("idempotency-key")).toBe("my-key");
	});

	it("refuses an empty batch locally", async () => {
		const { fetch, calls } = mockFetch(accepted);
		await expect(client(fetch).bulk.submit("a:b/c", [])).rejects.toThrow(TypeError);
		expect(calls).toHaveLength(0);
	});

	it("maps a cap refusal", async () => {
		const { fetch } = mockFetch(json(fixtures.bulkCap.body, 400));
		const err = await client(fetch)
			.bulk.submit("a:b/c", [{ q: "x" }])
			.catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ZpiValidationError);
		expect((err as ZpiValidationError).cap).toBe(50);
	});

	it("run submits, polls until done, reports progress, and normalizes the job", async () => {
		const { fetch, calls } = mockFetch(accepted, status("RUNNING"), status("COMPLETED", [item, item], { completedAt: "t" }));
		const seen: string[] = [];
		const job = await client(fetch).bulk.run("social:instagram/profile", [{ username: "a" }, { username: "b" }], {
			pollInterval: 1,
			onProgress: (j) => seen.push(j.status),
		});
		expect(seen).toEqual(["RUNNING", "COMPLETED"]);
		expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
			"POST https://api.test/v1/social:instagram/profile/bulk",
			"GET https://api.test/v1/bulk/job_1",
			"GET https://api.test/v1/bulk/job_1",
		]);
		expect(job).toMatchObject({
			id: "job_1",
			status: "COMPLETED",
			total: 2,
			succeeded: 2,
			failed: 0,
			scraper: "instagram",
			endpoint: "profile",
			completedAt: "t",
			zap: { perItem: 2, estimate: 4 },
		});
		expect(job.items[0]).toEqual({
			params: { username: "a" },
			url: "a",
			status: "SUCCEEDED",
			data: { id: 1 },
			error: null,
			latencyMs: 10,
		});
	});

	it("a FAILED job resolves; it does not throw", async () => {
		const { fetch } = mockFetch(accepted, status("FAILED"));
		const job = await client(fetch).bulk.run("a:b/c", [{ q: "x" }], { pollInterval: 1 });
		expect(job.status).toBe("FAILED");
	});

	it("wait gives up after its timeout and says the job keeps running", async () => {
		const { fetch } = mockFetch(accepted, status("RUNNING"));
		const job = await client(fetch).bulk.submit("a:b/c", [{ q: "x" }]);
		const err = await job.wait({ timeout: 30, pollInterval: 10 }).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ZpiTimeoutError);
		expect((err as Error).message).toContain('zpi.bulk.get("job_1")');
	});

	it("get reads a job by id", async () => {
		const { fetch, calls } = mockFetch(status("RUNNING"));
		const job = await client(fetch).bulk.get("job 1");
		expect(calls[0]?.url).toBe("https://api.test/v1/bulk/job%201");
		expect(job.status).toBe("RUNNING");
		expect(job.items).toEqual([]);
	});
});
