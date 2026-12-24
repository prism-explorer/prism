import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const { getLedger, getLedgerTransactions, getLatestLedger, notFound } = vi.hoisted(() => ({
  getLedger: vi.fn(),
  getLedgerTransactions: vi.fn(),
  getLatestLedger: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({ notFound }));
vi.mock("@/components/TransactionCard", () => ({
  default: ({ tx }: { tx: { hash: string } }) => <div>card {tx.hash}</div>,
}));
vi.mock("@/lib/horizon", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/horizon")>()),
  getLedger,
  getLedgerTransactions,
  getLatestLedger,
}));

import { HorizonError } from "@/lib/horizon";
import LedgerPage, { generateMetadata } from "./page";

const ledger = {
  sequence: 12,
  hash: "abc",
  closedAt: "2026-09-14T10:23:22Z",
  transactionCount: 150,
  successfulTransactionCount: 140,
  failedTransactionCount: 10,
  operationCount: 300,
  baseFee: 100,
  protocolVersion: 22,
  maxTxSetSize: 1000,
  txSetOperationCount: 300,
};
const props = (seq: string) => ({ params: Promise.resolve({ seq }) });
const render = async (seq = "12") => renderToStaticMarkup(await LedgerPage(props(seq)));
const txs = (n: number) => Array.from({ length: n }, (_, i) => ({ hash: `t${i}` }));

beforeEach(() => {
  vi.clearAllMocks();
  getLedger.mockResolvedValue(ledger);
  getLatestLedger.mockResolvedValue({ sequence: 20 });
  getLedgerTransactions.mockResolvedValue({ records: txs(100), nextCursor: "pt99" });
});

describe("ledger generateMetadata (#424)", () => {
  it.each(["abc", "12abc", "4294967296"])("makes no Horizon request for /ledger/%s", async (seq) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const meta = await generateMetadata(props(seq));
    expect(meta).toEqual({ title: `Ledger #${seq}`, description: `Stellar ledger #${seq}.` });
    expect(getLedger).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("describes a valid ledger", async () => {
    const meta = await generateMetadata(props("12"));
    expect(getLedger).toHaveBeenCalledWith(12);
    expect(meta.description).toContain("150 transactions");
  });

  it("falls back when the ledger lookup fails", async () => {
    getLedger.mockRejectedValue(new HorizonError(500, "/ledgers/12"));
    const meta = await generateMetadata(props("12"));
    expect(meta.description).toBe("Stellar ledger #12.");
  });
});

describe("ledger page", () => {
  it.each(["abc", "4294967296"])("404s for %s without calling Horizon", async (seq) => {
    await expect(render(seq)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getLedger).not.toHaveBeenCalled();
  });

  it("404s for a missing ledger and rethrows other errors", async () => {
    getLedger.mockRejectedValueOnce(new HorizonError(404, "/ledgers/12"));
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    getLedger.mockRejectedValueOnce(new HorizonError(500, "/ledgers/12"));
    await expect(render()).rejects.toThrow(/500/);
  });

  it("shows the first page, N of M and Load more (#423)", async () => {
    const html = await render();
    expect(getLedgerTransactions).toHaveBeenCalledWith(12, 100);
    expect(html).toContain("Showing 100 of 150");
    expect(html).toContain("card t99");
    expect(html).toContain("Load more");
  });

  it("hides Load more on the last page", async () => {
    getLedgerTransactions.mockResolvedValue({ records: txs(3) });
    const html = await render();
    expect(html).toContain("Showing 3 of 150");
    expect(html).not.toContain("Load more");
  });

  it("shows an error when the transactions fetch fails (#423)", async () => {
    getLedgerTransactions.mockRejectedValue(new HorizonError(500, "/ledgers/12/transactions"));
    const html = await render();
    expect(html).toContain('role="alert"');
    expect(html).toContain("could not be loaded");
    expect(html).not.toContain("Load more");
  });

  it("omits the section for an empty ledger", async () => {
    getLedger.mockResolvedValue({ ...ledger, transactionCount: 0 });
    getLedgerTransactions.mockResolvedValue({ records: [] });
    expect(await render()).not.toContain("Showing");
  });

  it("links next only when a newer ledger exists", async () => {
    expect(await render()).toContain("/ledger/13");
    getLatestLedger.mockRejectedValue(new Error("down"));
    expect(await render()).not.toContain("/ledger/13");
  });
});
