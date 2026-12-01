import { afterEach, describe, expect, it, vi } from "vitest";
import { Zpi, ZpiAuthError } from "../src/index";
import { DEFAULT_BASE_URL, DEFAULT_TIMEOUT, resolveConfig } from "../src/core/config";
import { readEnv } from "../src/core/env";
import { mockFetch, ok } from "./helpers";

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("client configuration", () => {
	it("reads the key from ZPI_API_KEY when none is passed", async () => {
		vi.stubEnv("ZPI_API_KEY", "zpi_from_env");
		const { fetch, calls } = mockFetch(ok({}));
		await new Zpi({ fetch }).run("a:b/c");
		expect(calls[0]?.headers.get("x-api-key")).toBe("zpi_from_env");
	});

	it("prefers an explicit key over the environment", async () => {
		vi.stubEnv("ZPI_API_KEY", "zpi_from_env");
		const { fetch, calls } = mockFetch(ok({}));
		await new Zpi({ apiKey: "zpi_explicit", fetch }).run("a:b/c");
		expect(calls[0]?.headers.get("x-api-key")).toBe("zpi_explicit");
	});

	it("explains how to fix a missing key", () => {
		vi.stubEnv("ZPI_API_KEY", "");
		vi.stubEnv("ZPI_BASE_URL", "");
		expect(() => new Zpi()).toThrow(ZpiAuthError);
		expect(() => new Zpi()).toThrow(/ZPI_API_KEY/);
	});

	it("allows no key behind a custom baseURL (your proxy holds it)", async () => {
		vi.stubEnv("ZPI_API_KEY", "");
		const { fetch, calls } = mockFetch(ok({}));
		await new Zpi({ baseURL: "https://proxy.example.com/zapi/", fetch }).run("a:b/c");
		expect(calls[0]?.url).toBe("https://proxy.example.com/zapi/v1/a:b/c");
		expect(calls[0]?.headers.has("x-api-key")).toBe(false);
	});

	it("defaults to api.zapi.ink and a timeout above the server's longest run", () => {
		vi.stubEnv("ZPI_BASE_URL", "");
		const c = resolveConfig({ apiKey: "k" });
		expect(c.baseURL).toBe(DEFAULT_BASE_URL);
		expect(DEFAULT_BASE_URL).toBe("https://api.zapi.ink");
		expect(c.timeout).toBe(DEFAULT_TIMEOUT);
		expect(DEFAULT_TIMEOUT).toBeGreaterThan(170_000);
		expect(c.maxRetries).toBe(2);
	});

	it("reads ZPI_BASE_URL", () => {
		vi.stubEnv("ZPI_BASE_URL", "https://staging.example.com");
		expect(resolveConfig({ apiKey: "k" }).baseURL).toBe("https://staging.example.com");
	});

	it.each([
		[{ timeout: 0 }, /timeout/],
		[{ timeout: Number.NaN }, /timeout/],
		[{ maxRetries: -1 }, /maxRetries/],
		[{ maxRetries: 1.5 }, /maxRetries/],
		[{ baseURL: "api.zapi.ink" }, /baseURL/],
	])("rejects %o with a clear message", (opts, msg) => {
		expect(() => resolveConfig({ apiKey: "k", ...opts })).toThrow(msg);
	});

	it("calls the global fetch as a plain function (no Illegal invocation in browsers)", async () => {
		let receiver: unknown = "unset";
		vi.stubGlobal(
			"fetch",
			function (this: unknown) {
				receiver = this;
				return Promise.resolve(ok({}));
			},
		);
		await new Zpi({ apiKey: "k" }).run("a:b/c");
		expect(receiver).toBeUndefined();
	});

	it("logs requests with debug, never the key", async () => {
		const lines: string[] = [];
		const { fetch } = mockFetch(ok({}, { "x-cache": "HIT", "x-zap-cost": "2", "x-request-id": "01J" }));
		await new Zpi({ apiKey: "zpi_secret_value", fetch, debug: (l) => lines.push(l) }).run("a:b/c");
		expect(lines[0]).toBe("→ POST /v1/a:b/c");
		expect(lines[1]).toMatch(/^← 200 POST \/v1\/a:b\/c \d+ms cache=HIT zap=2 id=01J$/);
		expect(lines.join("\n")).not.toContain("zpi_secret_value");
	});

	it("turns debug on from ZPI_DEBUG", () => {
		vi.stubEnv("ZPI_DEBUG", "1");
		expect(resolveConfig({ apiKey: "k" }).log).toBeTypeOf("function");
		vi.stubEnv("ZPI_DEBUG", "0");
		expect(resolveConfig({ apiKey: "k" }).log).toBeUndefined();
	});

	it("reading env never throws, whatever the host exposes", () => {
		vi.stubGlobal(
			"process",
			new Proxy(
				{},
				{
					get() {
						throw new Error("no process here");
					},
				},
			),
		);
		expect(readEnv("ZPI_API_KEY")).toBeUndefined();
	});
});
