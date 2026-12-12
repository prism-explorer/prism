/**
 * Tests for CORS on the public API (#493).
 *
 * GET responses under /api/* carry `Access-Control-Allow-Origin: *` so
 * browser apps on other origins can call the public API, and preflight
 * OPTIONS requests are answered. POST /api/contract/:id/simulate stays
 * same-origin.
 */
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { config, middleware } from "./middleware";

const ORIGIN = { Origin: "https://example.com" };

function req(
  path: string,
  init: { method?: string; headers?: Record<string, string> } = {}
) {
  return new NextRequest(`http://localhost${path}`, init);
}

describe("CORS for GET API routes (#493)", () => {
  it("sends Access-Control-Allow-Origin: * on /api/ledger/1", async () => {
    const res = middleware(req("/api/ledger/1", { headers: ORIGIN }));
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("sends the header on GET responses without an Origin too", async () => {
    const res = middleware(req("/api/ledger/1"));
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it.each([
    "/api/health",
    "/api/tx/abc123",
    "/api/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7",
    "/api/contract/CBASE62IDENTIFIER",
    "/api/contract/CBASE62IDENTIFIER/wasm",
    "/api/contract/CBASE62IDENTIFIER/events",
    "/api/contract/CBASE62IDENTIFIER/invocations",
    "/api/contract/CBASE62IDENTIFIER/storage/full",
    "/api/openapi",
  ])("sends Access-Control-Allow-Origin: * on GET %s", (path) => {
    const res = middleware(req(path, { headers: ORIGIN }));
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("GET");
  });

  it("limits the middleware matcher to /api/*", () => {
    expect(config.matcher).toEqual(["/api/:path*"]);
  });
});

describe("CORS preflight requests (#493)", () => {
  it("answers an OPTIONS preflight for /api/ledger/1 with 204", async () => {
    const res = middleware(
      req("/api/ledger/1", {
        method: "OPTIONS",
        headers: {
          ...ORIGIN,
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "content-type",
        },
      })
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("GET");
    expect(res.headers.get("Access-Control-Allow-Headers")).toContain(
      "content-type"
    );
  });

  it("answers a preflight that sends no requested-method header", async () => {
    const res = middleware(
      req("/api/ledger/1", { method: "OPTIONS", headers: ORIGIN })
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  it("does not grant a preflight asking for POST on a GET route", async () => {
    const res = middleware(
      req("/api/ledger/1", {
        method: "OPTIONS",
        headers: {
          ...ORIGIN,
          "Access-Control-Request-Method": "POST",
        },
      })
    );
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("simulate stays same-origin (#493)", () => {
  const simulate = "/api/contract/CBASE62IDENTIFIER/simulate";

  it("sends no CORS header on POST simulate responses", async () => {
    const res = middleware(req(simulate, { method: "POST", headers: ORIGIN }));
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("does not answer a preflight for simulate", async () => {
    const res = middleware(
      req(simulate, {
        method: "OPTIONS",
        headers: {
          ...ORIGIN,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type",
        },
      })
    );
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(res.status).not.toBe(204);
  });

  it("sends no CORS header on other non-GET requests", async () => {
    const res = middleware(
      req("/api/ledger/1", { method: "POST", headers: ORIGIN })
    );
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
