// Stale-docs guard: every Zpi* identifier and every `import { … } from "zpi-sdk…"`
// name used in a ```ts block of README.md / MIGRATION.md must be a real export of
// the built package. Catches invented or renamed APIs before users do.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const entries = {
	"zpi-sdk": "dist/index.mjs",
	"zpi-sdk/mcp": "dist/mcp.mjs",
	"zpi-sdk/webhooks": "dist/webhooks.mjs",
	"zpi-sdk/codegen": "dist/codegen.mjs",
};
const exportsOf = {};
for (const [spec, file] of Object.entries(entries)) {
	exportsOf[spec] = new Set(Object.keys(await import(resolve(file))));
}
const all = new Set(Object.values(exportsOf).flatMap((s) => [...s]));
// Type-only exports do not exist at runtime; list the ones the docs name.
const typeOnly = new Set(["ZpiOptions", "ZpiErrorCode", "ZpiPromise", "ZpiStream"]);

const problems = [];
for (const doc of ["README.md", "MIGRATION.md"]) {
	if (!existsSync(doc)) continue;
	const text = readFileSync(doc, "utf8");
	const blocks = [...text.matchAll(/```(?:ts|typescript)\n([\s\S]*?)```/g)].map((m) => m[1]);
	for (const block of blocks) {
		// Lines marked `// 0.x` show the OLD api on purpose (migration guide).
		const code = block
			.split("\n")
			.filter((l) => !l.includes("// 0.x"))
			.join("\n");
		for (const m of code.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'](zpi-sdk[^"']*)["']/g)) {
			const names = m[1].split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean);
			for (const name of names) {
				if (!exportsOf[m[2]]) problems.push(`${doc}: unknown entry "${m[2]}"`);
				else if (!exportsOf[m[2]].has(name) && !typeOnly.has(name)) problems.push(`${doc}: "${name}" is not exported by ${m[2]}`);
			}
		}
		for (const m of code.matchAll(/\bZpi[A-Za-z]*\b/g)) {
			if (!all.has(m[0]) && !typeOnly.has(m[0])) problems.push(`${doc}: ${m[0]} is not exported`);
		}
	}
}

if (problems.length) {
	console.error("check-readme-symbols: docs reference APIs the build does not export:");
	for (const p of [...new Set(problems)]) console.error(`  - ${p}`);
	process.exit(1);
}
console.log("check-readme-symbols: OK");
