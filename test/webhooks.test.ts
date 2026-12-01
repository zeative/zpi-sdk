import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isValidWebhookSignature, verifyWebhook, WEBHOOK_EVENTS, ZpiWebhookError } from "../src/webhooks";
import { ZpiError } from "../src/index";

const SECRET = "whsec_test";
const payload = JSON.stringify({
	id: "01JDELIVERY",
	event: "bulk.completed",
	data: { jobId: "job_1", total: 2, succeeded: 2, failed: 0 },
	deliveredAt: "2026-12-01T00:00:00.000Z",
});
const sign = (body: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

const request = (body: string, signature?: string) =>
	new Request("https://example.com/hooks/zapi", {
		method: "POST",
		body,
		headers: signature ? { "x-zpi-signature": signature, "content-type": "application/json" } : {},
	});

describe("verifyWebhook", () => {
	it("verifies a Request and returns the typed event", async () => {
		const event = await verifyWebhook(request(payload, sign(payload)), { secret: SECRET });
		expect(event.event).toBe("bulk.completed");
		if (event.event === "bulk.completed") expect(event.data.succeeded).toBe(2);
		expect(event.id).toBe("01JDELIVERY");
	});

	it("verifies a raw string body with an Express-style header", async () => {
		const event = await verifyWebhook({ body: payload, signature: [sign(payload)] }, { secret: SECRET });
		expect(event.event).toBe("bulk.completed");
	});

	it("verifies a Buffer body (express.raw)", async () => {
		const event = await verifyWebhook({ body: Buffer.from(payload), signature: sign(payload) }, { secret: SECRET });
		expect(event.event).toBe("bulk.completed");
	});

	it("accepts the bare hex signature too", async () => {
		const bare = sign(payload).slice(7);
		await expect(verifyWebhook({ body: payload, signature: bare }, { secret: SECRET })).resolves.toBeDefined();
	});

	it.each([
		["wrong secret", { body: payload, signature: sign(payload, "other") }, "invalid_signature"],
		["tampered body", { body: payload.replace("job_1", "job_2"), signature: sign(payload) }, "invalid_signature"],
		["no signature", { body: payload, signature: undefined }, "missing_signature"],
	])("rejects a delivery with %s", async (_name, delivery, code) => {
		const err = await verifyWebhook(delivery, { secret: SECRET }).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ZpiWebhookError);
		expect(err).toBeInstanceOf(ZpiError);
		expect((err as ZpiWebhookError).code).toBe(code);
	});

	it("tells you when the body was parsed before verifying", async () => {
		const err = await verifyWebhook(
			{ body: JSON.parse(payload) as unknown as string, signature: sign(payload) },
			{ secret: SECRET },
		).catch((e: unknown) => e);
		expect((err as ZpiWebhookError).code).toBe("invalid_payload");
		expect((err as Error).message).toMatch(/raw/);
	});

	it("rejects a signed body that is not a webhook envelope", async () => {
		const body = JSON.stringify({ hello: "world" });
		const err = await verifyWebhook({ body, signature: sign(body) }, { secret: SECRET }).catch((e: unknown) => e);
		expect((err as ZpiWebhookError).code).toBe("invalid_payload");
	});

	it("needs a secret", async () => {
		await expect(verifyWebhook({ body: payload, signature: sign(payload) }, { secret: "" })).rejects.toThrow(/secret/);
	});

	it("isValidWebhookSignature answers yes/no and never throws", async () => {
		expect(await isValidWebhookSignature({ body: payload, signature: sign(payload), secret: SECRET })).toBe(true);
		expect(await isValidWebhookSignature({ body: payload, signature: "sha256=nope", secret: SECRET })).toBe(false);
		expect(await isValidWebhookSignature({ body: payload, signature: null, secret: SECRET })).toBe(false);
	});

	it("lists every event the backend sends", () => {
		expect(WEBHOOK_EVENTS).toEqual(
			expect.arrayContaining(["bulk.completed", "bulk.failed", "bulk.item", "quota.warning", "markets.alert", "webhook.test"]),
		);
	});
});
