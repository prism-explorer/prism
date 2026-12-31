import { rpc } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { backfill } from "./backfill.js";
import { getBackfillCursor, setBackfillCursor } from "./db.js";
import { PAGE_LIMIT } from "./index.js";

vi.mock("./db.js", () => ({
  getBackfillCursor: vi.fn(),
  setBackfillCursor: vi.fn(),
  prisma: {
    $transaction: (run: (db: object) => Promise<void>) => run({}),
  },
}));

describe("backfill", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([null, "saved-page"])(
    "fetches a range without starting the live indexer (cursor %s)",
    async (paginationCursor) => {
      vi.stubEnv("SOROBAN_RPC_URL", "https://rpc.example.org");
      vi.mocked(getBackfillCursor).mockResolvedValue({
        id: 1,
        fromLedger: 1000,
        toLedger: 2000,
        lastLedger: 999,
        paginationCursor,
        completed: false,
        updatedAt: new Date(0),
      });
      const getTransactions = vi
        .spyOn(rpc.Server.prototype, "getTransactions")
        .mockResolvedValue({
          transactions: [],
          latestLedger: 2000,
          oldestLedger: 1,
          latestLedgerCloseTimestamp: 2000,
          oldestLedgerCloseTimestamp: 1,
          cursor: "end",
        });

      await backfill(1000, 2000);

      expect(getTransactions).toHaveBeenCalledTimes(1);
      expect(getTransactions).toHaveBeenCalledWith(
        paginationCursor
          ? { pagination: { limit: PAGE_LIMIT, cursor: paginationCursor } }
          : { startLedger: 1000, pagination: { limit: PAGE_LIMIT } }
      );
      expect(setBackfillCursor).toHaveBeenCalledWith(
        1000,
        2000,
        2000,
        null,
        true,
        expect.anything()
      );
    }
  );
});
