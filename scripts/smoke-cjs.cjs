const { VERSION, Zpi } = require("../dist/index.cjs");
const { createMcpClient } = require("../dist/mcp.cjs");
const { verifyWebhook } = require("../dist/webhooks.cjs");
const { generate } = require("../dist/codegen.cjs");

for (const [name, v] of Object.entries({ VERSION, Zpi, createMcpClient, verifyWebhook, generate })) {
	if (v === undefined) {
		console.error(`CJS smoke FAIL: ${name} is missing`);
		process.exit(1);
	}
}
console.log("CJS smoke OK");
