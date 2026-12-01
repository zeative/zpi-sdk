import { defineConfig } from "tsup";

export default defineConfig({
	// cli is not an export: bin/zpi.mjs loads dist/cli.mjs directly.
	entry: ["src/index.ts", "src/mcp.ts", "src/webhooks.ts", "src/codegen.ts", "src/cli.ts"],
	format: ["esm", "cjs"],
	outDir: "dist",
	target: "es2022",
	// Universal core: no Node or browser globals injected.
	platform: "neutral",
	tsconfig: "./tsconfig.build.json",
	dts: true,
	// No sourcemaps in the package: they would point at src/, which is not published.
	sourcemap: false,
	treeshake: true,
	splitting: false,
	minify: true,
	clean: true,
	shims: false,
	outExtension({ format }) {
		return { js: format === "cjs" ? ".cjs" : ".mjs" };
	},
});
