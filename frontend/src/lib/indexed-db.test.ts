import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "pg";
import {
  checkDatabaseHealth,
  closeIndexedDbPool,
  getIndexedContract,
  getIndexedContractsByCreator,
  getIndexedEvents,
  getIndexedGaps,
  getIndexedInvocationReturnValue,
  getIndexedInvocations,
  getIndexedStorageEntries,
  getIndexedTransactionEvents,
  getIndexerCursor,
  isIndexerConfigured,
  poolConfigFromEnv,
} from "./indexed-db";
import { parsePageRequest } from "./history-cursor";

const DATABASE_URL = "postgresql://prism:prism@db.example.com:5432/prism";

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

const CONTRACT_A = "CTEST511AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const CONTRACT_B = "CTEST511BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const CONTRACT_C = "CTEST511CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC";
const CREATOR_X = "GCTEST511CREATORX";
const CREATOR_Y = "GCTEST511CREATORY";
const TEST_CONTRACTS = [CONTRACT_A, CONTRACT_B, CONTRACT_C];
const TEST_KEY_HASHES = [
  "test511-h1",
  "test511-h2",
  "test511-h3",
  "test511-h4",
];

/**
 * Prisma stores DateTime as TIMESTAMP(3) without a zone, which node-postgres
 * reads back as a local-time Date. Build the expected ISO string the same way.
 */
function pgTimestamp(value: string): string {
  const [date, time] = value.split(" ");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute, second] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute, second).toISOString();
}

describe.skipIf(!process.env.DATABASE_URL)(
  "indexed-db queries against Postgres",
  () => {
    let db: Client;
    let savedCursor: {
      lastLedger: number;
      paginationCursor: string | null;
      updatedAt: Date;
    } | null;

    async function cleanup(): Promise<void> {
      await db.query(`DELETE FROM "Invocation" WHERE "contractId" = ANY($1)`, [
        TEST_CONTRACTS,
      ]);
      await db.query(
        `DELETE FROM "ContractEventRecord" WHERE "contractId" = ANY($1)`,
        [TEST_CONTRACTS]
      );
      await db.query(
        `DELETE FROM "StorageChange" WHERE "contractId" = ANY($1)`,
        [TEST_CONTRACTS]
      );
      await db.query(`DELETE FROM "TtlChange" WHERE "keyHash" = ANY($1)`, [
        TEST_KEY_HASHES,
      ]);
      await db.query(`DELETE FROM "Contract" WHERE "contractId" = ANY($1)`, [
        TEST_CONTRACTS,
      ]);
      await db.query(
        `DELETE FROM "IndexerGap" WHERE "reason" LIKE 'test-511-%'`
      );
    }

    async function seed(): Promise<void> {
      await db.query(`
        INSERT INTO "Contract" ("contractId", creator, "deploymentLedger", "deploymentTxHash", "createdAt")
        VALUES
          ('${CONTRACT_A}', '${CREATOR_X}', 50, 'test511-deploy-a', '2026-01-01 00:00:00'),
          ('${CONTRACT_B}', '${CREATOR_X}', 70, 'test511-deploy-b', '2026-01-01 00:00:00'),
          ('${CONTRACT_C}', '${CREATOR_Y}', 60, 'test511-deploy-c', '2026-01-01 00:00:00')
      `);

      await db.query(`
        INSERT INTO "Invocation" (id, "txHash", "opIndex", ledger, "createdAt", "contractId", "functionName", args, successful, "sourceAccount", "returnValue")
        VALUES
          ('inv-511-a1', 'tx-511-a1', 0, 100, '2026-01-01 00:00:01', '${CONTRACT_A}', 'transfer', '{"amount": 1}', true, 'GSOURCE1', 'RETURN-511'),
          ('inv-511-a2', 'tx-511-a2', 0, 101, '2026-01-01 00:00:02', '${CONTRACT_A}', 'mint', '{"amount": 2}', false, 'GSOURCE2', NULL),
          ('inv-511-a3', 'tx-511-a3', 0, 102, '2026-01-01 00:00:03', '${CONTRACT_A}', 'burn', '{"amount": 3}', true, 'GSOURCE3', NULL),
          ('inv-511-b1', 'tx-511-b1', 0, 103, '2026-01-01 00:00:04', '${CONTRACT_B}', 'transfer', '{}', true, 'GSOURCE4', NULL)
      `);

      await db.query(`
        INSERT INTO "ContractEventRecord" (id, "eventId", "contractId", type, topic, value, "txHash", ledger, "createdAt")
        VALUES
          ('ev-511-a-10', 'tx-511-ev-a-0-0', '${CONTRACT_A}', 'contract', '["transfer", "GTOPIC"]', 'value-10', 'tx-511-ev-a', 10, '2026-01-01 00:00:10'),
          ('ev-511-a-11', 'tx-511-ev-a-0-1', '${CONTRACT_A}', 'contract', '["transfer", "GTOPIC"]', 'value-11', 'tx-511-ev-a', 11, '2026-01-01 00:00:11'),
          ('ev-511-a-12', 'tx-511-ev-a-1-0', '${CONTRACT_A}', 'contract', '["transfer", "GTOPIC"]', 'value-12', 'tx-511-ev-a', 12, '2026-01-01 00:00:12'),
          ('ev-511-b-13', 'tx-511-ev-b-0-0', '${CONTRACT_B}', 'contract', '["mint"]', 'value-13', 'tx-511-ev-b', 13, '2026-01-01 00:00:13')
      `);

      await db.query(`
        INSERT INTO "StorageChange" (id, "contractId", durability, "keyDisplay", "keyXdr", "valueDisplay", "keyHash", "changeType", ledger, "txHash", "opIndex", "createdAt")
        VALUES
          ('sc-511-1', '${CONTRACT_A}', 'persistent', 'k1', 'xdr-1', 'v1', 'test511-h1', 'updated', 5, 'tx-511-sc-1', 0, '2026-01-01 00:00:05'),
          ('sc-511-2', '${CONTRACT_A}', 'persistent', 'k1', 'xdr-2', 'v2', 'test511-h1', 'updated', 8, 'tx-511-sc-2', 0, '2026-01-01 00:00:08'),
          ('sc-511-3', '${CONTRACT_A}', 'persistent', 'k2', 'xdr-3', 'gone', 'test511-h2', 'removed', 9, 'tx-511-sc-3', 0, '2026-01-01 00:00:09'),
          ('sc-511-4', '${CONTRACT_A}', 'temporary', 'k3', 'xdr-4', 'v3', 'test511-h3', 'created', 7, 'tx-511-sc-4', 0, '2026-01-01 00:00:07'),
          ('sc-511-5', '${CONTRACT_A}', 'instance', 'k4', 'xdr-5', 'v4', 'test511-h4', 'state', 6, 'tx-511-sc-5', 0, '2026-01-01 00:00:06'),
          ('sc-511-6', '${CONTRACT_B}', 'persistent', 'k1', 'xdr-6', 'vb', 'test511-h1', 'updated', 20, 'tx-511-sc-6', 0, '2026-01-01 00:00:20')
      `);

      await db.query(`
        INSERT INTO "TtlChange" (id, "keyHash", "liveUntilLedger", ledger, "txHash")
        VALUES
          ('ttl-511-1', 'test511-h1', 100, 7, 'tx-511-ttl-1'),
          ('ttl-511-2', 'test511-h1', 200, 9, 'tx-511-ttl-2'),
          ('ttl-511-3', 'test511-h2', 150, 9, 'tx-511-ttl-3')
      `);

      await db.query(`
        INSERT INTO "IndexerGap" (id, "fromLedger", "toLedger", reason, "createdAt")
        VALUES
          ('gap-511-b', 30, 31, 'test-511-gap-b', '2026-01-01 00:00:30'),
          ('gap-511-a', 20, 21, 'test-511-gap-a', '2026-01-01 00:00:20')
      `);

      await db.query(`
        INSERT INTO "IndexerCursor" (id, "lastLedger", "paginationCursor", "updatedAt")
        VALUES (1, 777, NULL, '2026-01-02 03:04:05')
        ON CONFLICT (id) DO UPDATE SET
          "lastLedger" = EXCLUDED."lastLedger",
          "paginationCursor" = EXCLUDED."paginationCursor",
          "updatedAt" = EXCLUDED."updatedAt"
      `);
    }

    beforeAll(async () => {
      db = new Client({ connectionString: process.env.DATABASE_URL });
      await db.connect();
      const { rows } = await db.query(
        `SELECT "lastLedger", "paginationCursor", "updatedAt" FROM "IndexerCursor" WHERE id = 1`
      );
      savedCursor = rows[0] ?? null;
    });

    afterAll(async () => {
      await cleanup();
      await db.query(`DELETE FROM "IndexerCursor" WHERE id = 1`);
      if (savedCursor) {
        await db.query(
          `INSERT INTO "IndexerCursor" (id, "lastLedger", "paginationCursor", "updatedAt") VALUES (1, $1, $2, $3)`,
          [
            savedCursor.lastLedger,
            savedCursor.paginationCursor,
            savedCursor.updatedAt,
          ]
        );
      }
      await db.end();
      await closeIndexedDbPool();
    });

    beforeEach(async () => {
      await cleanup();
      await seed();
    });

    it("reports the database as healthy", async () => {
      await expect(checkDatabaseHealth()).resolves.toBe(true);
    });

    it("reads the stored return value for a transaction", async () => {
      await expect(getIndexedInvocationReturnValue("tx-511-a1")).resolves.toBe(
        "RETURN-511"
      );
      await expect(
        getIndexedInvocationReturnValue("tx-511-a2")
      ).resolves.toBeNull();
      await expect(
        getIndexedInvocationReturnValue("tx-511-missing")
      ).resolves.toBeNull();
    });

    it("pages a contract's invocations newest first", async () => {
      const first = await getIndexedInvocations(CONTRACT_A, { limit: 2 });
      expect(first.items.map((item) => item.txHash)).toEqual([
        "tx-511-a3",
        "tx-511-a2",
      ]);
      expect(first.items[0]).toEqual({
        txHash: "tx-511-a3",
        ledger: 102,
        createdAt: pgTimestamp("2026-01-01 00:00:03"),
        functionName: "burn",
        args: { amount: 3 },
        successful: true,
        sourceAccount: "GSOURCE3",
      });
      expect(first.nextCursor).not.toBeNull();

      const request = parsePageRequest(
        new URL(`http://localhost/?cursor=${first.nextCursor}`),
        20
      );
      const second = await getIndexedInvocations(CONTRACT_A, {
        limit: 2,
        before: request!.before,
      });
      expect(second.items.map((item) => item.txHash)).toEqual(["tx-511-a1"]);
      expect(second.nextCursor).toBeNull();

      const other = await getIndexedInvocations(CONTRACT_B, { limit: 2 });
      expect(other.items.map((item) => item.txHash)).toEqual(["tx-511-b1"]);
    });

    it("looks up a deployed contract", async () => {
      await expect(getIndexedContract(CONTRACT_A)).resolves.toEqual({
        creator: CREATOR_X,
        deploymentLedger: 50,
      });
      await expect(getIndexedContract("CTEST511MISSING")).resolves.toBeNull();
    });

    it("lists a creator's contracts newest deployment first", async () => {
      await expect(getIndexedContractsByCreator(CREATOR_X)).resolves.toEqual([
        { contractId: CONTRACT_B, deploymentLedger: 70 },
        { contractId: CONTRACT_A, deploymentLedger: 50 },
      ]);
      await expect(getIndexedContractsByCreator(CREATOR_Y)).resolves.toEqual([
        { contractId: CONTRACT_C, deploymentLedger: 60 },
      ]);
      await expect(getIndexedContractsByCreator("GNOBODY")).resolves.toEqual(
        []
      );
    });

    it("pages a contract's events newest first", async () => {
      const first = await getIndexedEvents(CONTRACT_A, { limit: 2 });
      expect(first.items.map((item) => item.eventId)).toEqual([
        "tx-511-ev-a-1-0",
        "tx-511-ev-a-0-1",
      ]);
      expect(first.items[0]).toEqual({
        eventId: "tx-511-ev-a-1-0",
        type: "contract",
        topic: ["transfer", "GTOPIC"],
        value: "value-12",
        txHash: "tx-511-ev-a",
        ledger: 12,
        createdAt: pgTimestamp("2026-01-01 00:00:12"),
      });
      expect(first.nextCursor).not.toBeNull();

      const request = parsePageRequest(
        new URL(`http://localhost/?cursor=${first.nextCursor}`),
        20
      );
      const second = await getIndexedEvents(CONTRACT_A, {
        limit: 2,
        before: request!.before,
      });
      expect(second.items.map((item) => item.eventId)).toEqual([
        "tx-511-ev-a-0-0",
      ]);
      expect(second.nextCursor).toBeNull();
    });

    it("returns every event for a transaction in emission order", async () => {
      const events = await getIndexedTransactionEvents("tx-511-ev-a");
      expect(events?.map((event) => event.eventId)).toEqual([
        "tx-511-ev-a-0-0",
        "tx-511-ev-a-0-1",
        "tx-511-ev-a-1-0",
      ]);
      expect(events?.[0]).toMatchObject({
        contractId: CONTRACT_A,
        txHash: "tx-511-ev-a",
        ledger: 10,
      });
      await expect(
        getIndexedTransactionEvents("tx-511-missing")
      ).resolves.toEqual([]);
    });

    it("returns the latest value per storage key with its TTL", async () => {
      const entries = await getIndexedStorageEntries(CONTRACT_A);
      expect(entries).toHaveLength(2);
      const byKey = Object.fromEntries(
        entries.map((entry) => [entry.keyDisplay, entry])
      );
      expect(byKey.k1).toEqual({
        durability: "persistent",
        keyDisplay: "k1",
        valueDisplay: "v2",
        ledger: 8,
        liveUntilLedger: 200,
      });
      expect(byKey.k3).toEqual({
        durability: "temporary",
        keyDisplay: "k3",
        valueDisplay: "v3",
        ledger: 7,
        liveUntilLedger: null,
      });
      expect(byKey.k2).toBeUndefined();
      expect(byKey.k4).toBeUndefined();
    });

    it("lists indexer gaps in ledger order", async () => {
      const gaps = (await getIndexedGaps()).filter((gap) =>
        gap.reason.startsWith("test-511")
      );
      expect(gaps).toEqual([
        {
          fromLedger: 20,
          toLedger: 21,
          reason: "test-511-gap-a",
          createdAt: pgTimestamp("2026-01-01 00:00:20"),
        },
        {
          fromLedger: 30,
          toLedger: 31,
          reason: "test-511-gap-b",
          createdAt: pgTimestamp("2026-01-01 00:00:30"),
        },
      ]);
    });

    it("reads the indexer cursor", async () => {
      await expect(getIndexerCursor()).resolves.toEqual({
        lastLedger: 777,
        updatedAt: pgTimestamp("2026-01-02 03:04:05"),
      });
    });

    it("returns null when the indexer cursor is absent", async () => {
      await db.query(`DELETE FROM "IndexerCursor" WHERE id = 1`);
      await expect(getIndexerCursor()).resolves.toBeNull();
    });
  }
);
