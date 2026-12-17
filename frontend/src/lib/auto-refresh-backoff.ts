import { createPollBackoff } from "./poll-backoff";

/**
 * Backoff for `AutoRefresh`, whose refreshes re-run a server component
 * instead of fetching JSON directly.
 *
 * The page reports whether its Horizon load failed (via the `loadFailed`
 * prop). Each consecutive failure doubles the refresh interval (6s -> 12s ->
 * 24s ...) up to the shared poll-backoff cap, so an outage or a 429 is not
 * retried at full speed by every open tab. A successful load resets the
 * interval to the base cadence.
 */
export interface AutoRefreshBackoff {
  /**
   * Report the outcome of one load. Returns the interval to wait before the
   * next refresh.
   */
  report(loadFailed: boolean): number;
  /** The current interval, without reporting a new load outcome. */
  intervalMs(): number;
}

export function createAutoRefreshBackoff(
  intervalMs: number,
  initialLoadFailed = false
): AutoRefreshBackoff {
  const backoff = createPollBackoff(intervalMs);
  let currentIntervalMs = initialLoadFailed ? backoff.failed() : intervalMs;
  return {
    report(loadFailed) {
      if (loadFailed) {
        currentIntervalMs = backoff.failed();
      } else {
        backoff.succeeded();
        currentIntervalMs = intervalMs;
      }
      return currentIntervalMs;
    },
    intervalMs() {
      return currentIntervalMs;
    },
  };
}
