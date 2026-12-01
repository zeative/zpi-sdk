// zpi.stream(): one uniform chunk shape for SSE, NDJSON and plain-text bodies.
// Reads with body.getReader(), which streams incrementally on every runtime
// (`for await` over a body does not work in Safari).
import type { Config } from "../core/config";
import { ZpiError } from "../core/errors";
import { createSseParser } from "../core/sse";
import { readBody, send, type SendOptions } from "../core/transport";
import { isObj } from "../core/util";

/** One piece of a streamed response. */
export interface StreamChunk {
	/** The chunk's text: an SSE event's data, one NDJSON line, or a run of plain text. */
	data: string;
	/** The SSE event name, when the server named one. */
	event?: string;
	/** The SSE event id, when the server sent one. */
	id?: string;
	/** Parse `data` as JSON. */
	// biome-ignore lint/suspicious/noExplicitAny: caller-chosen shape
	json<T = any>(): T;
}

function chunk(data: string, event?: string, id?: string): StreamChunk {
	const c: StreamChunk = { data, json: () => JSON.parse(data) };
	if (event !== undefined) c.event = event;
	if (id !== undefined) c.id = id;
	return c;
}

/**
 * The result of `zpi.stream()`. Iterate it once with `for await`, or collect it
 * with `.text()`. Nothing is sent until you start reading.
 */
export class ZpiStream implements AsyncIterable<StreamChunk> {
	readonly #config: Config;
	readonly #request: SendOptions;
	#started = false;

	constructor(config: Config, request: SendOptions) {
		this.#config = config;
		this.#request = request;
	}

	/** Read the whole stream and join every chunk's `data`. */
	async text(): Promise<string> {
		let out = "";
		for await (const c of this) out += c.data;
		return out;
	}

	async *[Symbol.asyncIterator](): AsyncGenerator<StreamChunk> {
		if (this.#started) throw new TypeError("zpi-sdk: a stream can be read only once. Call zpi.stream() again.");
		this.#started = true;

		// Retried like any call until the first byte; never after.
		const sent = await send(this.#config, this.#request);
		sent.stopTimer();
		try {
			const type = sent.res.headers.get("content-type") ?? "";
			// Not a stream endpoint after all: hand over its result as one chunk.
			if (type.includes("application/json")) {
				const body = await readBody(sent.res);
				const data = isObj(body) && "data" in body ? body.data : body;
				yield chunk(typeof data === "string" ? data : JSON.stringify(data));
				return;
			}
			const reader = sent.res.body?.getReader();
			if (!reader) return;
			const decoder = new TextDecoder();
			const sse = type.includes("text/event-stream") ? createSseParser() : undefined;
			const lines = !sse && /ndjson|jsonl|json-seq/.test(type);
			let pending = "";
			try {
				for (;;) {
					const { done, value } = await reader.read();
					const text = done ? decoder.decode() : decoder.decode(value, { stream: true });
					if (sse) {
						for (const ev of sse.push(text)) yield chunk(ev.data, ev.event, ev.id);
						if (done) for (const ev of sse.flush()) yield chunk(ev.data, ev.event, ev.id);
					} else if (lines) {
						pending += text;
						const parts = pending.split("\n");
						pending = done ? "" : (parts.pop() ?? "");
						for (const line of parts) if (line.trim()) yield chunk(line.replace(/\r$/, ""));
					} else if (text) {
						yield chunk(text);
					}
					if (done) break;
				}
			} finally {
				// Leaving early (break / throw in the loop body) cancels the download.
				await reader.cancel().catch(() => {});
			}
		} catch (err) {
			throw err instanceof ZpiError ? err : sent.fail(err);
		} finally {
			sent.release();
		}
	}
}
