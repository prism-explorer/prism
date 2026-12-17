import { NextResponse } from "next/server";
import { xdr } from "@stellar/stellar-sdk";
import {
  getTransaction,
  isNotFound,
  normalizeTransactionHash,
} from "@/lib/horizon";
import { getInvocationReturnValue } from "@/lib/soroban";
import { decodeInvocation, getResourceUsage } from "@/lib/xdr";
import { rateLimitRequest, getRateLimitResult } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

interface Params {
  params: { hash: string };
}

function isFinalizedTransaction(tx: { ledgerCloseTime: number }): boolean {
  // A transaction is considered finalized after a reasonable time has passed.
  // Using 24 hours as the threshold for caching.
  const ageSeconds = (Date.now() / 1000) - tx.ledgerCloseTime;
  return ageSeconds > 24 * 60 * 60;
}

export async function GET(req: Request, { params }: Params) {
  const limited = await rateLimitRequest(req, { scope: "tx" });
  if (limited) return limited;

  const { result, headers: rateLimitHeaders } = await getRateLimitResult(req, {
    scope: "tx",
  });

  const hash = normalizeTransactionHash(params.hash);
  if (!hash) {
    return NextResponse.json(
      { error: "Invalid transaction hash" },
      { status: 400, headers: rateLimitHeaders }
    );
  }

  let tx;
  try {
    tx = await getTransaction(hash);
  } catch (err) {
    if (isNotFound(err)) {
      return NextResponse.json(
        { error: "Transaction not found" },
        { status: 404, headers: rateLimitHeaders }
      );
    }
    return NextResponse.json(
      { error: "Transaction lookup unavailable" },
      { status: 502, headers: rateLimitHeaders }
    );
  }

  let invocation: ReturnType<typeof decodeInvocation> = null;
  let resources: ReturnType<typeof getResourceUsage> = null;
  try {
    const envelope = xdr.TransactionEnvelope.fromXDR(tx.envelopeXdr, "base64");
    invocation = decodeInvocation(envelope);
    resources = getResourceUsage(envelope, tx.fee);
  } catch {
    // Envelope uses a newer XDR type this SDK version cannot decode.
    // Return the Horizon fields with envelope-derived fields set to null (#26).
  }
  const returnValue = invocation
    ? await getInvocationReturnValue(tx.hash)
    : null;

  const responseHeaders: Record<string, string> = { ...rateLimitHeaders };

  if (isFinalizedTransaction(tx)) {
    responseHeaders["Cache-Control"] = "public, max-age=31536000, immutable";
    responseHeaders["ETag"] = `"${hash}"`;
  }

  return NextResponse.json(
    { ...tx, invocation, resources, returnValue },
    { headers: responseHeaders }
  );
}
