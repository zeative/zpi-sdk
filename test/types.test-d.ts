import { describe, expectTypeOf, it } from "vitest";
import { Zpi } from "../src/index";
import type { BulkJob, CacheStatus, ParamsOf, ResultOf } from "../src/index";

// What `npx zpi types` generates, plus a hand-declared result.
declare module "../src/types" {
	interface Endpoints {
		"social:instagram/profile": { params: { username: string; full?: boolean } };
		"finance:goldprice/latest": { params: Record<string, unknown> };
		"temp-mail:mail-gw/create": { params: Record<string, unknown>; result: { address: string } };
	}
}

const zpi = new Zpi({ apiKey: "zpi_test" });

// Only `any` distributes into both branches.
type IsAny<T> = 0 extends 1 & T ? true : false;

describe("typed endpoints", () => {
	it("checks params against the generated schema", () => {
		void zpi.run("social:instagram/profile", { username: "x" });
		// @ts-expect-error username is required
		void zpi.run("social:instagram/profile", {});
		// @ts-expect-error params are required when a field is
		void zpi.run("social:instagram/profile");
		// @ts-expect-error unknown param
		void zpi.run("social:instagram/profile", { username: "x", nope: 1 });
		expectTypeOf<ParamsOf<"social:instagram/profile">>().toEqualTypeOf<{ username: string; full?: boolean }>();
	});

	it("params are optional when nothing is required", () => {
		void zpi.run("finance:goldprice/latest");
	});

	it("a declared result types the data; otherwise it is any", async () => {
		const mail = await zpi.run("temp-mail:mail-gw/create");
		expectTypeOf(mail).toEqualTypeOf<{ address: string }>();
		const profile = await zpi.run("social:instagram/profile", { username: "x" });
		expectTypeOf<IsAny<typeof profile>>().toEqualTypeOf<true>();
		expectTypeOf<IsAny<ResultOf<"not:generated/x">>>().toEqualTypeOf<true>();
	});

	it("ids that were not generated still work, with plain params", async () => {
		const other = await zpi.run("other:scraper/endpoint", { anything: 1 });
		expectTypeOf<IsAny<typeof other>>().toEqualTypeOf<true>();
	});

	it("withMeta keeps the data type", async () => {
		const { data, meta } = await zpi.run("temp-mail:mail-gw/create").withMeta();
		expectTypeOf(data).toEqualTypeOf<{ address: string }>();
		expectTypeOf(meta.cache).toEqualTypeOf<CacheStatus | undefined>();
	});

	it("an annotation types an undeclared result", async () => {
		const typed: { price: number } = await zpi.run("finance:goldprice/latest");
		expectTypeOf(typed).toEqualTypeOf<{ price: number }>();
	});

	it("bulk inputs follow the endpoint's params", async () => {
		const job = await zpi.bulk.run("temp-mail:mail-gw/create", [{}]);
		expectTypeOf(job).toEqualTypeOf<BulkJob<{ address: string }>>();
		void zpi.bulk.run("social:instagram/profile", [{ username: "a" }, "https://instagram.com/b"]);
		// @ts-expect-error bulk items are checked too
		void zpi.bulk.run("social:instagram/profile", [{ user: "a" }]);
	});

	it("stream chunks are typed", async () => {
		for await (const c of zpi.stream("social:instagram/profile", { username: "x" })) {
			expectTypeOf(c.data).toEqualTypeOf<string>();
		}
	});
});
