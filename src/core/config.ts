// Client options → resolved config. Web-standard globals only.
import { readEnv, readEnvFlag } from "./env";
import { ZpiAuthError } from "./errors";

export const DEFAULT_BASE_URL = "https://api.zapi.ink";

/**
 * Above the longest server-side run (170s on Ultra), so a call is never cut off
 * client-side while the server is still running, and billing, it.
 */
export const DEFAULT_TIMEOUT = 180_000;

export const DEFAULT_MAX_RETRIES = 2;

export interface ZpiOptions {
	/** Your API key (`zpi_…`). Defaults to the `ZPI_API_KEY` environment variable. */
	apiKey?: string;
	/**
	 * API origin. Defaults to `ZPI_BASE_URL`, else `https://api.zapi.ink`.
	 * Point it at your own proxy to keep the key off the browser; the key is then optional.
	 */
	baseURL?: string;
	/** Per-request timeout in ms. Default `180000`, above the longest server-side run. */
	timeout?: number;
	/** Automatic retries for transient failures (network, 502/503/504, short rate limits). Default `2`. */
	maxRetries?: number;
	/** Headers sent with every request. */
	headers?: Record<string, string>;
	/** A custom `fetch` (tests, proxies, instrumentation). Defaults to the global `fetch`. */
	fetch?: (input: string, init: RequestInit) => Promise<Response>;
	/**
	 * Log each request and response (the key is never printed). `true` logs to the
	 * console; pass a function to send the lines elsewhere. Defaults to `ZPI_DEBUG`.
	 */
	debug?: boolean | ((line: string) => void);
}

export interface Config {
	apiKey?: string;
	baseURL: string;
	timeout: number;
	maxRetries: number;
	headers: Record<string, string>;
	fetch: (input: string, init: RequestInit) => Promise<Response>;
	log?: (line: string) => void;
}

function check(cond: boolean, message: string): void {
	if (!cond) throw new TypeError(`zpi-sdk: ${message}`);
}

export function resolveConfig(options: ZpiOptions = {}): Config {
	check(typeof options === "object" && options !== null, "options must be an object, e.g. new Zpi({ apiKey })");

	const envBase = readEnv("ZPI_BASE_URL");
	const baseURL = (options.baseURL ?? envBase ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
	check(/^https?:\/\//.test(baseURL), `baseURL must start with http:// or https:// (got "${baseURL}")`);

	const apiKey = options.apiKey ?? readEnv("ZPI_API_KEY");
	check(apiKey === undefined || typeof apiKey === "string", "apiKey must be a string");
	// A custom origin is the proxy pattern: the proxy holds the key, the caller has none.
	const proxied = options.baseURL !== undefined || envBase !== undefined;
	if (!apiKey && !proxied) {
		throw new ZpiAuthError({
			code: "missing_api_key",
			message:
				"Missing API key. Set the ZPI_API_KEY environment variable or pass new Zpi({ apiKey }). Create one at https://zapi.ink/dashboard/keys",
		});
	}

	const timeout = options.timeout ?? DEFAULT_TIMEOUT;
	check(Number.isFinite(timeout) && timeout > 0, `timeout must be a positive number of ms (got ${timeout})`);
	const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
	check(Number.isInteger(maxRetries) && maxRetries >= 0, `maxRetries must be a whole number ≥ 0 (got ${maxRetries})`);

	const custom = options.fetch;
	check(custom === undefined || typeof custom === "function", "fetch must be a function");

	const debug = options.debug ?? readEnvFlag("ZPI_DEBUG");
	const log =
		typeof debug === "function" ? debug : debug ? (line: string) => console.log(`[zpi] ${line}`) : undefined;

	return {
		apiKey: apiKey || undefined,
		baseURL,
		timeout,
		maxRetries,
		headers: { ...options.headers },
		// Called as a plain function: a browser's fetch throws "Illegal invocation"
		// when invoked as a method of anything but window. Resolved per call, so a
		// fetch mocked after construction is still the one used.
		fetch: (input, init) => {
			const f = custom ?? globalThis.fetch;
			if (typeof f !== "function") {
				throw new TypeError("zpi-sdk: no global fetch on this runtime. Pass new Zpi({ fetch }).");
			}
			return f(input, init);
		},
		log,
	};
}
