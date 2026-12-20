import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import IndexerGapsNotice, {
  DEFAULT_VISIBLE_GAPS,
  countMissingLedgers,
} from "./IndexerGapsNotice";
import type { IndexedGap } from "@/lib/indexed-db";

function makeGaps(count: number): IndexedGap[] {
  return Array.from({ length: count }, (_, idx) => {
    const fromLedger = (idx + 1) * 100;
    const toLedger = fromLedger + 9; // 10 ledgers per gap
    return {
      fromLedger,
      toLedger,
      reason: `downtime #${idx + 1}`,
      createdAt: `2026-11-21T00:${String(idx % 60).padStart(2, "0")}:00Z`,
    };
  });
}

describe("IndexerGapsNotice", () => {
  it("renders a notice for each skipped ledger range when under the limit", () => {
    const gaps: IndexedGap[] = [
      {
        fromLedger: 100,
        toLedger: 200,
        reason: "RPC retention window passed",
        createdAt: "2026-11-21T09:00:00Z",
      },
      {
        fromLedger: 300,
        toLedger: 305,
        reason: "indexer restart",
        createdAt: "2026-11-21T10:00:00Z",
      },
    ];
    const html = renderToStaticMarkup(
      createElement(IndexerGapsNotice, { gaps })
    );

    expect(html).toContain("2 ranges (107 missing ledgers)");
    expect(html).toContain(
      "No data for ledgers 100–200: RPC retention window passed"
    );
    expect(html).toContain("No data for ledgers 300–305: indexer restart");
    expect(html).not.toContain("<button");
  });

  it("renders nothing when there are no gaps", () => {
    expect(
      renderToStaticMarkup(createElement(IndexerGapsNotice, { gaps: [] }))
    ).toBe("");
  });

  it("collapses 50 gaps to a summary and the 5 most recent ranges until expanded", () => {
    const gaps = makeGaps(50);
    expect(countMissingLedgers(gaps)).toBe(500);

    const collapsedHtml = renderToStaticMarkup(
      createElement(IndexerGapsNotice, { gaps })
    );

    expect(collapsedHtml).toContain("50 ranges (500 missing ledgers)");
    expect((collapsedHtml.match(/<li\b/g) ?? []).length).toBe(
      DEFAULT_VISIBLE_GAPS
    );
    // Most recent 5 ranges (5000–5009 down to 4600–4609) are shown
    expect(collapsedHtml).toContain(
      "No data for ledgers 5000–5009: downtime #50"
    );
    expect(collapsedHtml).toContain(
      "No data for ledgers 4600–4609: downtime #46"
    );
    // Older ranges are hidden until expanded
    expect(collapsedHtml).not.toContain(
      "No data for ledgers 4500–4509: downtime #45"
    );
    expect(collapsedHtml).not.toContain(
      "No data for ledgers 100–109: downtime #1"
    );
    expect(collapsedHtml).toContain("Show all 50 ranges (45 more)");

    const expandedHtml = renderToStaticMarkup(
      createElement(IndexerGapsNotice, { gaps, defaultExpanded: true })
    );

    expect((expandedHtml.match(/<li\b/g) ?? []).length).toBe(50);
    expect(expandedHtml).toContain("No data for ledgers 100–109: downtime #1");
    expect(expandedHtml).toContain("Show fewer ranges");
  });
});
