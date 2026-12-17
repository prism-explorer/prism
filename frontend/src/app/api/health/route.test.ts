import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

// Hoisted so the same mock fns survive vi.resetModules(), which each test
// uses (via loadGET) for a fresh route module: fresh deep-health cache and
// fresh rate-limit buckets per test.
const { mockGetHealth, mockIsIndexerConfigured, mockCheckDatabaseHealth } =
  vi.hoisted(() => ({
    mockGetHealth: vi.fn(),
    mockIsIndexerConfigured: vi.fn(),
    mockCheckDatabaseHealth: vi.fn(),
  }));

vi.mock("@stellar/stellar-sdk", () => ({
  rpc: {
    Server: class {
      getHealth = mockGetHealth;
    },
  },
}));

vi.mock("@/lib/indexed-db", () => ({
  isIndexerConfigured: mockIsIndexerConfigured,
  checkDatabaseHealth: mockCheckDatabaseHealth,
}));

// The real rate limiter is used on purpose: the deep route's 429 behaviour
// is part of what is under test, and loadGET gives each test fresh buckets.

const originalFetch = global.fetch;

beforeEach(() => {
  vi.clearAllMocks();
  mockGetHealth.mockResolvedValue({ status: "healthy" });
  mockIsIndexerConfigured.mockReturnValue(true);
  mockCheckDatabaseHealth.mockResolvedValue(true);
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
  } as Response);
});

afterEach(() => {
  global.fetch = originalFetch;
  vi.useRealTimers();
  delete process.env.TRUST_PROXY;
  vi.resetModules();
});

/** Import the route fresh, so its module-level cache starts empty. */
async function loadGET() {
  vi.resetModules();
  const { GET } = await import("./route");
  return GET;
}

function deepReq() {
  return new Request("http://localhost:3000/api/health?deep=1");
}

describe("GET /api/health", () => {
  it("returns 200 { status: 'ok' } cheaply without hitting external dependencies", async () => {
    const GET = await loadGET();
    const req = new Request("http://localhost:3000/api/health");
    const res = await GET(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ status: "ok" });

    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockGetHealth).not.toHaveBeenCalled();
    expect(mockCheckDatabaseHealth).not.toHaveBeenCalled();
  });

  it("returns 200 with all dependencies ok when deep=1 and everything is healthy", async () => {
    const GET = await loadGET();
    const res = await GET(deepReq());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.dependencies).toEqual({
      horizon: "ok",
      rpc: "ok",
      database: "ok",
    });
  });

  it("marks database as skipped when indexer is not configured", async () => {
    mockIsIndexerConfigured.mockReturnValue(false);
    const GET = await loadGET();

    const res = await GET(deepReq());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.dependencies.database).toBe("skipped");
    expect(mockCheckDatabaseHealth).not.toHaveBeenCalled();
  });

  it("returns 503 when Horizon fails", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
    } as Response);
    const GET = await loadGET();

    const res = await GET(deepReq());

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe("error");
    expect(body.failed).toContain("horizon");
    expect(body.dependencies.horizon).toContain("502");
  });

  it("returns 503 when Horizon throws an exception", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("Connection refused"));
    const GET = await loadGET();

    const res = await GET(deepReq());

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe("error");
    expect(body.failed).toContain("horizon");
  });

  it("returns 503 when Soroban RPC fails", async () => {
    mockGetHealth.mockResolvedValue({ status: "degraded" });
    const GET = await loadGET();

    const res = await GET(deepReq());

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe("error");
    expect(body.failed).toContain("rpc");
  });

  it("returns 503 when Database fails", async () => {
    mockCheckDatabaseHealth.mockResolvedValue(false);
    const GET = await loadGET();

    const res = await GET(deepReq());

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe("error");
    expect(body.failed).toContain("database");
  });
});

// Issue #433: the deep check is unauthenticated, so it is rate-limited and
// its result is cached for a few seconds; the plain check is untouched.
describe("GET /api/health?deep=1 caching and rate limiting (#433)", () => {
  it("makes one upstream call each for repeated deep checks within the cache window", async () => {
    const GET = await loadGET();

    for (let i = 0; i < 3; i++) {
      const res = await GET(deepReq());
      expect(res.status).toBe(200);
      expect((await res.json()).status).toBe("ok");
    }

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockGetHealth).toHaveBeenCalledTimes(1);
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(1);
  });

  it("caches a failing deep result too, so a down dependency is not retried per caller", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
    } as Response);
    const GET = await loadGET();

    for (let i = 0; i < 2; i++) {
      const res = await GET(deepReq());
      expect(res.status).toBe(503);
      expect((await res.json()).failed).toContain("horizon");
    }

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockGetHealth).toHaveBeenCalledTimes(1);
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(1);
  });

  it("shares one in-flight run between concurrent deep checks", async () => {
    let releaseFetch: (res: Response) => void = () => {};
    global.fetch = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          releaseFetch = resolve;
        })
    );
    const GET = await loadGET();

    const pending = Promise.all([
      GET(deepReq()),
      GET(deepReq()),
      GET(deepReq()),
    ]);
    // Let all three pass the rate limiter and reach the shared Horizon fetch.
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(global.fetch).toHaveBeenCalledTimes(1);

    releaseFetch({ ok: true, status: 200 } as Response);
    const responses = await pending;

    expect(responses.map((res) => res.status)).toEqual([200, 200, 200]);
    expect(mockGetHealth).toHaveBeenCalledTimes(1);
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(1);
  });

  it("re-checks the upstreams once the cache window has passed", async () => {
    const GET = await loadGET();
    vi.useFakeTimers();

    await GET(deepReq());
    await GET(deepReq());
    expect(global.fetch).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5_001);

    await GET(deepReq());
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(mockGetHealth).toHaveBeenCalledTimes(2);
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(2);

    // The fresh result is cached again for the next window.
    await GET(deepReq());
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("rate-limits deep checks past the limiter default, while the plain check stays unlimited", async () => {
    const GET = await loadGET();

    // 30 is rate-limit.ts's default max per 60s window for a scope.
    for (let i = 0; i < 30; i++) {
      const res = await GET(deepReq());
      expect(res.status).toBe(200);
    }

    const limited = await GET(deepReq());
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();

    // The plain check the container healthcheck uses is not rate-limited
    // and still makes no upstream calls.
    const plain = await GET(new Request("http://localhost:3000/api/health"));
    expect(plain.status).toBe(200);
    expect(await plain.json()).toEqual({ status: "ok" });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
