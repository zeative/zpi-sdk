// A webhook receiver for any runtime with Web Requests: Bun, Deno, Cloudflare
// Workers, Hono, or a Next.js route handler (export the `POST` function).
import { verifyWebhook, ZpiWebhookError } from "zpi-sdk/webhooks";

const secret = process.env.ZPI_WEBHOOK_SECRET ?? "";

export async function POST(request: Request): Promise<Response> {
	try {
		const event = await verifyWebhook(request, { secret });
		switch (event.event) {
			case "bulk.completed":
				console.log(`job ${event.data.jobId}: ${event.data.succeeded}/${event.data.total} succeeded`);
				break;
			case "quota.warning":
				console.log("quota running low", event.data);
				break;
		}
		return new Response("ok");
	} catch (e) {
		if (e instanceof ZpiWebhookError) return new Response(e.message, { status: 400 });
		throw e;
	}
}

export default { fetch: POST };
