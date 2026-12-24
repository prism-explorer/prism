"use client";

import { useState } from "react";
import TransactionCard from "./TransactionCard";
import { appendUnique } from "@/lib/list-pagination";
import { formatNumber } from "@/lib/format";
import type { TransactionRecord } from "@/types";

interface Props {
  sequence: number;
  total: number;
  initialRecords: TransactionRecord[];
  initialNextCursor: string | null;
  initialError?: string;
}

/** A ledger's transactions, a page at a time with "Load more". Issue #423. */
export default function LedgerTransactions({
  sequence,
  total,
  initialRecords,
  initialNextCursor,
  initialError,
}: Props) {
  const [records, setRecords] = useState(initialRecords);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/ledger/${sequence}/transactions?cursor=${encodeURIComponent(nextCursor)}`
      );
      if (!res.ok) throw new Error("Could not load more transactions.");
      const data = await res.json();
      setRecords((prev) => appendUnique(prev, data.records as TransactionRecord[], (tx) => tx.hash));
      setNextCursor(data.nextCursor ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load more transactions.");
    } finally {
      setLoadingMore(false);
    }
  }

  if (initialError) {
    return (
      <div className="mt-8">
        <h2 className="text-xl font-bold mb-4">Transactions</h2>
        <p role="alert" className="text-sm text-prism-red">
          {initialError}
        </p>
      </div>
    );
  }

  if (total === 0 && records.length === 0) return null;

  return (
    <div className="mt-8">
      <h2 className="text-xl font-bold mb-1">Transactions</h2>
      <p className="text-sm text-prism-muted mb-4">
        Showing {formatNumber(records.length)} of {formatNumber(total)}
      </p>
      <div className="space-y-3">
        {records.map((tx) => (
          <TransactionCard key={tx.hash} tx={tx} />
        ))}
      </div>
      {nextCursor && records.length < total && (
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="border border-prism-border px-4 py-2 rounded-lg text-xs font-medium text-prism-muted hover:text-prism-strong transition disabled:opacity-50"
          >
            {loadingMore ? "Loading more…" : "Load more"}
          </button>
          {error && (
            <span role="alert" className="text-xs text-prism-red">
              {error}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
