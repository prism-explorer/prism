import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { isIndexerConfigured, checkDatabaseHealth } from "@/lib/indexed-db";
import { rateLimitRequest } from "@/lib/rate-limit";
import { rpc } from "@stellar/stellar-sdk";

export const dynamic = "force-dynamic";

const DEEP_HEALTH_CACHE_MS = 5_000;

interface DeepHealthResult {
  status: number;
  body: Record<string, unknown>;
}

let deepHealthCache:
  | (DeepHealthResult & { expiresAt: number })
  | null = null;
let deepHealthInFlight: Promise<DeepHealthResult> | null = null;

/** Exported for testing only — clears the cached deep health result. */
export function _clearDeepHealthCacheForTesting(): void {
  deepHealthCache = null;
  deepHealthInFlight = null;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const deep = url.searchParams.get("deep") === "1";

  if (!deep) {
    return NextResponse.json({ status: "ok" });
  }

  const limited = await rateLimitRequest(req, { scope: "health-deep" });
  if (limited) return limited;

  if (deepHealthCache && deepHealthCache.expiresAt > Date.now()) {
    return NextResponse.json(deepHealthCache.body, {
      status: deepHealthCache.status,
    });
  }

  deepHealthInFlight ??= runDeepHealthCheck()
    .then((result) => {
      deepHealthCache = {
        ...result,
        expiresAt: Date.now() + DEEP_HEALTH_CACHE_MS,
      };
      return result;
    })
    .finally(() => {
      deepHealthInFlight = null;
    });

  const result = await deepHealthInFlight;
  return NextResponse.json(result.body, { status: result.status });
}

async function runDeepHealthCheck(): Promise<DeepHealthResult> {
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

  if (failed.length > 0) {
    return {
      status: 503,
      body: {
        status: "error",
        failed,
        dependencies,
      },
    };
  }

  return {
    status: 200,
    body: {
      status: "ok",
      dependencies,
    },
  };
}
