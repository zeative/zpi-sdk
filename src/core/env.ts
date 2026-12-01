// Read an environment variable on any runtime without assuming one exists.
// Node and Bun expose `process.env`; Deno exposes `Deno.env` (which throws without
// --allow-env); browsers and workers have neither. Every access is guarded, so a
// missing or hostile global can never break client construction.

type EnvHost = {
	process?: { env?: Record<string, string | undefined> };
	Deno?: { env?: { get(name: string): string | undefined } };
};

export function readEnv(name: string): string | undefined {
	const g = globalThis as EnvHost;
	try {
		const v = g.process?.env?.[name]?.trim();
		if (v) return v;
	} catch {
		// no process, or one that refuses to be read
	}
	try {
		const v = g.Deno?.env?.get(name)?.trim();
		if (v) return v;
	} catch {
		// Deno without --allow-env
	}
	return undefined;
}

/** `1`, `true`, `yes`, `on` (any case) read as enabled. */
export function readEnvFlag(name: string): boolean {
	const v = readEnv(name)?.toLowerCase();
	return v === "1" || v === "true" || v === "yes" || v === "on";
}
