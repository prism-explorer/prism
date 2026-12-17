import { describe, expect, it } from "vitest";
import {
  backoffDelay,
  commitPage,
  healthReport,
  pruneStorageHistory,
  pruneStorageHistoryIfDue,
  seedLastLedger,
  STORAGE_PRUNE_BATCH_LIMIT,
  type StoragePruneState,
} from "./index.js";

describe("backoffDelay", () => {
  it("doubles the delay for each consecutive failure", () => {
    const upperBound = (failures: number) => backoffDelay(failures, () => 1);
    expect([1, 2, 3, 4].map(upperBound)).toEqual([1000, 2000, 4000, 8000]);
  });

  it("never lets a later failure wait less than an earlier one could, until the cap", () => {
    // Failure 7 onward hits the 60s cap, so the ranges overlap from there on.
    for (let failures = 2; failures <= 6; failures++) {
      const shortest = backoffDelay(failures, () => 0);
      const longestBefore = backoffDelay(failures - 1, () => 1);
      expect(shortest).toBeGreaterThanOrEqual(longestBefore);
    }
  });

  it("caps the delay at the maximum", () => {
    expect(backoffDelay(50, () => 1)).toBe(60_000);
    expect(backoffDelay(50, () => 0)).toBe(30_000);
  });
});

describe("healthReport", () => {
  const base = { cursor: 100, latestLedger: 102, lastPollFailed: false };

  it("is healthy when the cursor is within the lag threshold", () => {
    expect(healthReport(base, 60)).toEqual({ healthy: true, ...base, lag: 2 });
  });

  it("is unhealthy when the lag passes the threshold", () => {
    expect(healthReport({ ...base, latestLedger: 161 }, 60)).toMatchObject({
      healthy: false,
      lag: 61,
    });
    expect(healthReport({ ...base, latestLedger: 160 }, 60)).toMatchObject({
      healthy: true,
      lag: 60,
    });
  });

  it("is unhealthy when the last poll failed", () => {
    expect(healthReport({ ...base, lastPollFailed: true }, 60)).toMatchObject({
      healthy: false,
    });
  });

  it("never reports a negative lag", () => {
    expect(healthReport({ ...base, latestLedger: 90 }, 60)).toMatchObject({
      healthy: true,
      lag: 0,
    });
  });
});

describe("seedLastLedger", () => {
  const network = { latestLedger: 500, oldestLedger: 400 };

  it("seeds at the latest ledger when INDEXER_START_LEDGER is unset or blank", () => {
    expect(seedLastLedger(undefined, network)).toBe(500);
    expect(seedLastLedger("  ", network)).toBe(500);
  });

  it("seeds one below the start ledger, so the start ledger is the first one indexed", () => {
    expect(seedLastLedger("450", network)).toBe(449);
  });

  it("accepts both edges of the retention window", () => {
    expect(seedLastLedger("400", network)).toBe(399);
    expect(seedLastLedger("500", network)).toBe(499);
  });

  it("rejects a start ledger outside the retention window", () => {
    expect(() => seedLastLedger("399", network)).toThrow(/retention window/);
    expect(() => seedLastLedger("501", network)).toThrow(/retention window/);
  });

  it("rejects values that are not positive integers", () => {
    for (const raw of ["abc", "1.5", "0", "-3"]) {
      expect(() => seedLastLedger(raw, network)).toThrow(/positive integer/);
    }
  });
});

describe("commitPage", () => {
  type Client = Parameters<typeof commitPage>[2];

  /**
   * Fake client whose $transaction stages writes and applies them only when the
   * callback resolves, mirroring a rollback on error. `failOn` injects a throw
   * from the named table's write, after earlier writes in the same transaction.
   */
  function fakeClient(failOn?: "indexerCursor") {
    const committed = {
      gaps: [] as unknown[],
      cursor: { lastLedger: 100, paginationCursor: null as string | null },
    };
    const client = {
      $transaction: async (fn: (db: unknown) => Promise<void>) => {
        const staged = {
          gaps: [] as unknown[],
          cursor: undefined as undefined | typeof committed.cursor,
        };
        const db = {
          indexerGap: {
            create: async ({ data }: { data: unknown }) => {
              staged.gaps.push(data);
            },
          },
          indexerCursor: {
            upsert: async ({ update }: { update: typeof committed.cursor }) => {
              if (failOn === "indexerCursor")
                throw new Error("injected failure");
              staged.cursor = update;
            },
          },
        };
        await fn(db);
        committed.gaps.push(...staged.gaps);
        committed.cursor = staged.cursor ?? committed.cursor;
      },
    };
    return { client: client as unknown as Client, committed };
  }

  it("applies the gap record and the cursor together", async () => {
    const { client, committed } = fakeClient();
    const gap = { fromLedger: 101, toLedger: 300, reason: "RPC retention" };
    await commitPage(
      [],
      { lastLedger: 300, paginationCursor: null, gap },
      client
    );
    expect(committed.gaps).toEqual([gap]);
    expect(committed.cursor).toEqual({
      lastLedger: 300,
      paginationCursor: null,
    });
  });

  it("leaves no new rows and an unchanged cursor when a failure follows the inserts", async () => {
    const { client, committed } = fakeClient("indexerCursor");
    const gap = { fromLedger: 101, toLedger: 300, reason: "RPC retention" };
    await expect(
      commitPage([], { lastLedger: 300, paginationCursor: null, gap }, client)
    ).rejects.toThrow("injected failure");
    expect(committed.gaps).toEqual([]);
    expect(committed.cursor).toEqual({
      lastLedger: 100,
      paginationCursor: null,
    });
  });
});

describe("pruneStorageHistory", () => {
  it("does not prune before the retention window has elapsed", async () => {
    const execute = async () => {
      throw new Error("should not query");
    };
    const client = { $executeRaw: execute } as unknown as Parameters<
      typeof pruneStorageHistory
    >[2];
    await expect(pruneStorageHistory(50, 100, client)).resolves.toBe(0);
  });

  it("uses a bounded deletion that excludes the latest observation for each key", async () => {
    let statement = "";
    let cutoff: unknown;
    const execute = async (
      strings: TemplateStringsArray,
      ...values: unknown[]
    ) => {
      statement = strings.join("?");
      cutoff = values[0];
      return 7;
    };
    const client = { $executeRaw: execute } as unknown as Parameters<
      typeof pruneStorageHistory
    >[2];
    await expect(pruneStorageHistory(200, 50, client)).resolves.toBe(7);
    expect(cutoff).toBe(150);
    expect(statement).toContain("LIMIT 1000");
    expect(statement).toContain("EXISTS");
    expect(statement).toContain('newer."keyDisplay" = older."keyDisplay"');
    expect(statement).toContain("newer.ledger > older.ledger");
  });
});

describe("pruneStorageHistoryIfDue", () => {
  const intervalMs = 300_000;

  it("runs prune only once across several polls inside the interval", async () => {
    const calls: Array<[number, number]> = [];
    const prune = async (ledger: number, retention: number) => {
      calls.push([ledger, retention]);
      return 0;
    };
    const state: StoragePruneState = { lastPrunedAtMs: null };
    const start = 1_000_000;

    // First poll is due immediately and forwards cursor and retention.
    await expect(
      pruneStorageHistoryIfDue(state, start, intervalMs, 200, 50, prune)
    ).resolves.toBe(0);
    expect(calls).toEqual([[200, 50]]);

    // Several polls (5s apart, as in the main loop) inside the interval
    // do not prune again.
    for (const offset of [5_000, 10_000, 60_000, intervalMs - 1]) {
      await expect(
        pruneStorageHistoryIfDue(
          state,
          start + offset,
          intervalMs,
          200 + offset / 5_000,
          50,
          prune
        )
      ).resolves.toBe(0);
    }
    expect(calls).toHaveLength(1);

    // Once the interval has elapsed, the next poll prunes again.
    await pruneStorageHistoryIfDue(
      state,
      start + intervalMs,
      intervalMs,
      300,
      50,
      prune
    );
    expect(calls).toEqual([
      [200, 50],
      [300, 50],
    ]);
    expect(state.lastPrunedAtMs).toBe(start + intervalMs);
  });

  it("keeps pruning within a run while batches come back full", async () => {
    const batches = [STORAGE_PRUNE_BATCH_LIMIT, STORAGE_PRUNE_BATCH_LIMIT, 7];
    let calls = 0;
    const prune = async () => {
      calls++;
      return batches.shift() ?? 0;
    };
    const state: StoragePruneState = { lastPrunedAtMs: null };

    await expect(
      pruneStorageHistoryIfDue(state, 1_000, intervalMs, 200, 50, prune)
    ).resolves.toBe(2 * STORAGE_PRUNE_BATCH_LIMIT + 7);
    expect(calls).toBe(3);

    // The next poll inside the interval does not prune again.
    await expect(
      pruneStorageHistoryIfDue(state, 6_000, intervalMs, 201, 50, prune)
    ).resolves.toBe(0);
    expect(calls).toBe(3);
  });

  it("does not record a run when pruning fails, so the next poll retries", async () => {
    const state: StoragePruneState = { lastPrunedAtMs: null };
    const failing = async () => {
      throw new Error("database unavailable");
    };
    await expect(
      pruneStorageHistoryIfDue(state, 1_000, intervalMs, 200, 50, failing)
    ).rejects.toThrow("database unavailable");
    expect(state.lastPrunedAtMs).toBeNull();

    let calls = 0;
    const succeeding = async () => {
      calls++;
      return 3;
    };
    await expect(
      pruneStorageHistoryIfDue(state, 6_000, intervalMs, 200, 50, succeeding)
    ).resolves.toBe(3);
    expect(calls).toBe(1);
    expect(state.lastPrunedAtMs).toBe(6_000);
  });
});
