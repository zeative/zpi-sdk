import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { fixtures } from "./fixtures";
import { client, json, mockFetch } from "./helpers";

const KEY = "zpi_test_secret";

describe("the API key never leaks", () => {
	it("not through JSON.stringify or console.log of the client", () => {
		const zpi = client(mockFetch(json({})).fetch);
		expect(JSON.stringify(zpi)).toBe("{}");
		expect(inspect(zpi, { depth: 5 })).not.toContain(KEY);
	});

	it("not through any error", async () => {
		for (const f of Object.values(fixtures)) {
			const { fetch } = mockFetch(json(f.body, f.status, f.headers));
			const err = await client(fetch, { maxRetries: 0 })
				.run("a:b/c")
				.catch((e: unknown) => e);
			expect(JSON.stringify(err)).not.toContain(KEY);
			expect(inspect(err, { depth: 5 })).not.toContain(KEY);
		}
	});

	it("not through a network error", async () => {
		const { fetch } = mockFetch(new TypeError("fetch failed"));
		const err = await client(fetch, { maxRetries: 0 })
			.run("a:b/c")
			.catch((e: unknown) => e);
		expect(inspect(err, { depth: 5 })).not.toContain(KEY);
	});
});
