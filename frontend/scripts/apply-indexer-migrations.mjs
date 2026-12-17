#!/usr/bin/env node
/**
 * Apply the indexer's Prisma migrations to DATABASE_URL.
 *
 * The frontend query tests run against the same schema the indexer writes, so
 * CI migrates a throwaway Postgres with this before running them. Applied
 * migrations are tracked in "_indexer_migrations", which makes the script safe
 * to re-run against the same database.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../indexer/prisma/migrations"
);

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set");
}

const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();

try {
  await client.query(`
    CREATE TABLE IF NOT EXISTS "_indexer_migrations" (
      "name" TEXT PRIMARY KEY,
      "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const name of names) {
    const applied = await client.query(
      'SELECT 1 FROM "_indexer_migrations" WHERE "name" = $1',
      [name]
    );
    if (applied.rowCount > 0) continue;

    const sql = await readFile(
      path.join(migrationsDir, name, "migration.sql"),
      "utf8"
    );
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query(
        'INSERT INTO "_indexer_migrations" ("name") VALUES ($1)',
        [name]
      );
      await client.query("COMMIT");
      console.log(`applied ${name}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }
} finally {
  await client.end();
}
