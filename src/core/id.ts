// Endpoint ids: "category:scraper/endpoint", the same string as the URL path
// /v1/category:scraper/endpoint. Parsing is forgiving about what people paste.
import { trimSlashes } from "./util";

export interface ParsedId {
	/** "category:scraper" (or a legacy bare "scraper"). */
	source: string;
	/** Endpoint slug. */
	endpoint: string;
	/** Literal path segments after the endpoint, already URL-encoded. */
	rest?: string;
}

const EXAMPLE = `"social:instagram/profile"`;

// Keep ":" readable: it is path-legal and the API splits the source key on it.
const segment = (s: string) => encodeURIComponent(s).replace(/%3A/gi, ":");

/** "social:instagram" or "social:instagram/profile" → "social:instagram". */
export function sourceOf(id: string): string {
	return stripPrefix(id).split("/")[0] ?? "";
}

function stripPrefix(id: string): string {
	return trimSlashes(
		id
			.trim()
			.replace(/^https?:\/\/[^/]+/i, "")
			.replace(/^\/*v1\//, ""),
	);
}

/**
 * Accepts `social:instagram/profile`, `/v1/social:instagram/profile`, a full
 * URL, or an endpoint written with its template (`resolve/:url`). `:param`
 * placeholders are dropped: path params travel in the params object.
 */
export function parseId(id: string): ParsedId {
	if (typeof id !== "string") throw new TypeError(`zpi-sdk: endpoint id must be a string like ${EXAMPLE}`);
	const parts = stripPrefix(id.split("?")[0] ?? "").split("/").filter(Boolean);
	const [source, endpoint, ...more] = parts;
	if (!source || !endpoint) {
		throw new TypeError(`zpi-sdk: "${id}" is not an endpoint id. Expected "category:scraper/endpoint", e.g. ${EXAMPLE}`);
	}
	const literals = more.filter((p) => !p.startsWith(":")).map(segment);
	return {
		source,
		endpoint,
		rest: literals.length > 0 ? literals.join("/") : undefined,
	};
}

/** The /v1 path for an id, e.g. "/v1/social:instagram/profile". */
export function pathOf(parsed: ParsedId): string {
	const base = `/v1/${segment(parsed.source)}/${segment(parsed.endpoint)}`;
	return parsed.rest ? `${base}/${parsed.rest}` : base;
}
