// A small MCP client for Zapi's remote MCP server (Streamable HTTP, JSON-RPC).
// Rides the same transport as the core client: timeouts, User-Agent, key, error
// mapping. JSON-RPC calls are not retried: a repeated tools/call would run twice.
import { resolveConfig, type ZpiOptions } from "../core/config";
import { ZpiError } from "../core/errors";
import { createSseParser } from "../core/sse";
import { readBody, send } from "../core/transport";
import { isObj, obj, str } from "../core/util";
import type { RequestOptions } from "../types";
import { VERSION } from "../version";

/** MCP protocol version this client speaks. */
export const PROTOCOL_VERSION = "2025-06-18";

export interface McpTool {
	name: string;
	description?: string;
	inputSchema?: unknown;
	annotations?: Record<string, unknown>;
}

export interface McpToolResult {
	content: Array<{ type: string; text?: string; [key: string]: unknown }>;
	structuredContent?: unknown;
	/** `true` when the tool reports a failure (e.g. a scraper error). */
	isError?: boolean;
}

export interface McpClient {
	/** Every tool the server offers. */
	listTools(options?: RequestOptions): Promise<McpTool[]>;
	/**
	 * Call a tool by name.
	 * @example const out = await mcp.callTool("search_scrapers", { query: "instagram" });
	 */
	callTool(name: string, args?: Record<string, unknown>, options?: RequestOptions): Promise<McpToolResult>;
}

/** The server answered with a JSON-RPC error. */
export class ZpiMcpError extends ZpiError {
	override name = "ZpiMcpError";
	/** The JSON-RPC error code, e.g. `-32602`. */
	readonly rpcCode?: number;
	readonly data?: unknown;
	constructor(message: string, rpcCode: number | undefined, data: unknown, raw: unknown) {
		super({ code: "mcp_error", message, raw });
		this.rpcCode = rpcCode;
		this.data = data;
	}
}

interface RpcMessage {
	jsonrpc: "2.0";
	id?: number;
	method: string;
	params?: unknown;
}

function resultOf(message: unknown): unknown {
	const m = obj(message);
	if (isObj(m.error)) {
		const e = m.error;
		throw new ZpiMcpError(
			str(e.message) ?? "MCP error",
			typeof e.code === "number" ? e.code : undefined,
			e.data,
			m.error,
		);
	}
	return m.result;
}

// In an SSE answer, the frame whose id matches ours is the response.
function pickFromSse(text: string, id: number | undefined): unknown {
	const parser = createSseParser();
	const frames = [...parser.push(text), ...parser.flush()];
	const messages: unknown[] = [];
	for (const f of frames) {
		try {
			messages.push(JSON.parse(f.data));
		} catch {
			// not a JSON-RPC frame
		}
	}
	return (
		messages.find((m) => obj(m).id === id) ??
		[...messages].reverse().find((m) => "result" in obj(m) || "error" in obj(m))
	);
}

/**
 * @example
 * import { createMcpClient } from "zpi-sdk/mcp";
 *
 * const mcp = createMcpClient(); // reads ZPI_API_KEY
 * const tools = await mcp.listTools();
 */
export function createMcpClient(options: ZpiOptions = {}): McpClient {
	const config = resolveConfig(options);
	let sessionId: string | undefined;
	let nextId = 1;
	let ready: Promise<void> | undefined;

	async function rpc(message: RpcMessage, opts: RequestOptions = {}): Promise<unknown> {
		const sent = await send(config, {
			method: "POST",
			path: "/mcp",
			body: message,
			accept: "application/json, text/event-stream",
			headers: {
				...opts.headers,
				"mcp-protocol-version": PROTOCOL_VERSION,
				...(sessionId ? { "mcp-session-id": sessionId } : {}),
			},
			retry: false,
			signal: opts.signal,
			timeout: opts.timeout,
		});
		try {
			sessionId = sent.res.headers.get("mcp-session-id") ?? sessionId;
			if (message.id === undefined || sent.res.status === 202) return undefined;
			if ((sent.res.headers.get("content-type") ?? "").includes("text/event-stream")) {
				return resultOf(pickFromSse(await sent.res.text(), message.id));
			}
			return resultOf(await readBody(sent.res));
		} catch (err) {
			throw err instanceof ZpiError ? err : sent.fail(err);
		} finally {
			sent.release();
		}
	}

	const request = (method: string, params: unknown, opts?: RequestOptions) =>
		rpc({ jsonrpc: "2.0", id: nextId++, method, params }, opts);

	// Handshake once, lazily; a failed one is retried by the next call.
	function initialize(opts?: RequestOptions): Promise<void> {
		ready ??= (async () => {
			await request(
				"initialize",
				{ protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "zpi-sdk", version: VERSION } },
				opts,
			);
			await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, opts);
		})().catch((err) => {
			ready = undefined;
			throw err;
		});
		return ready;
	}

	return {
		async listTools(opts) {
			await initialize(opts);
			const tools = obj(await request("tools/list", {}, opts)).tools;
			return Array.isArray(tools) ? (tools as McpTool[]) : [];
		},
		async callTool(name, args = {}, opts) {
			await initialize(opts);
			const result = obj(await request("tools/call", { name, arguments: args }, opts));
			return { content: [], ...result } as McpToolResult;
		},
	};
}
