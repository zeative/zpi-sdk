// Public type-surface snapshot. Every ESM declaration file in dist/ (entries plus
// the shared chunks they import) is concatenated into api/zpi-sdk.api.d.ts, so any
// change to the public types shows up in review and needs a changeset.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const BASELINE = "api/zpi-sdk.api.d.ts";
const mode = process.argv.includes("--write") ? "write" : process.argv.includes("--check") ? "check" : null;
if (!mode) {
	console.error("usage: snapshot-types.mjs --write | --check");
	process.exit(1);
}
if (!existsSync("dist/index.d.ts")) {
	console.error("type-snapshot: dist/ has no declarations. Run the build first.");
	process.exit(1);
}

// Chunk names carry a content hash; it would make every unrelated change look like a diff.
const unhash = (s) => s.replace(/([a-z]+)-[A-Za-z0-9_-]{8}(\.js|\.d\.ts)/g, "$1-HASH$2");
// The package version is a literal in the declarations; a release bump is not an API change.
const norm = (s) =>
	s
		.replace(/\r\n/g, "\n")
		.replace(/declare const VERSION = "[^"]*";/g, 'declare const VERSION = "<version>";')
		.replace(/[ \t]+$/gm, "")
		.replace(/\n+$/, "");

const files = readdirSync("dist")
	.filter((f) => f.endsWith(".d.ts") && !f.startsWith("cli"))
	.sort((a, b) => unhash(a).localeCompare(unhash(b)));
const current = `${files.map((f) => `// ==== ${unhash(f)} ====\n${norm(unhash(readFileSync(`dist/${f}`, "utf8")))}`).join("\n\n")}\n`;

if (mode === "write") {
	mkdirSync(dirname(BASELINE), { recursive: true });
	writeFileSync(BASELINE, current);
	console.log(`type-snapshot: baseline written → ${BASELINE}`);
	process.exit(0);
}
if (!existsSync(BASELINE)) {
	console.error(`type-snapshot: missing ${BASELINE}. Run \`npm run types:snapshot\`.`);
	process.exit(1);
}
const baseline = readFileSync(BASELINE, "utf8");
if (baseline === current) {
	console.log("type-snapshot: public type surface unchanged");
	process.exit(0);
}
const a = baseline.split("\n");
const b = current.split("\n");
console.error(`type-snapshot: FAIL — dist declarations differ from ${BASELINE}`);
for (let i = 0; i < Math.max(a.length, b.length); i++) {
	if (a[i] !== b[i]) {
		if (a[i] !== undefined) console.error(`  - ${a[i]}`);
		if (b[i] !== undefined) console.error(`  + ${b[i]}`);
	}
}
console.error("\nIf intentional: run `npm run types:snapshot` and add a changeset (major if breaking).");
process.exit(1);
