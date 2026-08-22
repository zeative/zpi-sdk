// Sync the VERSION literal in src/index.ts from package.json (runs after `changeset version`).
import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const path = "src/index.ts";
const src = readFileSync(path, "utf8");
const next = src.replace(
	/export const VERSION = "[^"]*" as const;/,
	`export const VERSION = "${version}" as const;`
);
if (next === src && !src.includes(`"${version}"`)) {
	console.error("sync-version: VERSION line not found");
	process.exit(1);
}
writeFileSync(path, next);

// The User-Agent carries the same version; left alone it silently ships a stale one.
const uaPath = "src/core/http.ts";
const ua = readFileSync(uaPath, "utf8");
const uaNext = ua.replace(
	/const SDK_USER_AGENT = "zpi-sdk\/[^"]*";/,
	`const SDK_USER_AGENT = "zpi-sdk/${version}";`
);
if (uaNext === ua && !ua.includes(`zpi-sdk/${version}`)) {
	console.error("sync-version: SDK_USER_AGENT line not found");
	process.exit(1);
}
writeFileSync(uaPath, uaNext);
console.log(`sync-version: VERSION + User-Agent → ${version}`);
