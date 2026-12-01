// zpi.catalog: the public list of scrapers, endpoints and their params. No auth needed.
import type { Config } from "../core/config";
import { parseId, sourceOf } from "../core/id";
import { sendJson } from "../core/transport";
import { obj } from "../core/util";
import type { RequestOptions } from "../types";

export interface SchemaField {
	name: string;
	type: string;
	required: boolean;
	description?: string;
	default?: unknown;
	example?: unknown;
	enumValues?: unknown[];
	in?: string;
}

export interface EndpointSchema {
	fields: SchemaField[];
}

/** A scraper as listed in the catalog. Its id prefix is `${category}:${slug}`. */
export interface CatalogItem {
	id: string;
	slug: string;
	category: string;
	displayName: string;
	description: string | null;
	tags: string[];
	iconUrl: string | null;
	endpointCount: number;
	totalRequests: number;
	maxCacheTtl: number;
	minPlan: string | null;
	hasBulk: boolean;
	hasGatedEndpoint: boolean;
}

export interface CatalogPage {
	items: CatalogItem[];
	nextCursor: string | null;
	total: number;
}

export interface ScraperEndpoint {
	id: string;
	slug: string;
	displayName: string | null;
	description: string | null;
	method: string;
	paramsSchema: unknown;
	cacheTtl: number | null;
	pathTemplate: string | null;
	exampleResponse: unknown;
	requestCount: number | null;
	lastRequestAt: string | null;
	enabled: boolean;
	minPlan: string | null;
	bulkEnabled: boolean;
}

export interface ScraperDetail {
	id: string;
	slug: string;
	category: string;
	displayName: string;
	description: string | null;
	tags: string[];
	iconUrl: string | null;
	iconUrlPng: string | null;
	enabled: boolean;
	minPlan: string | null;
	createdAt?: string;
	updatedAt?: string;
	endpoints: ScraperEndpoint[];
}

export interface Category {
	slug: string;
	displayName: string;
	iconUrl: string | null;
	color: string | null;
	description: string | null;
}

export interface ScraperStats {
	/** Lifetime calls across the scraper's endpoints. */
	requests: number;
	/** Percent of calls in the last 30 days that succeeded. */
	successRate: number;
}

export interface CatalogListOptions extends RequestOptions {
	/** Search text (names, descriptions, endpoints). */
	q?: string;
	/** Category slug, e.g. `"social"`. */
	category?: string;
	/** Page size. */
	limit?: number;
	/** `nextCursor` from the previous page. */
	cursor?: string;
}

export interface Catalog {
	/**
	 * One page of scrapers.
	 * @example const { items, nextCursor } = await zpi.catalog.list({ q: "instagram" });
	 */
	list(options?: CatalogListOptions): Promise<CatalogPage>;
	/**
	 * Every matching scraper, fetching pages as you go.
	 * @example for await (const s of zpi.catalog.all({ category: "social" })) console.log(`${s.category}:${s.slug}`);
	 */
	all(options?: Omit<CatalogListOptions, "cursor">): AsyncIterable<CatalogItem>;
	/**
	 * A scraper with all its endpoints. Accepts `"social:instagram"` or any endpoint id of it.
	 * @example const { endpoints } = await zpi.catalog.get("social:instagram");
	 */
	get(source: string, options?: RequestOptions): Promise<ScraperDetail>;
	/**
	 * The params an endpoint takes.
	 * @example const { fields } = await zpi.catalog.schema("social:instagram/profile");
	 */
	schema(id: string, options?: RequestOptions): Promise<EndpointSchema>;
	/** All categories. */
	categories(options?: RequestOptions): Promise<Category[]>;
	/** Call count and 30-day success rate of a scraper. */
	stats(source: string, options?: RequestOptions): Promise<ScraperStats>;
}

// The public catalog routes key on the bare scraper slug.
function slugOf(source: string): string {
	const s = sourceOf(source);
	return encodeURIComponent(s.includes(":") ? (s.split(":").pop() ?? s) : s);
}

export function createCatalog(config: Config): Catalog {
	// Catalog routes answer `{ content, message, errors }`.
	const read = async <T>(path: string, options: RequestOptions = {}, query?: Record<string, unknown>): Promise<T> => {
		const { body } = await sendJson(config, {
			method: "GET",
			path,
			query,
			signal: options.signal,
			timeout: options.timeout,
			headers: options.headers,
		});
		return obj(body).content as T;
	};

	const list = (options: CatalogListOptions = {}) =>
		read<CatalogPage>("/api/scrapers/list", options, {
			q: options.q,
			cat: options.category,
			limit: options.limit,
			cursor: options.cursor,
		});

	return {
		list,
		async *all(options = {}) {
			let cursor: string | undefined;
			do {
				const page = await list({ ...options, cursor });
				for (const item of page?.items ?? []) yield item;
				cursor = page?.nextCursor ?? undefined;
			} while (cursor);
		},
		get: (source, options) => read<ScraperDetail>(`/api/scrapers/${slugOf(source)}`, options),
		schema(id, options) {
			const { source, endpoint } = parseId(id);
			return read<EndpointSchema>(
				`/api/public/scrapers/${slugOf(source)}/endpoints/${encodeURIComponent(endpoint)}/schema`,
				options,
			);
		},
		categories: (options) => read<Category[]>("/api/public/categories", options),
		stats: (source, options) => read<ScraperStats>(`/api/public/scrapers/${slugOf(source)}/stats`, options),
	};
}
