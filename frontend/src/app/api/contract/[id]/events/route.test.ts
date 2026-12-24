import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/soroban", () => ({
  getContractEventsPage: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimitRequest: vi.fn(() => null),
}));
vi.mock("@/lib/indexed-db", () => ({
  isIndexerConfigured: vi.fn(() => true),
}));

import { GET } from "./route";
import { getContractEventsPage } from "@/lib/soroban";
import { isIndexerConfigured } from "@/lib/indexed-db";

const CONTRACT_ID = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const params = { params: { id: CONTRACT_ID } };
const url = `http://localhost/api/contract/${CONTRACT_ID}/events`;

describe("GET /api/contract/[id]/events", () => {
  it("returns 503 when the indexer database query fails", async () => {
    vi.mocked(isIndexerConfigured).mockReturnValue(true);
    vi.mocked(getContractEventsPage).mockRejectedValue(
      new Error("connect ECONNREFUSED 127.0.0.1:5432")
    );

    const res = await GET(new Request(url), params);

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: "Indexer database unavailable",
    });
  });

  it("preserves the RPC error response when the indexer is not configured", async () => {
    vi.mocked(isIndexerConfigured).mockReturnValue(false);
    vi.mocked(getContractEventsPage).mockResolvedValue({
      items: [],
      nextCursor: null,
      error: "RPC unavailable",
    });

    const res = await GET(new Request(url), params);

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      events: [],
      nextCursor: null,
      error: "RPC unavailable",
    });
  });
});
