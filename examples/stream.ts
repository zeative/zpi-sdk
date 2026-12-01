// npx tsx examples/stream.ts
import { Zpi } from "zpi-sdk";

const zpi = new Zpi();
const messages = [{ role: "user", content: "Explain in two sentences why the sky is blue." }];

for await (const chunk of zpi.stream("ai:copilot/chat", { messages })) {
	// SSE events, NDJSON lines and plain text all arrive in this one shape.
	process.stdout.write(chunk.data);
}
process.stdout.write("\n");
