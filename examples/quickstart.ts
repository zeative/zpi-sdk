// npx tsx examples/quickstart.ts   (with ZPI_API_KEY set)
import { Zpi, ZpiError, ZpiRateLimitError } from "zpi-sdk";

const zpi = new Zpi();

try {
	const { data, meta } = await zpi
		.run("social-media:instagram-scraper/profile", { username: "instagram" })
		.withMeta();

	console.log(data);
	console.log(`cache=${meta.cache} zap=${meta.zap?.cost ?? "-"} request=${meta.requestId}`);
} catch (e) {
	if (e instanceof ZpiRateLimitError && e.code === "rate_limited") {
		console.error(`Slow down: retry in ${e.retryAfter}s`);
	} else if (e instanceof ZpiError) {
		console.error(`${e.code}: ${e.message} (request ${e.requestId ?? "-"})`);
	} else {
		throw e;
	}
}

const { quota } = await zpi.usage();
console.log(`${quota.remaining} ${quota.unit} left this month`);
