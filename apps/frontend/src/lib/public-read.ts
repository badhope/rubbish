// One extra attempt on transient failures, shared with the HTTP client's
// refresh and rate-limit budget. Only for GETs with an inline retry control.
// Callers disable query-level retries so they never multiply these attempts.
export const publicReadTimeouts = [20_000, 40_000] as const
