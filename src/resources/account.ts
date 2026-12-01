// zpi.account() / zpi.usage(): free reads of the calling key's account. They still
// answer when the monthly quota is spent.

export interface Account {
	/** The tier in force right now (a lapsed paid plan reads as `"free"`). Gate on this. */
	tier: string;
	/** The tier last purchased. Display only. */
	purchasedTier: string;
	planStatus: "free" | "active" | "expired";
	planExpiresAt: string | null;
	/** The calling key's label. The secret is never returned. */
	apiKey: { name: string; keyPrefix: string; enabled: boolean };
}

export interface Usage {
	quota: {
		tier: string;
		/** What `used`/`limit` count. */
		unit: "zap" | "request";
		used: number;
		limit: number;
		remaining: number;
		/** When the monthly window resets (ISO). */
		resetAt: string;
	};
	rateLimit: {
		perMinute: { used: number; limit: number; remaining: number };
	};
	/** Totals over your log retention, and the last 24 hours. */
	summary: {
		totalRequests: number;
		requests24h: number;
		errors24h: number;
		successRate24h: number;
	};
}
