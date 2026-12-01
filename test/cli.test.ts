import { afterEach, describe, expect, it, vi } from "vitest";
import { main, parseArgs, parseParams, USAGE } from "../src/cli";
import { VERSION } from "../src/version";
import { fixtures } from "./fixtures";
import { json, mockFetch, ok } from "./helpers";

afterEach(() => vi.unstubAllEnvs());

function io(fetch?: (u: string, i: RequestInit) => Promise<Response>) {
	const out: string[] = [];
	const err: string[] = [];
	return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t), fetch }, out, err };
}

const content = (c: unknown) => json({ content: c, message: "OK", errors: [] });

describe("argument parsing", () => {
	it("splits command, positionals and flags", () => {
		expect(parseArgs(["run", "a:b/c", "q=x", "--meta", "--ttl", "60", "--base=https://x.y"])).toEqual({
			command: "run",
			positional: ["a:b/c", "q=x"],
			flags: { meta: true, ttl: "60", base: "https://x.y" },
		});
	});

	it("rejects unknown flags", () => {
		expect(() => parseArgs(["run", "--nope"])).toThrow("unknown option --nope");
	});

	it("key=value is a string, key:=value is JSON", () => {
		expect(parseParams(["q=hello world", "limit:=10", "deep:=true", "tags:=[\"a\"]", "url=https://x.y/?a=b"])).toEqual({
			q: "hello world",
			limit: 10,
			deep: true,
			tags: ["a"],
			url: "https://x.y/?a=b",
		});
		expect(() => parseParams(["limit:=ten"])).toThrow(/must be JSON/);
		expect(() => parseParams(["oops"])).toThrow(/key=value/);
	});
});

describe("zpi CLI", () => {
	it("prints help and version", async () => {
		const h = io();
		expect(await main([], h.io)).toBe(0);
		expect(h.out.join("")).toBe(USAGE);
		const v = io();
		expect(await main(["--version"], v.io)).toBe(0);
		expect(v.out.join("")).toBe(`${VERSION}\n`);
	});

	it("run prints the result as JSON, and --meta to stderr", async () => {
		vi.stubEnv("ZPI_API_KEY", "zpi_cli");
		const { fetch, calls } = mockFetch(ok({ followers: 7 }, { "x-cache": "MISS", "x-zap-cost": "2", "x-request-id": "01J" }));
		const t = io(fetch);
		expect(await main(["run", "social:instagram/profile", "username=instagram", "--meta"], t.io)).toBe(0);
		expect(JSON.parse(t.out.join(""))).toEqual({ followers: 7 });
		expect(t.err.join("")).toContain("cache=MISS  zap=2  id=01J");
		expect(calls[0]?.body).toEqual({ username: "instagram" });
		expect(calls[0]?.url).toBe("https://api.zapi.ink/v1/social:instagram/profile");
	});

	it("run without a key says how to set one", async () => {
		vi.stubEnv("ZPI_API_KEY", "");
		vi.stubEnv("ZPI_BASE_URL", "");
		const t = io(mockFetch(ok({})).fetch);
		expect(await main(["run", "a:b/c"], t.io)).toBe(1);
		expect(t.err.join("")).toMatch(/ZPI_API_KEY.*\[missing_api_key\]/);
	});

	it("run reports API errors with their code and request id", async () => {
		vi.stubEnv("ZPI_API_KEY", "zpi_cli");
		const t = io(mockFetch(json(fixtures.planGate.body, 403, { "x-request-id": "01JERR" })).fetch);
		expect(await main(["run", "a:b/c"], t.io)).toBe(1);
		expect(t.err.join("")).toBe("zpi: This endpoint requires the Pro plan. [plan_upgrade_required] (request 01JERR)\n");
	});

	it("search lists scraper ids and suggests the next step, without a key", async () => {
		vi.stubEnv("ZPI_API_KEY", "");
		const { fetch, calls } = mockFetch(
			content({
				items: [{ slug: "instagram", category: "social", displayName: "Instagram", endpointCount: 4 }],
				nextCursor: null,
				total: 1,
			}),
		);
		const t = io(fetch);
		expect(await main(["search", "insta"], t.io)).toBe(0);
		const text = t.out.join("");
		expect(text).toContain("social:instagram  Instagram  4 endpoints");
		expect(text).toContain("Next: npx zpi schema social:instagram");
		expect(calls[0]?.url).toContain("q=insta");
	});

	it("schema of a scraper lists endpoint ids", async () => {
		const { fetch } = mockFetch(
			content({
				slug: "instagram",
				category: "social",
				displayName: "Instagram",
				description: "Profiles and posts",
				endpoints: [{ slug: "profile", displayName: "Profile", enabled: true, minPlan: null }],
			}),
		);
		const t = io(fetch);
		expect(await main(["schema", "social:instagram"], t.io)).toBe(0);
		expect(t.out.join("")).toContain("social:instagram/profile  Profile");
	});

	it("schema of an endpoint lists params and a ready-to-run example", async () => {
		const { fetch } = mockFetch(
			content({ fields: [{ name: "username", type: "string", required: true, description: "Handle", example: "instagram" }] }),
		);
		const t = io(fetch);
		expect(await main(["schema", "social:instagram/profile"], t.io)).toBe(0);
		const text = t.out.join("");
		expect(text).toContain("username  string  required  Handle");
		expect(text).toContain("Next: npx zpi run social:instagram/profile username=instagram");
	});

	it("unknown commands exit 2 with usage", async () => {
		const t = io();
		expect(await main(["frobnicate"], t.io)).toBe(2);
		expect(t.err.join("")).toContain('unknown command "frobnicate"');
	});
});
