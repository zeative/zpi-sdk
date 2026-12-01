// A webhook receiver on plain node:http. The signature covers the RAW body, so
// read the bytes yourself (with Express: express.raw({ type: "application/json" })).
import { createServer } from "node:http";
import { verifyWebhook, ZpiWebhookError } from "zpi-sdk/webhooks";

const secret = process.env.ZPI_WEBHOOK_SECRET ?? "";

createServer(async (req, res) => {
	const chunks: Buffer[] = [];
	for await (const chunk of req) chunks.push(chunk as Buffer);
	try {
		const event = await verifyWebhook(
			{ body: Buffer.concat(chunks), signature: req.headers["x-zpi-signature"] },
			{ secret },
		);
		console.log(event.event, event.data);
		res.writeHead(200).end("ok");
	} catch (e) {
		res.writeHead(e instanceof ZpiWebhookError ? 400 : 500).end();
	}
}).listen(3000);
