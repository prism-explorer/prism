import { NextResponse } from "next/server";
import { getFullStorageEntries } from "@/lib/soroban";
import { isIndexerConfigured } from "@/lib/indexed-db";
import { rateLimitRequest } from "@/lib/rate-limit";
import { isContractId } from "@/lib/strkey-validation";

export const dynamic = "force-dynamic";

interface Params {
  params: { id: string };
}

export async function GET(req: Request, { params }: Params) {
  const { response: limited, remaining, resetAt } = await rateLimitRequest(req, { scope: "contract-storage-full" });
  if (limited) return limited;
  if (!isContractId(params.id))
    return NextResponse.json({ error: "Invalid contract ID" }, { status: 400 });

  if (!isIndexerConfigured()) {
    return NextResponse.json(
      {
        error:
          "No indexer configured for this deployment — full storage enumeration isn't available.",
      },
      { status: 501 }
    );
  }

  const entries = await getFullStorageEntries(params.id);
  const jsonResponse = NextResponse.json({ entries });
  jsonResponse.headers.set("RateLimit-Limit", "30");
  jsonResponse.headers.set("RateLimit-Remaining", String(remaining));
  jsonResponse.headers.set("RateLimit-Reset", String(resetAt));
  return jsonResponse;
}
