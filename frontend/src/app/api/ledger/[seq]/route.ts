import { NextResponse } from "next/server";
import { getLedger, isNotFound } from "@/lib/horizon";
import { rateLimitRequest, getRateLimitResult } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

interface Params {
  params: { seq: string };
}

function isFinalizedLedger(ledger: { closeTime: number }): boolean {
  // A ledger is considered finalized if it's not in the most recent 24 hours.
  const ageSeconds = (Date.now() / 1000) - ledger.closeTime;
  return ageSeconds > 24 * 60 * 60;
}

export async function GET(req: Request, { params }: Params) {
  const limited = await rateLimitRequest(req, { scope: "ledger" });
  if (limited) return limited;

  const { result, headers: rateLimitHeaders } = await getRateLimitResult(req, {
    scope: "ledger",
  });

  if (!/^\d+$/.test(params.seq)) {
    return NextResponse.json(
      { error: "Invalid ledger sequence" },
      { status: 400, headers: rateLimitHeaders }
    );
  }
  const seq = parseInt(params.seq, 10);
  if (seq > 4_294_967_295) {
    return NextResponse.json(
      { error: "Invalid ledger sequence" },
      { status: 400, headers: rateLimitHeaders }
    );
  }

  try {
    const ledger = await getLedger(seq);
    const responseHeaders: Record<string, string> = { ...rateLimitHeaders };

    if (isFinalizedLedger(ledger)) {
      responseHeaders["Cache-Control"] = "public, max-age=31536000, immutable";
      responseHeaders["ETag"] = `"${seq}"`;
    }

    return NextResponse.json(ledger, { headers: responseHeaders });
  } catch (err) {
    if (isNotFound(err)) {
      return NextResponse.json(
        { error: "Ledger not found" },
        { status: 404, headers: rateLimitHeaders }
      );
    }
    return NextResponse.json(
      { error: "Ledger lookup unavailable" },
      { status: 502, headers: rateLimitHeaders }
    );
  }
}
