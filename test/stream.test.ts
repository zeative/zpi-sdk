import { describe, expect, it } from "vitest";
import { ZpiConnectionError, ZpiValidationError } from "../src/index";
import { fixtures } from "./fixtures";
import { client, json, mockFetch, streamed } from "./helpers";

describe("zpi.stream()", () => {
	it("yields one chunk per SSE event, split across network pieces", async () => {
		const { fetch, calls } = mockFetch(
			streamed(["data: hel", "lo\n\nevent: done\nid: 7\ndata: {\"n\":1}\n\n: keep-alive\n\n"], "text/event-stream"),
		);
		const chunks = [];
		for await (const c of client(fetch).stream("ai:chatgpt/ask", { prompt: "hi" })) chunks.push(c);
		expect(chunks.map((c) => c.data)).toEqual(["hello", '{"n":1}']);
		expect(chunks[1]?.event).toBe("done");
		expect(chunks[1]?.id).toBe("7");
		expect(chunks[1]?.json()).toEqual({ n: 1 });
		expect(calls[0]?.method).toBe("POST");
		expect(calls[0]?.body).toEqual({ stream: "true", prompt: "hi" });
		expect(calls[0]?.headers.get("accept")).toContain("text/event-stream");
	});

	it("asks for streaming unless the caller decided", async () => {
		const { fetch, calls } = mockFetch(streamed(["x"], "text/plain"));
		await client(fetch).stream("a:b/c", { stream: false }).text();
		expect(calls[0]?.body).toEqual({ stream: "false" });
	});

	it("flushes a final event that has no trailing blank line", async () => {
		const { fetch } = mockFetch(streamed(["data: last"], "text/event-stream"));
		expect(await client(fetch).stream("a:b/c").text()).toBe("last");
	});

	it("yields one chunk per NDJSON line", async () => {
		const { fetch } = mockFetch(streamed(['{"a":1}\n{"a"', ":2}\n\n", '{"a":3}'], "application/x-ndjson"));
		const rows = [];
		for await (const c of client(fetch).stream("a:b/c")) rows.push(c.json());
		expect(rows).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
	});

	it("passes plain text through as it arrives", async () => {
		const { fetch } = mockFetch(streamed(["Hel", "lo"], "text/plain; charset=utf-8"));
		const pieces = [];
		for await (const c of client(fetch).stream("a:b/c")) pieces.push(c.data);
		expect(pieces).toEqual(["Hel", "lo"]);
	});

	it("text() joins every chunk", async () => {
		const { fetch } = mockFetch(streamed(["data: a\n\n", "data: b\n\n"], "text/event-stream"));
		expect(await client(fetch).stream("a:b/c").text()).toBe("ab");
	});

	it("a non-stream endpoint yields its result as one JSON chunk", async () => {
		const { fetch } = mockFetch(json({ project: "a:b:c", data: { answer: 42 }, timestamp: "t" }));
		const all = [];
		for await (const c of client(fetch).stream("a:b/c")) all.push(c.json());
		expect(all).toEqual([{ answer: 42 }]);
	});

	it("sends nothing until it is read", async () => {
		const { fetch, calls } = mockFetch(streamed([], "text/event-stream"));
		const s = client(fetch).stream("a:b/c");
		expect(calls).toHaveLength(0);
		await s.text();
		expect(calls).toHaveLength(1);
	});

	it("can be read only once", async () => {
		const { fetch } = mockFetch(streamed(["x"], "text/plain"));
		const s = client(fetch).stream("a:b/c");
		await s.text();
		await expect(s.text()).rejects.toThrow(/only once/);
	});

	it("throws a typed error before the first chunk", async () => {
		const { fetch } = mockFetch(json(fixtures.invalidParams.body, 400));
		await expect(client(fetch).stream("a:b/c").text()).rejects.toBeInstanceOf(ZpiValidationError);
	});

	it("aborting mid-stream ends the iteration with an aborted error", async () => {
		const ctrl = new AbortController();
		const enc = new TextEncoder();
		const { fetch } = mockFetch((_url, init) => {
			const body = new ReadableStream<Uint8Array>({
				start(c) {
					c.enqueue(enc.encode("data: one\n\n"));
					init.signal?.addEventListener("abort", () => c.error(init.signal?.reason));
				},
			});
			return new Response(body, { headers: { "content-type": "text/event-stream" } });
		});
		const seen: string[] = [];
		const err = await (async () => {
			for await (const c of client(fetch).stream("a:b/c", {}, { signal: ctrl.signal })) {
				seen.push(c.data);
				ctrl.abort();
			}
		})().catch((e: unknown) => e);
		expect(seen).toEqual(["one"]);
		expect(err).toBeInstanceOf(ZpiConnectionError);
		expect((err as ZpiConnectionError).code).toBe("aborted");
	});

	it("the request timeout stops at the first byte; a long stream is not cut", async () => {
		const enc = new TextEncoder();
		const { fetch } = mockFetch(() => {
			const body = new ReadableStream<Uint8Array>({
				async start(c) {
					c.enqueue(enc.encode("a"));
					await new Promise((r) => setTimeout(r, 60));
					c.enqueue(enc.encode("b"));
					c.close();
				},
			});
			return new Response(body, { headers: { "content-type": "text/plain" } });
		});
		expect(await client(fetch, { timeout: 20 }).stream("a:b/c").text()).toBe("ab");
	});
});
