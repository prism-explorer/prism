import { beforeEach, describe, expect, it, vi } from "vitest";

const { getLedgerTransactions, rateLimitRequest } = vi.hoisted(() => ({
  getLedgerTransactions: vi.fn(),
  rateLimitRequest: vi.fn(),
}));

vi.mock("@/lib/horizon", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/horizon")>()),
  getLedgerTransactions,
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimitRequest }));

import { HorizonError } from "@/lib/horizon";
import { GET } from "./route";

const call = (seq: string, query = "") =>
  GET(new Request(`http://localhost/api/ledger/${seq}/transactions${query}`), { params: Promise.resolve({ seq }) });

beforeEach(() => {
  getLedgerTransactions.mockReset();
  rateLimitRequest.mockReset().mockResolvedValue(null);
});

describe("GET /api/ledger/[seq]/transactions (#423)", () => {
  it("returns the page for the given cursor", async () => {
    getLedgerTransactions.mockResolvedValue({ records: [{ hash: "a" }], nextCursor: "pt1" });
    const res = await call("12", "?cursor=pt0");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ records: [{ hash: "a" }], nextCursor: "pt1" });
    expect(getLedgerTransactions).toHaveBeenCalledWith(12, 100, "pt0");
    expect(rateLimitRequest).toHaveBeenCalledWith(expect.any(Request), { scope: "ledger" });
  });

  it("returns a null cursor on the last page and fetches from the start without one", async () => {
    getLedgerTransactions.mockResolvedValue({ records: [] });
    const res = await call("12");
    expect(await res.json()).toEqual({ records: [], nextCursor: null });
    expect(getLedgerTransactions).toHaveBeenCalledWith(12, 100, undefined);
  });

  it.each(["abc", "4294967296"])("rejects %s without calling Horizon", async (seq) => {
    const res = await call(seq);
    expect(res.status).toBe(400);
    expect(getLedgerTransactions).not.toHaveBeenCalled();
  });

  it("passes a rate-limit response through", async () => {
    rateLimitRequest.mockResolvedValue(new Response(null, { status: 429 }));
    const res = await call("12");
    expect(res.status).toBe(429);
    expect(getLedgerTransactions).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing ledger", async () => {
    getLedgerTransactions.mockRejectedValue(new HorizonError(404, "/ledgers/12/transactions"));
    expect((await call("12")).status).toBe(404);
  });

  it("returns 502 when Horizon fails", async () => {
    getLedgerTransactions.mockRejectedValue(new HorizonError(500, "/ledgers/12/transactions"));
    const res = await call("12");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Ledger transactions unavailable" });
  });
});
