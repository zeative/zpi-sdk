// npx tsx examples/bulk.ts
import { Zpi } from "zpi-sdk";

const zpi = new Zpi();

const job = await zpi.bulk.run(
	"social-media:instagram-scraper/profile",
	[{ username: "instagram" }, { username: "natgeo" }, { username: "nasa" }],
	{
		timeout: 5 * 60_000,
		onProgress: (j) => console.log(`${j.status} ${j.succeeded + j.failed}/${j.total}`),
	},
);

for (const item of job.items) {
	console.log(item.params?.username, item.status, item.status === "SUCCEEDED" ? "ok" : item.error);
}
