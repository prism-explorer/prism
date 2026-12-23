import { NextResponse } from "next/server";
import { xdr } from "@stellar/stellar-sdk";
import {
  getTransaction,
  isNotFound,
  normalizeTransactionHash,
} from "@/lib/horizon";
import {
  getInvocationReturnValue,
  getTransactionEvents,
  getTransactionHostError,
} from "@/lib/soroban";
import {
  decodeDeployments,
  decodeInvocations,
  decodeTransactionFailure,
  getResourceUsage,
} from "@/lib/xdr";
import { rateLimitRequest, getRateLimitResult } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

interface Params {
  params: { hash: string };
}

function isFinalizedTransaction(tx: { ledgerCloseTime: number }): boolean {
  // A transaction is considered finalized after a reasonable time has passed.
  // Using 24 hours as the threshold for caching.
  const ageSeconds = Date.now() / 1000 - tx.ledgerCloseTime;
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

  let invocations: ReturnType<typeof decodeInvocations> = [];
  let deployments: Awaited<ReturnType<typeof decodeDeployments>> = [];
  let resources: ReturnType<typeof getResourceUsage> = null;
  try {
    const envelope = xdr.TransactionEnvelope.fromXDR(tx.envelopeXdr, "base64");
    invocations = decodeInvocations(envelope);
    deployments = await decodeDeployments(envelope);
    resources = getResourceUsage(envelope, tx.fee);
  } catch {
    // Envelope uses a newer XDR type this SDK version cannot decode.
    // Return the Horizon fields with envelope-derived fields set to null (#26).
  }
  const invocation = invocations[0] ?? null;

  const outcome = tx.successful ? null : decodeTransactionFailure(tx.resultXdr);
  const failure = outcome?.status === "failed" ? outcome.failure : null;

  const returnValue = invocation
    ? await getInvocationReturnValue(tx.hash)
    : null;
  const hostError =
    !tx.successful && invocations.length > 0
      ? await getTransactionHostError(tx.hash)
      : null;
  const events =
    invocations.length > 0 ? await getTransactionEvents(tx.hash) : [];

  const responseHeaders: Record<string, string> = { ...rateLimitHeaders };

  if (isFinalizedTransaction(tx)) {
    responseHeaders["Cache-Control"] = "public, max-age=31536000, immutable";
    responseHeaders["ETag"] = `"${hash}"`;
  }

  return NextResponse.json(
    {
      ...tx,
      invocation,
      invocations,
      failure,
      hostError,
      events,
      deployments,
      resources,
      returnValue,
    },
    { headers: responseHeaders }
  );
}
