import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { isIndexerConfigured, checkDatabaseHealth } from "@/lib/indexed-db";
import { rateLimitRequest } from "@/lib/rate-limit";
import { rpc } from "@stellar/stellar-sdk";

export const dynamic = "force-dynamic";

/**
 * How long one deep result is reused. A deep check hits Horizon, Soroban RPC
 * and (when configured) the database, so sharing the result for a few
 * seconds keeps unauthenticated callers from sending that traffic to the
 * upstream nodes through Prism (#433). Concurrent deep checks also share
 * the single in-flight run instead of each starting their own.
 */
const DEEP_CACHE_MS = 5_000;

interface DeepHealthResult {
  failed: string[];
  dependencies: Record<string, string>;
}

let cachedDeep: { result: DeepHealthResult; expiresAt: number } | undefined;
let inFlightDeep: Promise<DeepHealthResult> | undefined;

async function runDeepChecks(): Promise<DeepHealthResult> {
  const dependencies: Record<string, string> = {};
  const failed: string[] = [];

  // Check Horizon
  try {
    const res = await fetch(`${config.horizonUrl}/`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (res.ok) {
      dependencies.horizon = "ok";
    } else {
      dependencies.horizon = `error: status ${res.status}`;
      failed.push("horizon");
    }
  } catch (err) {
    dependencies.horizon = `error: ${err instanceof Error ? err.message : String(err)}`;
    failed.push("horizon");
  }

  // Check Soroban RPC
  try {
    const server = new rpc.Server(config.sorobanRpcUrl, { timeout: 5_000 });
    const health = await server.getHealth();
    if (health.status === "healthy") {
      dependencies.rpc = "ok";
    } else {
      dependencies.rpc = `error: status ${health.status}`;
      failed.push("rpc");
    }
  } catch (err) {
    dependencies.rpc = `error: ${err instanceof Error ? err.message : String(err)}`;
    failed.push("rpc");
  }

  // Check Indexed Database (if configured)
  if (isIndexerConfigured()) {
    try {
      const dbOk = await checkDatabaseHealth();
      if (dbOk) {
        dependencies.database = "ok";
      } else {
        dependencies.database = "error: connection failed";
        failed.push("database");
      }
    } catch (err) {
      dependencies.database = `error: ${err instanceof Error ? err.message : String(err)}`;
      failed.push("database");
    }
  } else {
    dependencies.database = "skipped";
  }

  return { failed, dependencies };
}

/**
 * The deep result, from cache while it is fresh. Failures are cached too:
 * a down dependency should not be retried by every caller either, and the
 * window is only a few seconds.
 */
function getDeepHealth(): Promise<DeepHealthResult> {
  if (cachedDeep && cachedDeep.expiresAt > Date.now()) {
    return Promise.resolve(cachedDeep.result);
  }
  inFlightDeep ??= runDeepChecks()
    .then((result) => {
      cachedDeep = { result, expiresAt: Date.now() + DEEP_CACHE_MS };
      return result;
    })
    .finally(() => {
      inFlightDeep = undefined;
    });
  return inFlightDeep;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const deep = url.searchParams.get("deep") === "1";

  // The plain check is what the container healthcheck uses: keep it cheap
  // and unlimited, with no upstream calls at all.
  if (!deep) {
    return NextResponse.json({ status: "ok" });
  }

  const limited = await rateLimitRequest(req, { scope: "health-deep" });
  if (limited) return limited;

  const { failed, dependencies } = await getDeepHealth();

  if (failed.length > 0) {
    return NextResponse.json(
      {
        status: "error",
        failed,
        dependencies,
      },
      { status: 503 }
    );
  }

  return NextResponse.json({
    status: "ok",
    dependencies,
  });
}
