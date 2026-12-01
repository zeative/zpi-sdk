// zpi.bulk: submit many inputs to one endpoint as a server-side job, then wait.
import type { Config } from "../core/config";
import { ZpiTimeoutError } from "../core/errors";
import { parseId, pathOf } from "../core/id";
import { encodeParams } from "../core/params";
import { sendJson, sleep } from "../core/transport";
import { num, obj, str } from "../core/util";
import type { EndpointId, Params, ParamsOf, RequestOptions, ResultOf } from "../types";

export type BulkJobStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
export type BulkItemStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";

/** One input: the endpoint's params, or a URL string as shorthand for `{ url }`. */
export type BulkInput<P = Params> = P | string;

// biome-ignore lint/suspicious/noExplicitAny: results are untyped unless declared
export interface BulkItem<T = any> {
	/** The params this item ran with. */
	params: Params | null;
	/** Display key the server derived (url, id, q, username…). */
	url: string | null;
	status: BulkItemStatus;
	data: T | null;
	error: unknown;
	latencyMs: number | null;
}

// biome-ignore lint/suspicious/noExplicitAny: results are untyped unless declared
export interface BulkJob<T = any> {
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
	zap?: { perItem: number; estimate: number };
	items: BulkItem<T>[];
}

export interface BulkSubmitOptions extends RequestOptions {
	/** Reused across retries so a retry never creates a second job. Generated when omitted. */
	idempotencyKey?: string;
}

export interface BulkWaitOptions {
	signal?: AbortSignal;
	/** Give up waiting after this many ms (the job keeps running server-side). */
	timeout?: number;
	/** First poll delay in ms; later polls back off to 5s. Default `1000`. */
	pollInterval?: number;
	/** Called after every poll. */
	onProgress?: (job: BulkJob) => void;
}

export interface BulkRunOptions extends BulkWaitOptions {
	idempotencyKey?: string;
	headers?: Record<string, string>;
}

/** A submitted job. `wait()` for the result, or `get()` its current state. */
// biome-ignore lint/suspicious/noExplicitAny: results are untyped unless declared
export interface BulkSubmission<T = any> {
	id: string;
	status: BulkJobStatus;
	total: number;
	/** Upper bound of what the batch costs, when the server says. */
	quota?: { unit: string; perItem: number; estimate: number };
	wait(options?: BulkWaitOptions): Promise<BulkJob<T>>;
	get(options?: RequestOptions): Promise<BulkJob<T>>;
}

const TERMINAL = new Set<string>(["COMPLETED", "FAILED", "CANCELLED"]);
const MAX_POLL_MS = 5_000;

function toJob(body: unknown): BulkJob {
	const b = obj(body);
	const zap = obj(b.zap);
	return {
		id: String(b.jobId ?? ""),
		status: (str(b.status) ?? "QUEUED") as BulkJobStatus,
		total: num(b.total) ?? 0,
		succeeded: num(b.succeeded) ?? 0,
		failed: num(b.failed) ?? 0,
		scraper: str(b.scraperSlug),
		endpoint: str(b.endpointSlug),
		createdAt: str(b.createdAt),
		startedAt: (b.startedAt as string | null | undefined) ?? null,
		completedAt: (b.completedAt as string | null | undefined) ?? null,
		zap: b.zap ? { perItem: num(zap.perItem) ?? 0, estimate: num(zap.estimate) ?? 0 } : undefined,
		items: (Array.isArray(b.items) ? b.items : []).map((raw) => {
			const it = obj(raw);
			return {
				params: (it.params as Params | null | undefined) ?? null,
				url: str(it.url) ?? null,
				status: (str(it.status) ?? "QUEUED") as BulkItemStatus,
				data: it.data ?? null,
				error: it.error ?? null,
				latencyMs: num(it.latencyMs) ?? null,
			};
		}),
	};
}

export interface Bulk {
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
	run<Id extends EndpointId>(
		id: Id,
		items: BulkInput<ParamsOf<Id>>[],
		options?: BulkRunOptions,
	): Promise<BulkJob<ResultOf<Id>>>;
	/** Submit a batch without waiting. An `Idempotency-Key` makes retries safe. */
	submit<Id extends EndpointId>(
		id: Id,
		items: BulkInput<ParamsOf<Id>>[],
		options?: BulkSubmitOptions,
	): Promise<BulkSubmission<ResultOf<Id>>>;
	/** Read a job's current state, including per-item results. */
	get(jobId: string, options?: RequestOptions): Promise<BulkJob>;
}

export function createBulk(config: Config): Bulk {
	const get = async (jobId: string, options: RequestOptions = {}): Promise<BulkJob> => {
		const { body } = await sendJson(config, {
			method: "GET",
			path: `/v1/bulk/${encodeURIComponent(jobId)}`,
			signal: options.signal,
			timeout: options.timeout,
			headers: options.headers,
		});
		return toJob(body);
	};

	const wait = async (jobId: string, options: BulkWaitOptions = {}): Promise<BulkJob> => {
		const { signal, timeout, onProgress } = options;
		const deadline = timeout === undefined ? undefined : Date.now() + timeout;
		let delay = options.pollInterval ?? 1_000;
		for (;;) {
			const left = deadline === undefined ? undefined : deadline - Date.now();
			const job = await get(jobId, { signal, timeout: left === undefined ? undefined : Math.max(1, left) });
			onProgress?.(job);
			if (TERMINAL.has(job.status)) return job;
			if (deadline !== undefined && Date.now() + delay > deadline) {
				throw new ZpiTimeoutError({
					code: "timeout",
					message: `Bulk job ${jobId} is still ${job.status} after ${timeout}ms. It keeps running on the server; check it later with zpi.bulk.get("${jobId}").`,
				});
			}
			await sleep(delay, signal);
			delay = Math.min(MAX_POLL_MS, Math.round(delay * 1.5));
		}
	};

	const submit = async (id: string, items: BulkInput[], options: BulkSubmitOptions = {}): Promise<BulkSubmission> => {
		if (!Array.isArray(items) || items.length === 0) {
			throw new TypeError("zpi-sdk: bulk needs a non-empty array of params objects or URL strings");
		}
		const { body } = await sendJson(config, {
			method: "POST",
			path: `${pathOf(parseId(id))}/bulk`,
			// Each item is validated like a single call, so it is encoded like one.
			body: { items: items.map((it) => (typeof it === "string" ? it : encodeParams(it as Params))) },
			// One key per logical submission, reused by every retry of it.
			headers: { ...options.headers, "idempotency-key": options.idempotencyKey ?? crypto.randomUUID() },
			signal: options.signal,
			timeout: options.timeout,
		});
		const b = obj(body);
		const quota = obj(b.quota);
		const jobId = String(b.jobId ?? "");
		return {
			id: jobId,
			status: (str(b.status) ?? "QUEUED") as BulkJobStatus,
			total: num(b.total) ?? items.length,
			quota: b.quota
				? { unit: str(quota.unit) ?? "request", perItem: num(quota.perItem) ?? 0, estimate: num(quota.estimate) ?? 0 }
				: undefined,
			wait: (o) => wait(jobId, o),
			get: (o) => get(jobId, o),
		};
	};

	return {
		async run(id, items, options = {}) {
			const job = await submit(id, items, {
				idempotencyKey: options.idempotencyKey,
				headers: options.headers,
				signal: options.signal,
			});
			return job.wait(options);
		},
		submit,
		get,
	};
}
