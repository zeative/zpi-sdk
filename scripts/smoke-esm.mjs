import { VERSION, Zpi } from "../dist/index.mjs";
import { createMcpClient } from "../dist/mcp.mjs";
import { verifyWebhook } from "../dist/webhooks.mjs";
import { generate } from "../dist/codegen.mjs";
import { main } from "../dist/cli.mjs";

for (const [name, v] of Object.entries({ VERSION, Zpi, createMcpClient, verifyWebhook, generate, main })) {
	if (v === undefined) {
		console.error(`ESM smoke FAIL: ${name} is missing`);
		process.exit(1);
	}
}
console.log("ESM smoke OK");
