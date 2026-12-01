// How params go on the wire.
//
// The catalog's input schemas are written for query strings: numbers are
// `z.coerce.number()`, flags are `z.enum(["true", "false"])`, ids are `z.string()`.
// A JSON `true` or `12345` fails those. So top-level numbers and booleans are sent
// as the strings a query string would carry, while arrays and objects stay JSON
// (chat messages and similar bodies need their structure). Files switch the body
// to multipart/form-data.
import type { Params } from "../types";

function isBinary(v: unknown): v is Blob | ArrayBuffer | ArrayBufferView {
	return (typeof Blob !== "undefined" && v instanceof Blob) || v instanceof ArrayBuffer || ArrayBuffer.isView(v);
}

export function encodeParams(params: Params | undefined): Params {
	const out: Params = {};
	for (const [key, v] of Object.entries(params ?? {})) {
		if (v === undefined || v === null) continue;
		if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") out[key] = String(v);
		else if (v instanceof Date) out[key] = v.toISOString();
		else out[key] = v;
	}
	return out;
}

/** The request body for encoded params: JSON, or FormData when any value is a file. */
export function bodyOf(params: Params): Params | FormData {
	const hasFile = Object.values(params).some((v) => isBinary(v) || (Array.isArray(v) && v.some(isBinary)));
	if (!hasFile) return params;
	const form = new FormData();
	const add = (key: string, v: unknown) => {
		if (typeof Blob !== "undefined" && v instanceof Blob) form.append(key, v);
		else if (isBinary(v)) form.append(key, new Blob([v as BlobPart]));
		else if (typeof v === "object" && v !== null) form.append(key, JSON.stringify(v));
		else form.append(key, String(v));
	};
	for (const [key, v] of Object.entries(params)) {
		if (Array.isArray(v) && v.some(isBinary)) for (const item of v) add(key, item);
		else add(key, v);
	}
	return form;
}
