/// <reference types="node" />
// Find the endpoint ids a codebase calls. Node-only, like the rest of ./codegen.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseId } from "../core/id";

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/;
const SKIP_DIR = /^(?:node_modules|dist|build|out|coverage|\.git|\.next|\.nuxt|\.svelte-kit|\.turbo|\.vercel|\.output)$/;

// `.run("social:instagram/profile"`, also `.stream(`, `.bulk.run(`, `.submit(`, `.schema(`,
// with an optional generic. Only literal ids can be resolved statically.
const CALL = /\.(?:run|stream|submit|schema)\s*(?:<[^>()]*>)?\s*\(\s*(['"`])([\w.-]+:[\w.-]+\/[^'"`\s]+)\1/g;

/** Endpoint ids found, grouped by source: "social:instagram" → {"profile", …}. */
export type ScanHits = Map<string, Set<string>>;

function walk(dir: string, out: string[]): void {
	let entries: string[];
	try {
		entries = readdirSync(dir);
	} catch {
		return;
	}
	for (const name of entries) {
		if (SKIP_DIR.test(name)) continue;
		const full = join(dir, name);
		let isDir: boolean;
		try {
			isDir = statSync(full).isDirectory();
		} catch {
			continue;
		}
		if (isDir) walk(full, out);
		else if (SOURCE_FILE.test(name)) out.push(full);
	}
}

export function scanText(text: string, hits: ScanHits = new Map()): ScanHits {
	CALL.lastIndex = 0;
	for (let m = CALL.exec(text); m !== null; m = CALL.exec(text)) {
		const raw = m[2];
		if (!raw || raw.includes("${")) continue;
		try {
			const { source, endpoint } = parseId(raw);
			const set = hits.get(source) ?? new Set<string>();
			set.add(endpoint);
			hits.set(source, set);
		} catch {
			// not an id after all
		}
	}
	return hits;
}

export function scanSource(dir: string): ScanHits {
	const files: string[] = [];
	walk(dir, files);
	const hits: ScanHits = new Map();
	for (const file of files) {
		try {
			scanText(readFileSync(file, "utf8"), hits);
		} catch {
			// unreadable file: skip
		}
	}
	return hits;
}
