import { type Config, resolveConfig, type ZpiOptions } from "./core/config";
import { parseId, pathOf } from "./core/id";
import { bodyOf, encodeParams } from "./core/params";
import { ZpiPromise } from "./core/promise";
import { sendJson } from "./core/transport";
import { obj } from "./core/util";
import type { Account, Usage } from "./resources/account";
import { type Bulk, createBulk } from "./resources/bulk";
import { type Catalog, createCatalog } from "./resources/catalog";
import { ZpiStream } from "./resources/stream";
import type { ArgsOf, EndpointId, Params, RequestOptions, ResultOf, RunOptions } from "./types";

/**
 * The Zapi client.
 *
 * @example
 * import { Zpi } from "zpi-sdk";
 *
 * const zpi = new Zpi(); // reads ZPI_API_KEY
 * const profile = await zpi.run("social:instagram/profile", { username: "instagram" });
 */
export class Zpi {
	// Private, so neither JSON.stringify nor a console.log of the client shows the key.
	readonly #config: Config;

	/** Browse scrapers, endpoints and their params. Public, no quota used. */
	readonly catalog: Catalog;

	/** Run one endpoint over many inputs as a server-side job. */
	readonly bulk: Bulk;

	constructor(options: ZpiOptions = {}) {
		this.#config = resolveConfig(options);
		this.catalog = createCatalog(this.#config);
		this.bulk = createBulk(this.#config);
	}

	/**
	 * Call an endpoint and get its data.
	 *
	 * @param id `"category:scraper/endpoint"`, as shown in the catalog.
	 * @param params The endpoint's params. Path params (`resolve/:url`) go here too, and
	 *   a `Blob`/`File` value uploads it (the request becomes multipart).
	 *
	 * @example
	 * const profile = await zpi.run("social:instagram/profile", { username: "instagram" });
	 *
	 * // With response metadata:
	 * const { data, meta } = await zpi.run("social:instagram/profile", { username }).withMeta();
	 */
	run<Id extends EndpointId>(id: Id, ...args: ArgsOf<Id, RunOptions>): ZpiPromise<ResultOf<Id>> {
		const [params, options = {}] = args as [Params | undefined, RunOptions | undefined];
		// `ttl` rides in the input bag: the API reads it from there and strips it.
		const input = encodeParams(options.ttl === undefined ? params : { ...params, ttl: options.ttl });
		const request = (async () => {
			const path = pathOf(parseId(id));
			const { body: res, meta } = await sendJson(this.#config, {
				method: "POST",
				path,
				body: bodyOf(input),
				signal: options.signal,
				timeout: options.timeout,
				headers: options.headers,
			});
			return { data: obj(res).data as ResultOf<Id>, meta };
		})();
		return new ZpiPromise(request);
	}

	/**
	 * Call an endpoint and read its response as it arrives. Sends `stream: true`
	 * (unless you set `stream` yourself); endpoints without that param ignore it.
	 *
	 * @example
	 * const messages = [{ role: "user", content: "Hello" }];
	 * for await (const chunk of zpi.stream("ai:copilot/chat", { messages })) {
	 *   console.log(chunk.data);
	 * }
	 */
	stream<Id extends EndpointId>(id: Id, ...args: ArgsOf<Id, RequestOptions>): ZpiStream {
		const [params, options = {}] = args as [Params | undefined, RequestOptions | undefined];
		return new ZpiStream(this.#config, {
			method: "POST",
			path: pathOf(parseId(id)),
			// Streaming endpoints switch on a `stream` param; schemas drop it where unknown.
			body: bodyOf(encodeParams({ stream: true, ...params })),
			accept: "text/event-stream, application/x-ndjson, text/plain, application/json",
			signal: options.signal,
			timeout: options.timeout,
			headers: options.headers,
		});
	}

	/**
	 * Your plan and the calling key's label. Free; works even when your quota is spent.
	 * @example const { tier, planStatus } = await zpi.account();
	 */
	async account(options: RequestOptions = {}): Promise<Account> {
		return this.#read<Account>("/v1/account", options);
	}

	/**
	 * Quota used and left this month, the per-minute window, and a 24h summary.
	 * Free; works even when your quota is spent.
	 * @example const { quota } = await zpi.usage(); console.log(`${quota.remaining} ${quota.unit} left`);
	 */
	async usage(options: RequestOptions = {}): Promise<Usage> {
		return this.#read<Usage>("/v1/usage", options);
	}

	async #read<T>(path: string, options: RequestOptions): Promise<T> {
		const { body } = await sendJson(this.#config, {
			method: "GET",
			path,
			signal: options.signal,
			timeout: options.timeout,
			headers: options.headers,
		});
		return obj(body).data as T;
	}

	toJSON(): Record<string, never> {
		return {};
	}
}
