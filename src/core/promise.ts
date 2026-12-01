import type { ResponseMeta } from "./meta";

/**
 * What `zpi.run()` returns: await it for the data, or call `.withMeta()` for the
 * data plus the response metadata (cache status, Zap cost, quota left, request id).
 * The request runs once either way.
 */
export class ZpiPromise<T> implements PromiseLike<T> {
	readonly #result: Promise<{ data: T; meta: ResponseMeta }>;
	#data?: Promise<T>;

	constructor(result: Promise<{ data: T; meta: ResponseMeta }>) {
		this.#result = result;
	}

	/**
	 * @example
	 * const { data, meta } = await zpi.run("social:instagram/profile", { username }).withMeta();
	 * console.log(meta.cache, meta.zap?.cost, meta.requestId);
	 */
	withMeta(): Promise<{ data: T; meta: ResponseMeta }> {
		return this.#result;
	}

	#unwrapped(): Promise<T> {
		this.#data ??= this.#result.then((r) => r.data);
		return this.#data;
	}

	// biome-ignore lint/suspicious/noThenProperty: a thenable on purpose, so `await` works
	then<A = T, B = never>(
		onfulfilled?: ((value: T) => A | PromiseLike<A>) | null,
		onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
	): Promise<A | B> {
		return this.#unwrapped().then(onfulfilled, onrejected);
	}

	catch<B = never>(onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null): Promise<T | B> {
		return this.#unwrapped().catch(onrejected);
	}

	finally(onfinally?: (() => void) | null): Promise<T> {
		return this.#unwrapped().finally(onfinally);
	}

	get [Symbol.toStringTag](): string {
		return "ZpiPromise";
	}
}
