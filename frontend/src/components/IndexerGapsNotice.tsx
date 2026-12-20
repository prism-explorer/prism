"use client";

import { useState } from "react";
import type { IndexedGap } from "@/lib/indexed-db";

export const DEFAULT_VISIBLE_GAPS = 5;

interface Props {
  /** Ledger ranges the indexer skipped; an empty list renders nothing. */
  gaps: IndexedGap[];
  /** Initial expanded state (collapsed by default when there are many gaps). */
  defaultExpanded?: boolean;
}

/**
 * Total number of ledgers covered across all skipped ranges (inclusive).
 */
export function countMissingLedgers(gaps: IndexedGap[]): number {
  return gaps.reduce(
    (sum, gap) => sum + Math.max(0, gap.toLedger - gap.fromLedger + 1),
    0
  );
}

/**
 * Warning shown above indexer-backed history lists. Indexed history has holes
 * when the indexer skipped ledgers, so presenting it as complete would be
 * misleading. Renders no markup at all when there are no gaps.
 */
export default function IndexerGapsNotice({
  gaps,
  defaultExpanded = false,
}: Props) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (gaps.length === 0) return null;

  const totalMissingLedgers = countMissingLedgers(gaps);
  const sortedGaps = [...gaps].sort(
    (a, b) => b.toLedger - a.toLedger || b.fromLedger - a.fromLedger
  );
  const collapsible = sortedGaps.length > DEFAULT_VISIBLE_GAPS;
  const visibleGaps =
    collapsible && !expanded
      ? sortedGaps.slice(0, DEFAULT_VISIBLE_GAPS)
      : sortedGaps;
  const hiddenCount = sortedGaps.length - DEFAULT_VISIBLE_GAPS;

  return (
    <div
      role="status"
      className="mb-6 rounded border border-prism-red bg-prism-red/10 px-4 py-3 text-sm text-prism-red"
    >
      <p className="font-semibold mb-1">
        Indexed history is incomplete — the indexer skipped {gaps.length}{" "}
        {gaps.length === 1 ? "range" : "ranges"} (
        {totalMissingLedgers.toLocaleString("en-US")} missing{" "}
        {totalMissingLedgers === 1 ? "ledger" : "ledgers"}):
      </p>
      <ul className="list-disc list-inside space-y-0.5">
        {visibleGaps.map((gap) => (
          <li key={`${gap.fromLedger}-${gap.toLedger}`}>
            No data for ledgers {gap.fromLedger}–{gap.toLedger}: {gap.reason}
          </li>
        ))}
      </ul>
      {collapsible && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="mt-2 text-xs font-medium underline underline-offset-2 hover:opacity-80"
        >
          {expanded
            ? "Show fewer ranges"
            : `Show all ${sortedGaps.length} ranges (${hiddenCount} more)`}
        </button>
      )}
    </div>
  );
}
