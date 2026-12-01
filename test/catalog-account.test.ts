import { describe, expect, it } from "vitest";
import { ZpiNotFoundError } from "../src/index";
import { client, json, mockFetch } from "./helpers";

const content = (c: unknown) => json({ content: c, message: "OK", errors: [] });

describe("zpi.catalog", () => {
	it("list maps category to the API's cat param and unwraps content", async () => {
		const page = { items: [{ slug: "instagram", category: "social" }], nextCursor: null, total: 1 };
		const { fetch, calls } = mockFetch(content(page));
		expect(await client(fetch).catalog.list({ q: "insta", category: "social", limit: 5 })).toEqual(page);
		expect(calls[0]?.method).toBe("GET");
		expect(calls[0]?.url).toBe("https://api.test/api/scrapers/list?q=insta&cat=social&limit=5");
	});

	it("all walks every page", async () => {
		const { fetch, calls } = mockFetch(
			content({ items: [{ slug: "a" }, { slug: "b" }], nextCursor: "c2", total: 3 }),
			content({ items: [{ slug: "c" }], nextCursor: null, total: 3 }),
		);
		const slugs: string[] = [];
		for await (const s of client(fetch).catalog.all({ category: "social" })) slugs.push(s.slug);
		expect(slugs).toEqual(["a", "b", "c"]);
		expect(calls[1]?.url).toContain("cursor=c2");
	});

	it.each(["social:instagram", "social:instagram/profile", "instagram"])("get(%s) reads the bare slug", async (id) => {
		const { fetch, calls } = mockFetch(content({ slug: "instagram", endpoints: [] }));
		await client(fetch).catalog.get(id);
		expect(calls[0]?.url).toBe("https://api.test/api/scrapers/instagram");
	});

	it("schema takes an endpoint id", async () => {
		const { fetch, calls } = mockFetch(content({ fields: [{ name: "username", type: "string", required: true }] }));
		const s = await client(fetch).catalog.schema("social:instagram/profile");
		expect(s.fields[0]?.name).toBe("username");
		expect(calls[0]?.url).toBe("https://api.test/api/public/scrapers/instagram/endpoints/profile/schema");
	});

	it("categories and stats", async () => {
		const { fetch, calls } = mockFetch(content([{ slug: "social" }]), content({ requests: 9, successRate: 99.5 }));
		const zpi = client(fetch);
		expect(await zpi.catalog.categories()).toEqual([{ slug: "social" }]);
		expect(await zpi.catalog.stats("social:instagram")).toEqual({ requests: 9, successRate: 99.5 });
		expect(calls.map((c) => c.url)).toEqual([
			"https://api.test/api/public/categories",
			"https://api.test/api/public/scrapers/instagram/stats",
		]);
	});

	it("a missing scraper is a ZpiNotFoundError", async () => {
		const { fetch } = mockFetch(json({ content: null, message: "Scraper not found", errors: [] }, 404));
		await expect(client(fetch).catalog.get("nope:nope")).rejects.toBeInstanceOf(ZpiNotFoundError);
	});
});

describe("zpi.account() and zpi.usage()", () => {
	it("account reads GET /v1/account", async () => {
		const account = {
			tier: "pro",
			purchasedTier: "pro",
			planStatus: "active",
			planExpiresAt: "2027-01-01T00:00:00.000Z",
			apiKey: { name: "default", keyPrefix: "zpi_abc123", enabled: true },
		};
		const { fetch, calls } = mockFetch(json({ data: account, timestamp: "t" }));
		expect(await client(fetch).account()).toEqual(account);
		expect(calls[0]?.method).toBe("GET");
		expect(calls[0]?.url).toBe("https://api.test/v1/account");
		expect(calls[0]?.headers.get("x-api-key")).toBe("zpi_test_secret");
	});

	it("usage reads GET /v1/usage", async () => {
		const usage = {
			quota: { tier: "pro", unit: "zap", used: 20, limit: 100, remaining: 80, resetAt: "2027-01-01T00:00:00.000Z" },
			rateLimit: { perMinute: { used: 1, limit: 60, remaining: 59 } },
			summary: { totalRequests: 1, requests24h: 1, errors24h: 0, successRate24h: 100 },
		};
		const { fetch, calls } = mockFetch(json({ data: usage, timestamp: "t" }));
		expect(await client(fetch).usage()).toEqual(usage);
		expect(calls[0]?.url).toBe("https://api.test/v1/usage");
	});
});
