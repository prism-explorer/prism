import { NextResponse } from "next/server";
import { getAccount, isNotFound } from "@/lib/horizon";
import { splitMuxedAddress } from "@/lib/muxed";
import { rateLimitRequest } from "@/lib/rate-limit";
import { isAccountId } from "@/lib/strkey-validation";

export const dynamic = "force-dynamic";

interface Params {
  params: { id: string };
}

export async function GET(req: Request, { params }: Params) {
  const limited = await rateLimitRequest(req, { scope: "account" });
  if (limited) return limited;

  const muxed = splitMuxedAddress(params.id);
  const accountId = muxed?.account ?? params.id;
  if (!isAccountId(accountId)) {
    return NextResponse.json({ error: "Invalid account ID" }, { status: 400 });
  }

  try {
    const account = await getAccount(accountId);
    return NextResponse.json(
      muxed ? { ...account, muxedId: muxed.id } : account
    );
  } catch (err) {
    if (isNotFound(err)) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Horizon request failed" },
      { status: 502 }
    );
  }
}
