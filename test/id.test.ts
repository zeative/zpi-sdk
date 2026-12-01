import { describe, expect, it } from "vitest";
import { parseId, pathOf, sourceOf } from "../src/core/id";

describe("endpoint ids", () => {
	it.each([
		["social:instagram/profile", "/v1/social:instagram/profile"],
		["/social:instagram/profile/", "/v1/social:instagram/profile"],
		["/v1/social:instagram/profile", "/v1/social:instagram/profile"],
		["https://api.zapi.ink/v1/social:instagram/profile", "/v1/social:instagram/profile"],
		["https://api.zapi.ink/v1/social:instagram/profile?username=x", "/v1/social:instagram/profile"],
		["bypass-tools:encurtador/resolve/:url", "/v1/bypass-tools:encurtador/resolve"],
		["finance:goldprice/article/gold hits", "/v1/finance:goldprice/article/gold%20hits"],
		["instagram/profile", "/v1/instagram/profile"],
	])("%s → %s", (id, path) => {
		expect(pathOf(parseId(id))).toBe(path);
	});

	it("splits source and endpoint", () => {
		expect(parseId("social:instagram/profile")).toEqual({ source: "social:instagram", endpoint: "profile", rest: undefined });
	});

	it.each(["social:instagram", "", "/", "   "])("rejects %j with an example of a valid id", (id) => {
		expect(() => parseId(id)).toThrow(/social:instagram\/profile/);
	});

	it("finds the source of a scraper or endpoint id", () => {
		expect(sourceOf("social:instagram")).toBe("social:instagram");
		expect(sourceOf("social:instagram/profile")).toBe("social:instagram");
		expect(sourceOf("/v1/social:instagram/profile")).toBe("social:instagram");
	});
});
