import { NextResponse } from "next/server";
import { getContractInfo, getContractWasmInfo } from "@/lib/soroban";
import { rateLimitRequest } from "@/lib/rate-limit";
import { isContractId } from "@/lib/strkey-validation";

export const dynamic = "force-dynamic";

interface Params {
  params: { id: string };
}

export async function GET(req: Request, { params }: Params) {
  const { response: limited, remaining, resetAt } = await rateLimitRequest(req, { scope: "contract-wasm" });
  if (limited) return limited;
  if (!isContractId(params.id))
    return NextResponse.json({ error: "Invalid contract ID" }, { status: 400 });

  const result = await getContractInfo(params.id);
  if (result.status === "missing") {
    return NextResponse.json({ error: "Contract not found" }, { status: 404 });
  }
  if (result.status === "unavailable") {
    return NextResponse.json(
      { error: "Contract lookup unavailable" },
      { status: 502 }
    );
  }
  const { info } = result;
  if (info.executable !== "wasm") {
    return NextResponse.json(
      { error: "This contract has no WASM; it is a Stellar Asset Contract" },
      { status: 400 }
    );
  }
  const wasm = await getContractWasmInfo(params.id);
  if (!wasm) {
    return NextResponse.json(
      { error: "Could not fetch WASM bytecode" },
      { status: 502 }
    );
  }
  const jsonResponse = NextResponse.json(wasm);
  jsonResponse.headers.set("RateLimit-Limit", "30");
  jsonResponse.headers.set("RateLimit-Remaining", String(remaining));
  jsonResponse.headers.set("RateLimit-Reset", String(resetAt));
  return jsonResponse;
}
