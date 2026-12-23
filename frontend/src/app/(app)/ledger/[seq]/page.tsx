import Link from "next/link";
import {
  getLatestLedger,
  getLedger,
  getLedgerTransactions,
  isNotFound,
  LEDGER_TX_PAGE_SIZE,
  parseLedgerSequence,
} from "@/lib/horizon";
import { formatTimestampUtc, formatNumber } from "@/lib/format";
import { notFound } from "next/navigation";
import DetailRow from "@/components/DetailRow";
import LedgerTransactions from "@/components/LedgerTransactions";
import type { Metadata } from "next";
import type { TransactionRecord } from "@/types";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ seq: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { seq } = await params;
  const title = `Ledger #${seq}`;
  const seqNum = parseLedgerSequence(seq);
  // Only a valid sequence is worth a Horizon request; anything else 404s in the page.
  if (seqNum === null) return { title, description: `Stellar ledger #${seq}.` };
  try {
    const ledger = await getLedger(seqNum);
    const description = `Stellar ledger #${ledger.sequence} with ${formatNumber(ledger.operationCount)} operations and ${formatNumber(ledger.transactionCount)} transactions.`;
    return {
      title,
      description,
      openGraph: { title, description },
    };
  } catch {
    return {
      title,
      description: `Stellar ledger #${seq}.`,
    };
  }
}

export default async function LedgerPage({ params }: Props) {
  const { seq } = await params;
  const seqNum = parseLedgerSequence(seq);
  if (seqNum === null) notFound();

  let ledger;
  try {
    ledger = await getLedger(seqNum);
  } catch (err) {
    if (isNotFound(err)) notFound();
    throw err;
  }

  // Fetch transactions for this ledger. Issues #279, #423.
  let transactions: TransactionRecord[] = [];
  let txCursor: string | null = null;
  let txError: string | undefined;
  try {
    const txResult = await getLedgerTransactions(seqNum, LEDGER_TX_PAGE_SIZE);
    transactions = txResult.records;
    txCursor = txResult.nextCursor ?? null;
  } catch {
    txError = "Transactions for this ledger could not be loaded from Horizon.";
  }

  // Without a latest ledger we can't tell whether this one is the newest, so
  // leave "next" out rather than link to a ledger that may not exist yet.
  const latest = await getLatestLedger().catch(() => null);
  const prevSeq = seqNum > 1 ? seqNum - 1 : null;
  const nextSeq = latest && seqNum < latest.sequence ? seqNum + 1 : null;

  return (
    <div>
      <h1 className="text-2xl font-bold mb-1">Ledger</h1>
      <p className="text-prism-muted font-mono text-sm mb-4">
        #{ledger.sequence}
      </p>

      <nav
        aria-label="Ledger navigation"
        className="flex justify-between text-sm mb-8"
      >
        <span>
          {prevSeq !== null && (
            <Link
              href={`/ledger/${prevSeq}`}
              className="text-prism-accent hover:underline"
            >
              &larr; Ledger #{prevSeq}
            </Link>
          )}
        </span>
        <span>
          {nextSeq !== null && (
            <Link
              href={`/ledger/${nextSeq}`}
              className="text-prism-accent hover:underline"
            >
              Ledger #{nextSeq} &rarr;
            </Link>
          )}
        </span>
      </nav>

      <dl className="rounded-xl border border-prism-border bg-prism-surface p-6 grid grid-cols-2 gap-4 auto-rows-max">
        <DetailRow label="Hash" value={ledger.hash} mono />
        <DetailRow label="Closed At" value={formatTimestampUtc(ledger.closedAt)} />
        <DetailRow
          label="Protocol Version"
          value={String(ledger.protocolVersion)}
        />
        <DetailRow
          label="Max Tx Set Size"
          value={formatNumber(ledger.maxTxSetSize)}
        />
        <DetailRow
          label="Tx Set Operation Ct"
          value={formatNumber(ledger.txSetOperationCount)}
        />
        <DetailRow
          label="Transactions"
          value={formatNumber(ledger.transactionCount)}
        />
        <DetailRow
          label="Successful Txs"
          value={formatNumber(ledger.successfulTransactionCount)}
        />
        <DetailRow
          label="Failed Txs"
          value={formatNumber(ledger.failedTransactionCount)}
        />
        <DetailRow
          label="Operations"
          value={formatNumber(ledger.operationCount)}
        />
        <DetailRow label="Base Fee" value={`${ledger.baseFee} stroops`} />
      </dl>

      <LedgerTransactions
        sequence={ledger.sequence}
        total={ledger.transactionCount}
        initialRecords={transactions}
        initialNextCursor={txCursor}
        initialError={txError}
      />
    </div>
  );
}
