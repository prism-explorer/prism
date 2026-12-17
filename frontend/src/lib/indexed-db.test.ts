import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import {
  checkDatabaseHealth,
  isIndexerConfigured,
  poolConfigFromEnv,
  getIndexedInvocationReturnValue,
  getIndexedInvocations,
  getIndexedContract,
  getIndexedContractsByCreator,
  getIndexedTransactionEvents,
  getIndexedEvents,
  getIndexedStorageEntries,
} from "./indexed-db";

const DATABASE_URL = "postgresql://prism:prism@db.example.com:5432/prism";
const REAL_DATABASE_URL = process.env.DATABASE_URL;

describe("poolConfigFromEnv", () => {
  it("keeps pg's defaults when nothing is configured", () => {
    expect(poolConfigFromEnv({ DATABASE_URL })).toEqual({
      connectionString: DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 10_000,
      ssl: undefined,
    });
  });

  it("reads the pool size and idle timeout", () => {
    const config = poolConfigFromEnv({
      DATABASE_URL,
      DATABASE_POOL_MAX: "25",
      DATABASE_IDLE_TIMEOUT_MS: "5000",
    });
    expect(config.max).toBe(25);
    expect(config.idleTimeoutMillis).toBe(5000);
  });

  it("ignores surrounding whitespace and empty values", () => {
    const config = poolConfigFromEnv({
      DATABASE_URL,
      DATABASE_POOL_MAX: " 25 ",
      DATABASE_IDLE_TIMEOUT_MS: "",
    });
    expect(config.max).toBe(25);
    expect(config.idleTimeoutMillis).toBe(10_000);
  });

  it("enables TLS with certificate verification for DATABASE_SSL=true", () => {
    expect(poolConfigFromEnv({ DATABASE_URL, DATABASE_SSL: "true" }).ssl).toBe(
      true
    );
  });

  it("encrypts without verification for DATABASE_SSL=no-verify", () => {
    expect(
      poolConfigFromEnv({ DATABASE_URL, DATABASE_SSL: "no-verify" }).ssl
    ).toEqual({
      rejectUnauthorized: false,
    });
  });

  it("leaves TLS off for DATABASE_SSL=false", () => {
    expect(
      poolConfigFromEnv({ DATABASE_URL, DATABASE_SSL: "false" }).ssl
    ).toBeUndefined();
  });

  it("rejects values that would silently change behaviour", () => {
    expect(() => poolConfigFromEnv({ DATABASE_POOL_MAX: "ten" })).toThrow(
      /DATABASE_POOL_MAX/
    );
    expect(() => poolConfigFromEnv({ DATABASE_POOL_MAX: "0" })).toThrow(
      /DATABASE_POOL_MAX/
    );
    expect(() => poolConfigFromEnv({ DATABASE_IDLE_TIMEOUT_MS: "-1" })).toThrow(
      /DATABASE_IDLE_TIMEOUT_MS/
    );
    expect(() => poolConfigFromEnv({ DATABASE_SSL: "yes" })).toThrow(
      /DATABASE_SSL/
    );
  });
});

describe("isIndexerConfigured and checkDatabaseHealth", () => {
  it("reports false and returns true when DATABASE_URL is not set", async () => {
    const originalUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect(isIndexerConfigured()).toBe(false);
      expect(await checkDatabaseHealth()).toBe(true);
    } finally {
      if (originalUrl) process.env.DATABASE_URL = originalUrl;
    }
  });
});

describe.skipIf(!REAL_DATABASE_URL)("indexed-db queries against real Postgres", () => {
  let pool: Pool;

  beforeAll(() => {
    pool = new Pool({ connectionString: REAL_DATABASE_URL });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("queries the Contract table successfully", async () => {
    const result = await getIndexedContract("CABC123");
    expect(typeof result).toBe("object");
  });

  it("queries the Invocation table for a transaction", async () => {
    const result = await getIndexedInvocationReturnValue("abc123");
    expect(typeof result).toBe("object");
  });

  it("queries invocations with pagination", async () => {
    const result = await getIndexedInvocations("CABC123", { limit: 10 });
    expect(result).toHaveProperty("items");
    expect(result).toHaveProperty("nextCursor");
    expect(Array.isArray(result.items)).toBe(true);
  });

  it("queries contracts by creator", async () => {
    const result = await getIndexedContractsByCreator("GABC123");
    expect(Array.isArray(result)).toBe(true);
  });

  it("queries transaction events", async () => {
    const result = await getIndexedTransactionEvents("abc123");
    expect(typeof result).toBe("object");
  });

  it("queries contract events with pagination", async () => {
    const result = await getIndexedEvents("CABC123", { limit: 10 });
    expect(result).toHaveProperty("items");
    expect(result).toHaveProperty("nextCursor");
    expect(Array.isArray(result.items)).toBe(true);
  });

  it("queries storage entries", async () => {
    const result = await getIndexedStorageEntries("CABC123");
    expect(Array.isArray(result)).toBe(true);
  });
});
