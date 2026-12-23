import { NextResponse } from "next/server";
import {
  getLedgerTransactions,
  isNotFound,
  LEDGER_TX_PAGE_SIZE,
  parseLedgerSequence,
} from "@/lib/horizon";
import { rateLimitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

interface Params {
  params: Promise<{ seq: string }>;
}

/** One page of a ledger's transactions, for the ledger page's "Load more". Issue #423. */
export async function GET(req: Request, { params }: Params) {
  const limited = await rateLimitRequest(req, { scope: "ledger" });
  if (limited) return limited;

  const seq = parseLedgerSequence((await params).seq);
  if (seq === null) {
    return NextResponse.json({ error: "Invalid ledger sequence" }, { status: 400 });
  }
  const cursor = new URL(req.url).searchParams.get("cursor") ?? undefined;

  try {
    const page = await getLedgerTransactions(seq, LEDGER_TX_PAGE_SIZE, cursor);
    return NextResponse.json({ records: page.records, nextCursor: page.nextCursor ?? null });
  } catch (err) {
    if (isNotFound(err)) {
      return NextResponse.json({ error: "Ledger not found" }, { status: 404 });
    }
    return NextResponse.json({ error: "Ledger transactions unavailable" }, { status: 502 });
  }
}
