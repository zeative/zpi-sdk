// Sync src/version.ts from package.json (runs after `changeset version`). The
// User-Agent and MCP clientInfo both read VERSION, so this one file is enough.
import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const path = "src/version.ts";
const src = readFileSync(path, "utf8");
const next = src.replace(/export const VERSION = "[^"]*";/, `export const VERSION = "${version}";`);
if (!/export const VERSION = "[^"]*";/.test(src)) {
	console.error("sync-version: VERSION line not found in src/version.ts");
	process.exit(1);
}
writeFileSync(path, next);
console.log(`sync-version: VERSION → ${version}`);
