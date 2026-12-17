import { NextResponse } from "next/server";
import { getContractInfo, getContractWasmInfo } from "@/lib/soroban";
import { rateLimitRequest, getRateLimitResult } from "@/lib/rate-limit";
import { isContractId } from "@/lib/strkey-validation";

export const dynamic = "force-dynamic";

interface Params {
  params: { id: string };
}

export async function GET(req: Request, { params }: Params) {
  const limited = await rateLimitRequest(req, { scope: "contract-wasm" });
  if (limited) return limited;

  const { result, headers: rateLimitHeaders } = await getRateLimitResult(req, {
    scope: "contract-wasm",
  });

  if (!isContractId(params.id))
    return NextResponse.json(
      { error: "Invalid contract ID" },
      { status: 400, headers: rateLimitHeaders }
    );

  const result_ = await getContractInfo(params.id);
  if (result_.status === "missing") {
    return NextResponse.json(
      { error: "Contract not found" },
      { status: 404, headers: rateLimitHeaders }
    );
  }
  if (result_.status === "unavailable") {
    return NextResponse.json(
      { error: "Contract lookup unavailable" },
      { status: 502, headers: rateLimitHeaders }
    );
  }
  const { info } = result_;
  if (info.executable !== "wasm") {
    return NextResponse.json(
      { error: "This contract has no WASM; it is a Stellar Asset Contract" },
      { status: 400, headers: rateLimitHeaders }
    );
  }
  const wasm = await getContractWasmInfo(params.id);
  if (!wasm) {
    return NextResponse.json(
      { error: "Could not fetch WASM bytecode" },
      { status: 502, headers: rateLimitHeaders }
    );
  }

  const responseHeaders: Record<string, string> = { ...rateLimitHeaders };
  if (wasm.updatedAt) {
    responseHeaders["Cache-Control"] = "public, max-age=31536000, immutable";
    responseHeaders["ETag"] = `"${params.id}"`;
  }

  return NextResponse.json(wasm, { headers: responseHeaders });
}
