// zpi-sdk: the TypeScript client for Zapi. Zero dependencies, any runtime.
export { Zpi } from "./client";
export { VERSION } from "./version";
export type { ZpiOptions } from "./core/config";
export {
	ZpiAuthError,
	ZpiConnectionError,
	ZpiError,
	ZpiNotFoundError,
	ZpiPlanError,
	ZpiRateLimitError,
	ZpiScraperError,
	ZpiServiceError,
	ZpiTimeoutError,
	ZpiValidationError,
} from "./core/errors";
export type { ValidationIssue, ZpiErrorCode } from "./core/errors";
export type { CacheStatus, RateWindow, ResponseMeta } from "./core/meta";
export type { ZpiPromise } from "./core/promise";
export type {
	ArgsOf,
	EndpointId,
	Endpoints,
	Params,
	ParamsOf,
	RequestOptions,
	ResultOf,
	RunOptions,
} from "./types";
export type { StreamChunk, ZpiStream } from "./resources/stream";
export type {
	Bulk,
	BulkInput,
	BulkItem,
	BulkItemStatus,
	BulkJob,
	BulkJobStatus,
	BulkRunOptions,
	BulkSubmission,
	BulkSubmitOptions,
	BulkWaitOptions,
} from "./resources/bulk";
export type {
	Catalog,
	CatalogItem,
	CatalogListOptions,
	CatalogPage,
	Category,
	EndpointSchema,
	SchemaField,
	ScraperDetail,
	ScraperEndpoint,
	ScraperStats,
} from "./resources/catalog";
export type { Account, Usage } from "./resources/account";
