import { describe, expect, it } from "vitest";
import { createAutoRefreshBackoff } from "./auto-refresh-backoff";
import { MAX_POLL_BACKOFF_MS } from "./poll-backoff";

describe("createAutoRefreshBackoff", () => {
  it("starts at the base interval after a successful load", () => {
    const backoff = createAutoRefreshBackoff(6_000);
    expect(backoff.intervalMs()).toBe(6_000);
    expect(backoff.report(false)).toBe(6_000);
  });

  it("doubles the interval after the first failed load", () => {
    const backoff = createAutoRefreshBackoff(6_000, true);
    expect(backoff.intervalMs()).toBe(12_000);
  });

  it("keeps growing the interval after consecutive failures", () => {
    const backoff = createAutoRefreshBackoff(6_000);
    expect(backoff.report(true)).toBe(12_000);
    expect(backoff.report(true)).toBe(24_000);
    expect(backoff.report(true)).toBe(48_000);
  });

  it("stops growing at the cap", () => {
    const backoff = createAutoRefreshBackoff(6_000);
    for (let i = 0; i < 20; i++) backoff.report(true);
    expect(backoff.report(true)).toBe(MAX_POLL_BACKOFF_MS);
    expect(backoff.intervalMs()).toBe(MAX_POLL_BACKOFF_MS);
  });

  it("resets to the base interval after a success", () => {
    const backoff = createAutoRefreshBackoff(8_000);
    backoff.report(true);
    backoff.report(true);
    expect(backoff.report(false)).toBe(8_000);
    expect(backoff.intervalMs()).toBe(8_000);
  });

  it("grows from the base interval again after a reset", () => {
    const backoff = createAutoRefreshBackoff(6_000);
    backoff.report(true);
    backoff.report(true);
    backoff.report(false);
    expect(backoff.report(true)).toBe(12_000);
  });

  it("does not grow merely by reading the current interval", () => {
    const backoff = createAutoRefreshBackoff(6_000, true);
    expect(backoff.intervalMs()).toBe(12_000);
    expect(backoff.intervalMs()).toBe(12_000);
  });
});
