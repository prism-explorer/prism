import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/horizon", () => ({
  getLedger: vi.fn(),
  getLatestLedger: vi.fn(),
  getLedgerTransactions: vi.fn(),
  isNotFound: vi.fn().mockReturnValue(false),
}));

import { getLedger } from "@/lib/horizon";
import { generateMetadata } from "./page";
import type { LedgerRecord } from "@/types";

const mockedGetLedger = vi.mocked(getLedger);

const ledger: LedgerRecord = {
  sequence: 12,
  hash: "abc",
  closedAt: "2026-01-01T00:00:00Z",
  transactionCount: 3,
  operationCount: 7,
  successfulTransactionCount: 3,
  failedTransactionCount: 0,
  protocolVersion: 21,
  maxTxSetSize: 100,
  txSetOperationCount: 7,
  baseFee: 100,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetLedger.mockResolvedValue(ledger);
});

describe("generateMetadata for /ledger/[seq] (issue #424)", () => {
  it.each(["abc", "12abc", "-1", "1e9", "4294967296"])(
    "makes no Horizon request for an invalid sequence (%s)",
    async (seq) => {
      const metadata = await generateMetadata({ params: { seq } });

      expect(mockedGetLedger).not.toHaveBeenCalled();
      expect(metadata).toEqual({
        title: `Ledger #${seq}`,
        description: `Stellar ledger #${seq}.`,
      });
    }
  );

  it("fetches Horizon for a valid sequence", async () => {
    const metadata = await generateMetadata({ params: { seq: "12" } });

    expect(mockedGetLedger).toHaveBeenCalledWith(12);
    expect(metadata.title).toBe("Ledger #12");
    expect(metadata.description).toContain("Stellar ledger #12");
  });

  it("fetches Horizon for the u32 max sequence", async () => {
    await generateMetadata({ params: { seq: "4294967295" } });

    expect(mockedGetLedger).toHaveBeenCalledWith(4294967295);
  });
});
