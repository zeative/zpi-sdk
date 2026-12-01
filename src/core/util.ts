// Tiny structural readers for untrusted JSON. Nothing here throws.

export type Obj = Record<string, unknown>;

export function isObj(v: unknown): v is Obj {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function obj(v: unknown): Obj {
	return isObj(v) ? v : {};
}

export function str(v: unknown): string | undefined {
	return typeof v === "string" && v.length > 0 ? v : undefined;
}

export function num(v: unknown): number | undefined {
	if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
	if (typeof v === "string" && v.trim() !== "") {
		const n = Number(v);
		return Number.isFinite(n) ? n : undefined;
	}
	return undefined;
}

export function trimSlashes(s: string): string {
	return s.replace(/^\/+|\/+$/g, "");
}
