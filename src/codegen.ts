/// <reference types="node" />
// `zpi-sdk/codegen`: generate `Endpoints` types from the live catalog. Node-only;
// fs/path live here, never in the root bundle.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { emitTypes, type EmitEndpoint } from "./codegen/emit";
import { type ScanHits, scanSource } from "./codegen/scan";
import { resolveConfig } from "./core/config";
import { ZpiNotFoundError } from "./core/errors";
import { createCatalog, type EndpointSchema } from "./resources/catalog";

export const DEFAULT_OUT = "./zpi.d.ts";

export interface GenerateOptions {
	/** Where to write the declaration file. Default `./zpi.d.ts`. */
	out?: string;
	/** Directory to scan for the endpoint ids your code calls. Default `"."`. Ignored with `all`. */
	scan?: string;
	/** Emit the whole catalog instead of what the code calls. */
	all?: boolean;
	/** Keep only scrapers whose `category:slug` contains this text. */
	filter?: string;
	/** API origin. Default `ZPI_BASE_URL`, else `https://api.zapi.ink`. */
	baseURL?: string;
	fetch?: (input: string, init: RequestInit) => Promise<Response>;
	/** Called for each non-fatal problem (an endpoint whose schema could not be read). */
	onWarning?: (message: string) => void;
}

export interface GenerateResult {
	written: string;
	scrapers: number;
	endpoints: number;
	/** Ids found in the code that the catalog does not know (typos, removed endpoints). */
	unknown: string[];
}

const POOL = 5;

async function pooled<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const run = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await worker(items[i] as T);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
	return out;
}

/**
 * Write a declaration file that types `zpi.run()` for the endpoints you use.
 * @example await generate({ scan: "src", out: "src/zpi.d.ts" });
 */
export async function generate(options: GenerateOptions = {}): Promise<GenerateResult> {
	// The catalog is public: no key needed, so a placeholder satisfies config.
	const config = resolveConfig({ apiKey: "codegen", baseURL: options.baseURL, fetch: options.fetch });
	const catalog = createCatalog(config);
	const out = options.out ?? DEFAULT_OUT;
	const warn = options.onWarning ?? (() => {});

	const hits: ScanHits | undefined = options.all ? undefined : scanSource(options.scan ?? ".");
	const wanted = new Map<string, Set<string> | undefined>();
	if (hits) {
		for (const [source, endpoints] of hits) wanted.set(source, endpoints);
	} else {
		for await (const item of catalog.all()) wanted.set(`${item.category}:${item.slug}`, undefined);
	}

	const needle = options.filter?.toLowerCase();
	const unknown: string[] = [];
	const emitted: EmitEndpoint[] = [];
	let scrapers = 0;

	for (const [source, endpoints] of wanted) {
		if (needle && !source.toLowerCase().includes(needle)) continue;
		let detail: Awaited<ReturnType<typeof catalog.get>>;
		try {
			detail = await catalog.get(source);
		} catch (err) {
			// Only "no such scraper" is a finding; an outage must not pass for one.
			if (!(err instanceof ZpiNotFoundError)) throw err;
			for (const ep of endpoints ?? []) unknown.push(`${source}/${ep}`);
			continue;
		}
		const key = `${detail.category}:${detail.slug}`;
		const known = new Set((detail.endpoints ?? []).map((e) => e.slug));
		const slugs = endpoints ? [...endpoints] : [...known];
		for (const s of slugs) if (!known.has(s)) unknown.push(`${source}/${s}`);
		const valid = slugs.filter((s) => known.has(s));
		if (valid.length === 0) continue;
		scrapers++;
		const schemas = await pooled(valid, POOL, async (slug): Promise<EndpointSchema> => {
			try {
				const schema = await catalog.schema(`${key}/${slug}`);
				return schema?.fields ? schema : { fields: [] };
			} catch {
				warn(`could not read the schema of ${key}/${slug}; its params stay untyped`);
				return { fields: [] };
			}
		});
		valid.forEach((slug, i) => emitted.push({ id: `${key}/${slug}`, schema: schemas[i] ?? { fields: [] } }));
	}

	const command = [
		"npx zpi types",
		options.all ? "--all" : options.scan && options.scan !== "." ? `--scan ${options.scan}` : "",
		options.filter ? `--filter ${options.filter}` : "",
		out === DEFAULT_OUT ? "" : `--out ${out}`,
	]
		.filter(Boolean)
		.join(" ");

	mkdirSync(dirname(out), { recursive: true });
	writeFileSync(out, emitTypes(emitted, { baseURL: config.baseURL, command }), "utf8");
	return { written: out, scrapers, endpoints: emitted.length, unknown: unknown.sort() };
}

export { emitParams, emitTypes, mapFieldType } from "./codegen/emit";
export type { EmitEndpoint } from "./codegen/emit";
export { scanSource, scanText } from "./codegen/scan";
export type { ScanHits } from "./codegen/scan";
