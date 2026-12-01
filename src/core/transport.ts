// The ONE place the SDK calls fetch. Every resource (run, stream, bulk, catalog,
// account, mcp) goes through `send`, so headers, timeouts, retries and error
// mapping behave the same everywhere. Web-standard only.
import { VERSION } from "../version";
import type { Config } from "./config";
import { toZpiError, ZpiConnectionError, ZpiError, ZpiTimeoutError } from "./errors";
import { readMeta, type ResponseMeta } from "./meta";

export const USER_AGENT = `zpi-sdk/${VERSION}`;

/** The longest server-requested wait an automatic retry will sit through. */
export const MAX_RETRY_WAIT_MS = 10_000;

export interface SendOptions {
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

/** A response that came back 2xx, plus the controls of the request behind it. */
export interface Sent {
	res: Response;
	/** Stop the timeout. A stream calls this once headers are in: its length is open-ended. */
	stopTimer(): void;
	/** Clear the timer and detach from the caller's signal. Call when done with the body. */
	release(): void;
	/** Map an error thrown while reading the body (timeout, abort, socket) to a ZpiError. */
	fail(err: unknown): ZpiError;
}

const isForm = (b: unknown): b is FormData => typeof FormData !== "undefined" && b instanceof FormData;

function buildUrl(base: string, path: string, query?: Record<string, unknown>): string {
	let url = `${base}${path}`;
	if (query) {
		const sp = new URLSearchParams();
		for (const [k, v] of Object.entries(query)) {
			if (v === undefined || v === null) continue;
			sp.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
		}
		const qs = sp.toString();
		if (qs) url += `?${qs}`;
	}
	return url;
}

function buildHeaders(config: Config, opts: SendOptions): Headers {
	const h = new Headers({ accept: opts.accept ?? "application/json", "user-agent": USER_AGENT });
	for (const [k, v] of Object.entries(config.headers)) h.set(k, v);
	for (const [k, v] of Object.entries(opts.headers ?? {})) h.set(k, v);
	if (config.apiKey) h.set("x-api-key", config.apiKey);
	// FormData sets its own multipart content type, boundary included.
	if (opts.body !== undefined && !isForm(opts.body)) h.set("content-type", "application/json");
	return h;
}

function messageOf(err: unknown): string {
	const cause = (err as { cause?: { message?: unknown; code?: unknown } })?.cause;
	const own = err instanceof Error ? err.message : String(err);
	const deeper = typeof cause?.code === "string" ? cause.code : typeof cause?.message === "string" ? cause.message : "";
	return deeper && !own.includes(deeper) ? `${own} (${deeper})` : own;
}

function abortedError(cause?: unknown): ZpiConnectionError {
	return new ZpiConnectionError({ code: "aborted", message: "Request aborted", cause });
}

async function attempt(
	config: Config,
	url: string,
	init: RequestInit,
	signal: AbortSignal | undefined,
	timeout: number,
): Promise<Sent> {
	if (signal?.aborted) throw abortedError(signal.reason);

	const ctrl = new AbortController();
	let firedBy: "timeout" | "caller" | undefined;
	const onAbort = () => {
		firedBy = "caller";
		ctrl.abort(signal?.reason);
	};
	signal?.addEventListener("abort", onAbort, { once: true });
	let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
		firedBy = "timeout";
		ctrl.abort();
	}, timeout);

	const stopTimer = () => {
		if (timer !== undefined) clearTimeout(timer);
		timer = undefined;
	};
	const release = () => {
		stopTimer();
		signal?.removeEventListener("abort", onAbort);
	};
	const fail = (err: unknown): ZpiError => {
		if (err instanceof ZpiError) return err;
		if (firedBy === "timeout") {
			return new ZpiTimeoutError({ code: "timeout", message: `Request timed out after ${timeout}ms`, cause: err });
		}
		if (firedBy === "caller" || signal?.aborted) return abortedError(err);
		return new ZpiConnectionError({
			code: "network_error",
			message: `Network request failed: ${messageOf(err)}`,
			retryable: true,
			cause: err,
		});
	};

	try {
		const res = await config.fetch(url, { ...init, signal: ctrl.signal });
		return { res, stopTimer, release, fail };
	} catch (err) {
		release();
		throw fail(err);
	}
}

/** Read a body as JSON when it is JSON, else as text; `undefined` when empty. */
export async function readBody(res: Response): Promise<unknown> {
	const text = await res.text();
	if (!text) return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

/** ms to wait before retrying `err`, or undefined when it must not be retried. */
export function retryDelay(err: ZpiError, attemptNo: number, maxRetries: number): number | undefined {
	if (!err.retryable || attemptNo >= maxRetries) return undefined;
	if (err.retryAfter !== undefined) {
		const ms = Math.max(0, err.retryAfter * 1000);
		return ms <= MAX_RETRY_WAIT_MS ? ms : undefined;
	}
	return Math.min(8_000, 500 * 2 ** attemptNo) + Math.floor(Math.random() * 250);
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return reject(abortedError(signal.reason));
		const onAbort = () => {
			clearTimeout(timer);
			reject(abortedError(signal?.reason));
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

function describe(meta: ResponseMeta, started: number): string {
	const parts = [`${Date.now() - started}ms`];
	if (meta.cache) parts.push(`cache=${meta.cache}`);
	if (meta.zap?.cost !== undefined) parts.push(`zap=${meta.zap.cost}`);
	if (meta.zap?.remaining !== undefined) parts.push(`zapLeft=${meta.zap.remaining}`);
	if (meta.requestId) parts.push(`id=${meta.requestId}`);
	return parts.join(" ");
}

/**
 * Send a request and return the 2xx response. Non-2xx becomes a typed ZpiError;
 * transient failures are retried with backoff (see `retryDelay`).
 */
export async function send(config: Config, opts: SendOptions): Promise<Sent> {
	const url = buildUrl(config.baseURL, opts.path, opts.query);
	const init: RequestInit = {
		method: opts.method,
		headers: buildHeaders(config, opts),
		body: opts.body === undefined ? undefined : isForm(opts.body) ? opts.body : JSON.stringify(opts.body),
	};
	const timeout = opts.timeout ?? config.timeout;
	const maxRetries = opts.retry === false ? 0 : config.maxRetries;
	const label = `${opts.method} ${opts.path}`;
	const log = config.log;

	for (let attemptNo = 0; ; attemptNo++) {
		const started = Date.now();
		log?.(`→ ${label}`);
		let error: ZpiError;
		try {
			const sent = await attempt(config, url, init, opts.signal, timeout);
			if (sent.res.ok) {
				log?.(`← ${sent.res.status} ${label} ${describe(readMeta(sent.res), started)}`);
				return sent;
			}
			let body: unknown;
			try {
				body = await readBody(sent.res);
			} catch (err) {
				throw sent.fail(err);
			} finally {
				sent.release();
			}
			error = toZpiError(sent.res.status, body, sent.res.headers);
			log?.(`← ${sent.res.status} ${label} ${error.code}: ${error.message}`);
		} catch (err) {
			error = err instanceof ZpiError ? err : new ZpiConnectionError({ code: "network_error", message: messageOf(err), cause: err });
			if (error.status === 0) log?.(`✗ ${label} ${error.code}: ${error.message}`);
		}
		const wait = retryDelay(error, attemptNo, maxRetries);
		if (wait === undefined) throw error;
		log?.(`↻ ${label} retry ${attemptNo + 1}/${maxRetries} in ${wait}ms (${error.code})`);
		await sleep(wait, opts.signal);
	}
}

/** `send`, then read the whole body. Returns the parsed body and the response metadata. */
export async function sendJson(config: Config, opts: SendOptions): Promise<{ body: unknown; meta: ResponseMeta }> {
	const sent = await send(config, opts);
	try {
		const body = await readBody(sent.res);
		return { body, meta: readMeta(sent.res, body) };
	} catch (err) {
		throw sent.fail(err);
	} finally {
		sent.release();
	}
}
