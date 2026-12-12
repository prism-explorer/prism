import { NextRequest, NextResponse } from "next/server";

/**
 * Cross-origin access for the public read API (#493).
 *
 * The docs present the GET routes under /api/* as a public API, so browser
 * apps on other origins must be able to call them. Send
 * `Access-Control-Allow-Origin: *` on GET (and HEAD) responses and answer
 * preflight (OPTIONS) requests for those routes here.
 *
 * POST /api/contract/:id/simulate deliberately stays same-origin: it is the
 * only write-shaped route, and nothing has decided to open it up.
 */
const SIMULATE_PATH = /^\/api\/contract\/[^/]+\/simulate\/?$/;

const ALLOWED_METHODS = "GET, HEAD, OPTIONS";

function corsHeaders(req: NextRequest): Record<string, string> {
  const requestedHeaders = req.headers.get("access-control-request-headers");
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": ALLOWED_METHODS,
    // Echo what the browser asked for in a preflight; fall back to the
    // headers a plain public-API caller would send.
    "Access-Control-Allow-Headers":
      requestedHeaders ?? "Content-Type, Authorization",
    // Lets cross-origin callers read Retry-After off a 429.
    "Access-Control-Expose-Headers": "Retry-After",
  };
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (SIMULATE_PATH.test(pathname)) {
    return NextResponse.next();
  }

  if (req.method === "OPTIONS") {
    // Only answer preflights for the methods these routes actually serve.
    // A preflight asking for POST belongs to a route that stays same-origin.
    const requestedMethod = req.headers
      .get("access-control-request-method")
      ?.toUpperCase();
    if (
      requestedMethod &&
      requestedMethod !== "GET" &&
      requestedMethod !== "HEAD"
    ) {
      return NextResponse.next();
    }
    return new NextResponse(null, {
      status: 204,
      headers: {
        ...corsHeaders(req),
        "Access-Control-Max-Age": "86400",
        Vary: "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
      },
    });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return NextResponse.next();
  }

  const res = NextResponse.next();
  for (const [key, value] of Object.entries(corsHeaders(req))) {
    res.headers.set(key, value);
  }
  return res;
}

export const config = {
  matcher: ["/api/:path*"],
};
