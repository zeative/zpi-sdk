// Verify and parse Zapi webhook deliveries. Web Crypto only, so it runs on Node,
// Bun, Deno, browsers and edge workers.
//
// Every delivery is signed as
//   X-Zpi-Signature: sha256=<hex(hmac_sha256(secret, rawBody))>
// and carries `{ id, event, data, deliveredAt }`.
import { ZpiError } from "../core/errors";
import { isObj } from "../core/util";

export const WEBHOOK_EVENTS = [
	"bulk.completed",
	"bulk.failed",
	"bulk.item",
	"key.created",
	"key.deleted",
	"key.disabled",
	"markets.alert",
	"quota.exceeded",
	"quota.warning",
	"request.error",
	"webhook.test",
] as const;

export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];

/** The `data` each event carries. */
export interface WebhookEventData {
	"bulk.completed": { jobId: string; total: number; succeeded: number; failed: number };
	"bulk.failed": { jobId: string; total?: number; succeeded?: number; failed?: number; reason?: string };
	"bulk.item": { jobId: string; url: string; status: "succeeded" | "failed"; error?: string };
	"key.created": { id: string; name: string; keyPrefix: string };
	"key.deleted": { id: string };
	"key.disabled": { id: string };
	"markets.alert": { instrument: string; metric: string; op: string; threshold: number; value: number; at: string };
	"quota.exceeded": { scraperId: string; status: number };
	"quota.warning":
		| { kind: "zap"; balance: number; threshold: number }
		| { kind: "balance"; balanceIdr: number; thresholdIdr: number };
	"request.error": { scraperId: string; status: number; errorCode: string | null; latencyMs: number };
	"webhook.test": { message: string; sentBy?: string };
}

/** A verified delivery. Narrow on `event` to type `data`. */
export type WebhookEvent = {
	[E in WebhookEventName]: { id: string; event: E; data: WebhookEventData[E]; deliveredAt: string };
}[WebhookEventName];

/** A delivery whose signature or payload did not check out. Answer it with a 4xx. */
export class ZpiWebhookError extends ZpiError {
	override name = "ZpiWebhookError";
}

type Body = string | Uint8Array | ArrayBuffer;

/** What a delivery looks like when you hold the raw body yourself (Express, Fastify…). */
export interface RawDelivery {
	/** The request body EXACTLY as received. Parsing and re-serializing changes the bytes and breaks the signature. */
	body: Body;
	/** The `X-Zpi-Signature` header. */
	signature: string | string[] | null | undefined;
}

export interface VerifyWebhookOptions {
	/** Your webhook signing secret (dashboard → Webhook). */
	secret: string;
}

const enc = new TextEncoder();

function bytesOf(body: Body): Uint8Array {
	if (typeof body === "string") return enc.encode(body);
	return body instanceof Uint8Array ? body : new Uint8Array(body);
}

async function hmacHex(secret: string, payload: Uint8Array): Promise<string> {
	const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
		"sign",
	]);
	const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, payload as BufferSource));
	let hex = "";
	for (const b of sig) hex += b.toString(16).padStart(2, "0");
	return hex;
}

// Constant time: never returns early on the first differing character.
function timingSafeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

function headerValue(v: string | string[] | null | undefined): string | undefined {
	const s = Array.isArray(v) ? v[0] : v;
	return s?.trim() || undefined;
}

/**
 * `true` when `signature` is the HMAC of `body` under `secret`. Never throws.
 * Use `verifyWebhook` unless you only need the yes/no.
 */
export async function isValidWebhookSignature(delivery: RawDelivery & VerifyWebhookOptions): Promise<boolean> {
	const sig = headerValue(delivery.signature);
	if (!sig || !delivery.secret) return false;
	try {
		const given = (sig.startsWith("sha256=") ? sig.slice(7) : sig).toLowerCase();
		return timingSafeEqual(given, await hmacHex(delivery.secret, bytesOf(delivery.body)));
	} catch {
		return false;
	}
}

/**
 * Verify a delivery and return the parsed event. Throws `ZpiWebhookError` when the
 * signature is wrong or the payload is malformed; answer those with a 400.
 *
 * @example
 * // Next.js route handler, Hono, Bun.serve, Deno, Workers: pass the Request.
 * const event = await verifyWebhook(request, { secret: process.env.ZPI_WEBHOOK_SECRET! });
 * if (event.event === "bulk.completed") console.log(event.data.jobId);
 *
 * @example
 * // Express: use express.raw({ type: "application/json" }) on this route.
 * const event = await verifyWebhook(
 *   { body: req.body, signature: req.headers["x-zpi-signature"] },
 *   { secret: process.env.ZPI_WEBHOOK_SECRET! },
 * );
 */
export async function verifyWebhook(
	delivery: Request | RawDelivery,
	options: VerifyWebhookOptions,
): Promise<WebhookEvent> {
	if (!options?.secret) throw new ZpiWebhookError({ code: "missing_secret", message: "verifyWebhook needs { secret }" });
	const raw: RawDelivery =
		typeof Request !== "undefined" && delivery instanceof Request
			? { body: new Uint8Array(await delivery.arrayBuffer()), signature: delivery.headers.get("x-zpi-signature") }
			: (delivery as RawDelivery);
	if (raw.body === undefined || raw.body === null || (typeof raw.body === "object" && !("byteLength" in raw.body))) {
		throw new ZpiWebhookError({
			code: "invalid_payload",
			message: "Webhook body must be the raw string or bytes, not parsed JSON. Read the body raw (e.g. express.raw()).",
		});
	}
	if (!headerValue(raw.signature)) {
		throw new ZpiWebhookError({ code: "missing_signature", message: "Webhook request has no X-Zpi-Signature header" });
	}
	if (!(await isValidWebhookSignature({ ...raw, secret: options.secret }))) {
		throw new ZpiWebhookError({ code: "invalid_signature", message: "Webhook signature does not match" });
	}
	let body: unknown;
	try {
		body = JSON.parse(typeof raw.body === "string" ? raw.body : new TextDecoder().decode(bytesOf(raw.body)));
	} catch {
		throw new ZpiWebhookError({ code: "invalid_payload", message: "Webhook payload is not valid JSON" });
	}
	if (!isObj(body) || typeof body.event !== "string") {
		throw new ZpiWebhookError({ code: "invalid_payload", message: "Webhook payload has no event field" });
	}
	return body as unknown as WebhookEvent;
}
