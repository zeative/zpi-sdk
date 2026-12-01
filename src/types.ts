// Public typing for endpoint ids, params and results.

/** Params for a call: a plain object, merged into the scraper's input. */
export type Params = Record<string, unknown>;

/**
 * Typed endpoints. Empty by default; `npx zpi types` fills it in for the
 * endpoints your code calls, which turns on id autocomplete and param checking:
 *
 * ```ts
 * declare module "zpi-sdk" {
 *   interface Endpoints {
 *     "social:instagram/profile": { params: { username: string } };
 *   }
 * }
 * ```
 *
 * Results stay `any` (a scraper's response is the upstream site's shape and can
 * drift). Add `result: YourType` to an entry to type it.
 */
// biome-ignore lint/suspicious/noEmptyInterface: declaration-merging target
export interface Endpoints {}

/** An endpoint id, `"category:scraper/endpoint"`. Autocompletes once `Endpoints` is generated. */
export type EndpointId = [keyof Endpoints] extends [never] ? string : (keyof Endpoints & string) | (string & {});

/** The params type of an endpoint: generated when known, a plain object otherwise. */
export type ParamsOf<Id extends string> = Id extends keyof Endpoints
	? Endpoints[Id] extends { params: infer P }
		? P
		: Params
	: Params;

/** The result type of an endpoint: whatever you declared, `any` otherwise. */
// biome-ignore lint/suspicious/noExplicitAny: an undeclared result must not force a cast at every call site
export type ResultOf<Id extends string> = Id extends keyof Endpoints ? Endpoints[Id] extends { result: infer R } ? R : any : any;

/** Params become a required argument only when the endpoint has required params. */
export type ArgsOf<Id extends string, O> = {} extends ParamsOf<Id>
	? [params?: ParamsOf<Id>, options?: O]
	: [params: ParamsOf<Id>, options?: O];

/** Options every call accepts. */
export interface RequestOptions {
	/** Cancel the call. */
	signal?: AbortSignal;
	/** Override the client's timeout for this call, in ms. */
	timeout?: number;
	/** Extra headers for this call. */
	headers?: Record<string, string>;
}

export interface RunOptions extends RequestOptions {
	/**
	 * Max age in seconds you accept for a cached result. Can only ask for something
	 * fresher than the endpoint's own cache, never staler; `0` always fetches fresh.
	 * Paid plans only (the server clamps it to your plan's floor).
	 */
	ttl?: number;
}
