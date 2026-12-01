import { describe, expect, it } from "vitest";
import { createMcpClient, PROTOCOL_VERSION, ZpiMcpError } from "../src/mcp";
import { ZpiAuthError, ZpiTimeoutError } from "../src/index";
import { USER_AGENT } from "../src/core/transport";
import { VERSION } from "../src/version";
import { hang, json, mockFetch } from "./helpers";

const rpc = (id: number, result: unknown, headers: Record<string, string> = {}) =>
	json({ jsonrpc: "2.0", id, result }, 200, headers);
const ack = () => new Response(null, { status: 202 });

describe("createMcpClient", () => {
	it("handshakes once, then lists tools", async () => {
		const { fetch, calls } = mockFetch(
			rpc(1, { protocolVersion: PROTOCOL_VERSION }, { "mcp-session-id": "s1" }),
			ack(),
			rpc(2, { tools: [{ name: "run_scraper" }, { name: "get_usage" }] }),
		);
		const mcp = createMcpClient({ apiKey: "zpi_k", baseURL: "https://api.test", fetch });
		const tools = await mcp.listTools();
		expect(tools.map((t) => t.name)).toEqual(["run_scraper", "get_usage"]);
		expect(calls.map((c) => (c.body as { method: string }).method)).toEqual([
			"initialize",
			"notifications/initialized",
			"tools/list",
		]);
		const init = calls[0];
		expect(init?.url).toBe("https://api.test/mcp");
		expect(init?.headers.get("x-api-key")).toBe("zpi_k");
		expect(init?.headers.get("user-agent")).toBe(USER_AGENT);
		expect(init?.headers.get("mcp-protocol-version")).toBe(PROTOCOL_VERSION);
		expect((init?.body as { params: { clientInfo: { version: string } } }).params.clientInfo.version).toBe(VERSION);
		// The session the server issued rides every later call.
		expect(calls[2]?.headers.get("mcp-session-id")).toBe("s1");
	});

	it("calls a tool and returns its result, also from an SSE answer", async () => {
		const sse = new Response(
			`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 3, result: { content: [{ type: "text", text: "ok" }] } })}\n\n`,
			{ headers: { "content-type": "text/event-stream" } },
		);
		const { fetch, calls } = mockFetch(rpc(1, {}), ack(), sse);
		const mcp = createMcpClient({ apiKey: "k", baseURL: "https://api.test", fetch });
		const out = await mcp.callTool("search_scrapers", { query: "instagram" });
		expect(out.content[0]?.text).toBe("ok");
		expect(calls[2]?.body).toMatchObject({ method: "tools/call", params: { name: "search_scrapers", arguments: { query: "instagram" } } });
	});

	it("turns a JSON-RPC error into ZpiMcpError", async () => {
		const { fetch } = mockFetch(rpc(1, {}), ack(), json({ jsonrpc: "2.0", id: 3, error: { code: -32602, message: "bad args", data: { x: 1 } } }));
		const mcp = createMcpClient({ apiKey: "k", baseURL: "https://api.test", fetch });
		const err = (await mcp.callTool("run_scraper").catch((e: unknown) => e)) as ZpiMcpError;
		expect(err).toBeInstanceOf(ZpiMcpError);
		expect(err.rpcCode).toBe(-32602);
		expect(err.message).toBe("bad args");
		expect(err.data).toEqual({ x: 1 });
	});

	it("maps HTTP errors like the core client", async () => {
		const { fetch } = mockFetch(json({ content: null, message: "API key required", errors: [] }, 401));
		const mcp = createMcpClient({ apiKey: "k", baseURL: "https://api.test", fetch });
		await expect(mcp.listTools()).rejects.toBeInstanceOf(ZpiAuthError);
	});

	it("has a timeout and never retries (a repeated tools/call would run twice)", async () => {
		const { fetch, calls } = mockFetch(hang);
		const mcp = createMcpClient({ apiKey: "k", baseURL: "https://api.test", fetch, timeout: 20 });
		await expect(mcp.listTools()).rejects.toBeInstanceOf(ZpiTimeoutError);
		expect(calls).toHaveLength(1);
	});

	it("retries the handshake on the next call after a failure", async () => {
		const { fetch, calls } = mockFetch(
			json({ content: null, message: "down", errors: [] }, 500),
			rpc(1, {}),
			ack(),
			rpc(3, { tools: [] }),
		);
		const mcp = createMcpClient({ apiKey: "k", baseURL: "https://api.test", fetch });
		await expect(mcp.listTools()).rejects.toThrow("down");
		expect(await mcp.listTools()).toEqual([]);
		expect(calls).toHaveLength(4);
	});
});
