/// <reference types="node" />
// The `zpi` command. Node-only; bin/zpi.mjs loads the built copy of this file.
import { Zpi } from "./client";
import { generate } from "./codegen";
import type { ZpiOptions } from "./core/config";
import { ZpiError } from "./core/errors";
import { parseId, sourceOf } from "./core/id";
import { VERSION } from "./version";

export const USAGE = `zpi ${VERSION} — the Zapi command line

Usage
  npx zpi run <id> [key=value ...]   Call an endpoint and print its result
  npx zpi search [text]              Find scrapers in the catalog
  npx zpi schema <id>                List a scraper's endpoints, or an endpoint's params
  npx zpi types                      Type the endpoints your code calls (writes zpi.d.ts)

Examples
  npx zpi search instagram
  npx zpi schema social:instagram/profile
  npx zpi run social:instagram/profile username=instagram
  npx zpi run finance:goldprice/history days:=30 --meta
  npx zpi types --out src/zpi.d.ts

Options
  run      key=value sends a string, key:=value sends JSON (numbers, booleans, objects)
           --meta  also print cache status, Zap cost and request id
           --ttl <seconds>
  search   --category <slug>  --limit <n>
  types    --scan <dir> (default .)  --all (whole catalog)  --filter <text>  --out <path>
  any      --base <url>  --help  --version

Environment
  ZPI_API_KEY   your key (needed by run)
  ZPI_BASE_URL  API origin (default https://api.zapi.ink)
  ZPI_DEBUG=1   log every request
`;

const BOOLEAN = new Set(["meta", "all", "help", "version"]);
const VALUED = new Set(["base", "category", "limit", "ttl", "scan", "filter", "out"]);

export interface ParsedArgs {
	command?: string;
	positional: string[];
	flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[]): ParsedArgs {
	const out: ParsedArgs = { positional: [], flags: {} };
	for (let i = 0; i < argv.length; i++) {
		const tok = argv[i] as string;
		if (tok === "-h") out.flags.help = true;
		else if (tok === "-v") out.flags.version = true;
		else if (tok.startsWith("--")) {
			const eq = tok.indexOf("=");
			const name = eq === -1 ? tok.slice(2) : tok.slice(2, eq);
			if (BOOLEAN.has(name)) {
				out.flags[name] = eq === -1 ? true : tok.slice(eq + 1) !== "false";
			} else if (VALUED.has(name)) {
				const value = eq === -1 ? argv[++i] : tok.slice(eq + 1);
				if (value === undefined) throw new Error(`--${name} needs a value`);
				out.flags[name] = value;
			} else {
				throw new Error(`unknown option ${tok}`);
			}
		} else if (out.command === undefined) out.command = tok;
		else out.positional.push(tok);
	}
	return out;
}

/** `key=value` → string, `key:=value` → parsed JSON. */
export function parseParams(pairs: string[]): Record<string, unknown> {
	const params: Record<string, unknown> = {};
	for (const pair of pairs) {
		const json = pair.indexOf(":=");
		const eq = pair.indexOf("=");
		if (json > 0 && eq === json + 1) {
			const raw = pair.slice(json + 2);
			try {
				params[pair.slice(0, json)] = JSON.parse(raw);
			} catch {
				throw new Error(`"${pair}": the value after := must be JSON (e.g. limit:=10, tags:='["a"]')`);
			}
		} else if (eq > 0) {
			params[pair.slice(0, eq)] = pair.slice(eq + 1);
		} else {
			throw new Error(`"${pair}" is not a param. Write key=value or key:=json`);
		}
	}
	return params;
}

export interface CliIO {
	out(text: string): void;
	err(text: string): void;
	fetch?: ZpiOptions["fetch"];
}

const nodeIO: CliIO = {
	out: (t) => process.stdout.write(t),
	err: (t) => process.stderr.write(t),
};

function pad(rows: string[][]): string {
	const widths: number[] = [];
	for (const r of rows) r.forEach((c, i) => (widths[i] = Math.max(widths[i] ?? 0, c.length)));
	return rows.map((r) => `  ${r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(widths[i] ?? 0))).join("  ")}`.trimEnd()).join("\n");
}

const oneLine = (s: string | null | undefined, max = 60) => {
	const t = (s ?? "").replace(/\s+/g, " ").trim();
	return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

function hasEndpoint(id: string): boolean {
	try {
		parseId(id);
		return true;
	} catch {
		return false;
	}
}

/** Run the CLI. Resolves with the process exit code. */
export async function main(argv: string[], io: CliIO = nodeIO): Promise<number> {
	let args: ParsedArgs;
	try {
		args = parseArgs(argv);
	} catch (e) {
		io.err(`zpi: ${(e as Error).message}\n\n${USAGE}`);
		return 2;
	}
	const { command, positional, flags } = args;
	if (flags.version) {
		io.out(`${VERSION}\n`);
		return 0;
	}
	if (flags.help || command === undefined || command === "help") {
		io.out(USAGE);
		return 0;
	}

	const base = typeof flags.base === "string" ? flags.base : undefined;
	// Catalog reads are public: a placeholder key lets search/schema run without one.
	const publicClient = () => new Zpi({ apiKey: "public", baseURL: base, fetch: io.fetch });

	try {
		switch (command) {
			case "run": {
				const [id, ...pairs] = positional;
				if (!id) throw new Error("run needs an endpoint id, e.g. npx zpi run social:instagram/profile username=instagram");
				const zpi = new Zpi({ baseURL: base, fetch: io.fetch });
				const ttl = typeof flags.ttl === "string" ? Number(flags.ttl) : undefined;
				const { data, meta } = await zpi.run(id, parseParams(pairs), { ttl }).withMeta();
				io.out(`${JSON.stringify(data, null, 2)}\n`);
				if (flags.meta) {
					const parts = [
						meta.cache && `cache=${meta.cache}`,
						meta.zap?.cost !== undefined && `zap=${meta.zap.cost}`,
						meta.zap?.remaining !== undefined && `zapLeft=${meta.zap.remaining}`,
						meta.responseTime !== undefined && `time=${meta.responseTime}ms`,
						meta.requestId && `id=${meta.requestId}`,
					].filter(Boolean);
					io.err(`${parts.join("  ")}\n`);
				}
				return 0;
			}
			case "search": {
				const q = positional.join(" ") || undefined;
				const category = typeof flags.category === "string" ? flags.category : undefined;
				const limit = typeof flags.limit === "string" ? Number(flags.limit) : 20;
				const page = await publicClient().catalog.list({ q, category, limit });
				if (!page.items.length) {
					io.out(`No scrapers match${q ? ` "${q}"` : ""}.\n`);
					return 0;
				}
				io.out(
					`${pad(page.items.map((s) => [`${s.category}:${s.slug}`, oneLine(s.displayName, 30), `${s.endpointCount} endpoint${s.endpointCount === 1 ? "" : "s"}`]))}\n`,
				);
				const more = page.total > page.items.length ? `Showing ${page.items.length} of ${page.total}. ` : "";
				io.out(`\n${more}Next: npx zpi schema ${page.items[0]?.category}:${page.items[0]?.slug}\n`);
				return 0;
			}
			case "schema": {
				const [id] = positional;
				if (!id) throw new Error("schema needs an id, e.g. npx zpi schema social:instagram");
				const zpi = publicClient();
				const source = sourceOf(id);
				const endpoint = hasEndpoint(id) ? parseId(id).endpoint : undefined;
				if (!endpoint) {
					const detail = await zpi.catalog.get(source);
					const key = `${detail.category}:${detail.slug}`;
					io.out(`${key}  ${detail.displayName}\n${oneLine(detail.description, 100)}\n\n`);
					io.out(
						`${pad(detail.endpoints.filter((e) => e.enabled !== false).map((e) => [`${key}/${e.slug}`, oneLine(e.displayName ?? e.description, 50), e.minPlan ? `[${e.minPlan}+]` : ""]))}\n`,
					);
					io.out(`\nNext: npx zpi schema ${key}/${detail.endpoints[0]?.slug ?? "<endpoint>"}\n`);
					return 0;
				}
				const { fields } = await zpi.catalog.schema(id);
				io.out(`${source}/${endpoint}\n\n`);
				if (!fields.length) io.out("  (no params)\n");
				else
					io.out(
						`${pad(fields.map((f) => [f.name, Array.isArray(f.enumValues) && f.enumValues.length ? f.enumValues.map(String).join("|") : f.type, f.required ? "required" : "optional", oneLine(f.description, 60)]))}\n`,
					);
				const example = fields
					.filter((f) => f.required)
					.map((f) => `${f.name}=${f.example ?? "…"}`)
					.join(" ");
				io.out(`\nNext: npx zpi run ${source}/${endpoint}${example ? ` ${example}` : ""}\n`);
				return 0;
			}
			case "types":
			case "codegen": {
				const r = await generate({
					out: typeof flags.out === "string" ? flags.out : undefined,
					scan: typeof flags.scan === "string" ? flags.scan : undefined,
					all: flags.all === true,
					filter: typeof flags.filter === "string" ? flags.filter : undefined,
					baseURL: base,
					fetch: io.fetch,
					onWarning: (m) => io.err(`zpi types: ${m}\n`),
				});
				io.out(`zpi types: wrote ${r.written} (${r.endpoints} endpoints from ${r.scrapers} scrapers)\n`);
				if (r.unknown.length) io.err(`zpi types: not in the catalog: ${r.unknown.join(", ")}\n`);
				if (!flags.all && r.endpoints === 0 && !r.unknown.length) {
					io.err('zpi types: no zpi.run("category:scraper/endpoint") calls found. Use --scan <dir>, or --all.\n');
				}
				return 0;
			}
			default:
				io.err(`zpi: unknown command "${command}"\n\n${USAGE}`);
				return 2;
		}
	} catch (e) {
		if (e instanceof ZpiError) {
			io.err(`zpi: ${e.message} [${e.code}]${e.requestId ? ` (request ${e.requestId})` : ""}\n`);
		} else {
			io.err(`zpi: ${(e as Error).message}\n`);
		}
		return 1;
	}
}
