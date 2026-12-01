import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { emitParams, emitTypes, generate, mapFieldType, scanText } from "../src/codegen";
import { json } from "./helpers";

describe("emit", () => {
	it("maps schema field types", () => {
		expect(mapFieldType({ name: "a", type: "integer", required: true })).toBe("number");
		expect(mapFieldType({ name: "a", type: "url", required: true })).toBe("string");
		expect(mapFieldType({ name: "a", type: "bool", required: true })).toBe("boolean");
		expect(mapFieldType({ name: "a", type: "array", required: true })).toBe("unknown[]");
		expect(mapFieldType({ name: "a", type: "weird", required: true })).toBe("unknown");
		expect(mapFieldType({ name: "a", type: "string", required: true, enumValues: ["a", 1] })).toBe('"a" | 1');
		// Query-string enums also take the number/boolean the SDK would send as that string.
		expect(mapFieldType({ name: "a", type: "enum", required: true, enumValues: ["true", "false"] })).toBe(
			'"true" | true | "false" | false',
		);
		expect(mapFieldType({ name: "a", type: "enum", required: true, enumValues: ["720", "max"] })).toBe('"720" | 720 | "max"');
	});

	it("emits required, optional and quoted params with docs", () => {
		expect(
			emitParams([
				{ name: "username", type: "string", required: true, description: "Handle */ here" },
				{ name: "max-items", type: "number", required: false },
			]),
		).toBe('{ /** Handle *\\/ here */ username: string; "max-items"?: number; }');
		expect(emitParams([])).toBe("Record<string, unknown>");
	});

	it("emits a sorted Endpoints augmentation that stays a module", () => {
		const out = emitTypes(
			[
				{ id: "social:instagram/profile", schema: { fields: [{ name: "username", type: "string", required: true }] } },
				{ id: "finance:goldprice/latest", schema: { fields: [] } },
			],
			{ baseURL: "https://api.zapi.ink", command: "npx zpi types" },
		);
		expect(out).toContain("export {};");
		expect(out).toContain('declare module "zpi-sdk" {');
		expect(out).toContain("interface Endpoints {");
		expect(out.indexOf("finance:goldprice/latest")).toBeLessThan(out.indexOf("social:instagram/profile"));
		expect(out).toContain('"social:instagram/profile": { params: { username: string; } };');
		expect(out).toContain("npx zpi types");
	});
});

describe("scan", () => {
	it("finds literal ids in run, stream, bulk and schema calls", () => {
		const hits = scanText(`
			await zpi.run("social:instagram/profile", { username });
			await zpi.run<Foo>('social:instagram/posts', {});
			for await (const c of zpi.stream(\`ai:chatgpt/ask\`, { prompt })) {}
			await zpi.bulk.run("social:instagram/profile", items);
			await zpi.bulk.submit("downloader:tiktok/video", items);
			await zpi.catalog.schema("finance:goldprice/latest");
			await zpi.run(\`social:\${name}/profile\`);
			await zpi.run(dynamicId);
			await zpi.run("bypass-tools:encurtador/resolve/:url", { url });
		`);
		expect(Object.fromEntries([...hits].map(([k, v]) => [k, [...v].sort()]))).toEqual({
			"social:instagram": ["posts", "profile"],
			"ai:chatgpt": ["ask"],
			"downloader:tiktok": ["video"],
			"finance:goldprice": ["latest"],
			"bypass-tools:encurtador": ["resolve"],
		});
	});
});

describe("generate", () => {
	const detail = (slug: string, category: string, endpoints: string[]) =>
		json({ content: { slug, category, endpoints: endpoints.map((e) => ({ slug: e })) }, message: "OK", errors: [] });
	const schema = (fields: unknown[]) => json({ content: { fields }, message: "OK", errors: [] });

	function fakeCatalog(url: string): Response {
		if (url.endsWith("/api/scrapers/instagram")) return detail("instagram", "social", ["profile", "posts"]);
		if (url.endsWith("/endpoints/profile/schema")) return schema([{ name: "username", type: "string", required: true }]);
		if (url.endsWith("/endpoints/posts/schema")) return schema([]);
		if (url.includes("/api/scrapers/list")) {
			return json({ content: { items: [{ slug: "instagram", category: "social" }], nextCursor: null, total: 1 }, message: "OK", errors: [] });
		}
		return json({ content: null, message: "Scraper not found", errors: [] }, 404);
	}

	it("types only the endpoints the code calls and reports unknown ids", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zpi-gen-"));
		mkdirSync(join(dir, "src"));
		writeFileSync(
			join(dir, "src", "app.ts"),
			'zpi.run("social:instagram/profile", {}); zpi.run("social:instagram/nope"); zpi.run("typo:thing/x");',
		);
		const out = join(dir, "zpi.d.ts");
		const result = await generate({ scan: dir, out, baseURL: "https://api.test", fetch: async (u) => fakeCatalog(u) });
		expect(result).toEqual({ written: out, scrapers: 1, endpoints: 1, unknown: ["social:instagram/nope", "typo:thing/x"] });
		const text = readFileSync(out, "utf8");
		expect(text).toContain('"social:instagram/profile": { params: { username: string; } };');
		expect(text).not.toContain("social:instagram/posts");
		expect(text).toContain(`--scan ${dir}`);
	});

	it("--all types the whole catalog", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zpi-gen-"));
		const out = join(dir, "types", "zpi.d.ts");
		const result = await generate({ all: true, out, baseURL: "https://api.test", fetch: async (u) => fakeCatalog(u) });
		expect(result.endpoints).toBe(2);
		const text = readFileSync(out, "utf8");
		expect(text).toContain('"social:instagram/posts": { params: Record<string, unknown> };');
		expect(text).toContain("npx zpi types --all");
	});

	it("does not mistake an outage for an unknown scraper", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zpi-gen-"));
		writeFileSync(join(dir, "a.ts"), 'zpi.run("social:instagram/profile")');
		await expect(
			generate({
				scan: dir,
				out: join(dir, "zpi.d.ts"),
				baseURL: "https://api.test",
				fetch: async () => json({ content: null, message: "boom", errors: [] }, 500),
			}),
		).rejects.toThrow("boom");
	});
});
