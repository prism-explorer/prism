-- The init and storage-key migrations created these uniques as indexes, but
-- 20261124110000 drops them with ALTER TABLE ... DROP CONSTRAINT. Turn them
-- into real constraints first so the chain applies to a fresh database (and to
-- databases still stuck before the opIndex migration).
DO $$
BEGIN
  IF to_regclass('"Invocation_txHash_key"') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint WHERE conname = 'Invocation_txHash_key'
     ) THEN
    DROP INDEX "Invocation_txHash_key";
    ALTER TABLE "Invocation"
      ADD CONSTRAINT "Invocation_txHash_key" UNIQUE ("txHash");
  END IF;
END
$$;

DO $$
BEGIN
  IF to_regclass('"StorageChange_txHash_contractId_keyXdr_durability_changeType_key"') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'StorageChange_txHash_contractId_keyXdr_durability_changeType_key'
     ) THEN
    DROP INDEX "StorageChange_txHash_contractId_keyXdr_durability_changeType_key";
    ALTER TABLE "StorageChange"
      ADD CONSTRAINT "StorageChange_txHash_contractId_keyXdr_durability_changeType_key"
      UNIQUE ("txHash", "contractId", "keyXdr", "durability", "changeType");
  END IF;
END
$$;
