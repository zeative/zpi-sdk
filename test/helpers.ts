// Shared test doubles: a scriptable fetch and response builders.
import { Zpi } from "../src/index";
import type { ZpiOptions } from "../src/core/config";

export type Reply = Response | Error | ((url: string, init: RequestInit) => Response | Promise<Response>);

export interface Call {
	url: string;
	method: string;
	headers: Headers;
	body: unknown;
	signal?: AbortSignal | null;
}

/** Replies are used in order; the last one repeats. */
export function mockFetch(...replies: Reply[]) {
	const calls: Call[] = [];
	const queue = [...replies];
	const fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
		calls.push({
			url,
			method: init.method ?? "GET",
			headers: new Headers(init.headers),
			body: typeof init.body === "string" ? JSON.parse(init.body) : init.body,
			signal: init.signal,
		});
		const reply = queue.length > 1 ? queue.shift() : queue[0];
		if (reply === undefined) throw new Error("mockFetch: no reply queued");
		if (reply instanceof Error) throw reply;
		return typeof reply === "function" ? reply(url, init) : reply.clone();
	};
	return { fetch, calls };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", ...headers },
	});
}

/** A successful /v1 scraper response. */
export function ok(data: unknown, headers: Record<string, string> = {}): Response {
	return json({ project: "social:instagram:profile", data, timestamp: "2026-12-01T00:00:00.000Z" }, 200, headers);
}

/** A client wired to a mock fetch, with fast defaults. */
export function client(fetch: ZpiOptions["fetch"], options: ZpiOptions = {}): Zpi {
	return new Zpi({ apiKey: "zpi_test_secret", baseURL: "https://api.test", fetch, ...options });
}

/** A Response whose body is streamed in the given pieces. */
export function streamed(pieces: string[], contentType: string, status = 200): Response {
	const enc = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		start(ctrl) {
			for (const p of pieces) ctrl.enqueue(enc.encode(p));
			ctrl.close();
		},
	});
	return new Response(body, { status, headers: { "content-type": contentType } });
}

/** Never resolves until the request's signal aborts, then rejects like fetch does. */
export const hang: Reply = (_url, init) =>
	new Promise<Response>((_, reject) => {
		const signal = init.signal;
		const fail = () => reject(signal?.reason ?? new DOMException("The operation was aborted.", "AbortError"));
		if (signal?.aborted) fail();
		signal?.addEventListener("abort", fail, { once: true });
	});
