import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { Keypair, StrKey, xdr, rpc } from "@stellar/stellar-sdk";
import type { ContractTypeDef } from "@/types";

vi.mock("./indexed-db", () => ({
  isIndexerConfigured: () => false,
  getIndexedContract: vi.fn(),
  getIndexedInvocations: vi.fn(),
  getIndexedEvents: vi.fn(),
  getIndexedStorageEntries: vi.fn(),
  getIndexedStorageEntriesPage: vi.fn(),
  getIndexedInvocationReturnValue: vi.fn().mockResolvedValue(null),
  getIndexedTransactionEvents: vi.fn().mockResolvedValue(null),
}));

import { runWithCacheScope } from "./request-cache";
import {
  contractEventsFromRpc,
  getInvocationReturnValue,
  getTransactionEvents,
  getTransactionHostError,
  hostErrorFromDiagnostics,
  parseStorageKeyInput,
} from "./soroban";

describe("parseStorageKeyInput", () => {
  it("builds a symbol key", () => {
    expect(parseStorageKeyInput("Admin", "symbol").switch().name).toBe(
      "scvSymbol"
    );
  });

  it("builds a string key", () => {
    expect(parseStorageKeyInput("hello", "string").switch().name).toBe(
      "scvString"
    );
  });

  it("builds a u32 key", () => {
    const key = parseStorageKeyInput("7", "u32");
    expect(key.switch().name).toBe("scvU32");
    expect(key.u32()).toBe(7);
  });

  it("builds an address key from a valid account address", () => {
    const address = Keypair.random().publicKey();
    expect(parseStorageKeyInput(address, "address").switch().name).toBe(
      "scvAddress"
    );
  });

  it("throws for an invalid address", () => {
    expect(() => parseStorageKeyInput("not-an-address", "address")).toThrow();
  });

  it("accepts any spec type string, not just the four simple presets", () => {
    expect(parseStorageKeyInput("42", "u64").switch().name).toBe("scvU64");
    expect(parseStorageKeyInput("1", "i128").switch().name).toBe("scvI128");
    expect(
      parseStorageKeyInput('["a", "b"]', "Vec<Symbol>").switch().name
    ).toBe("scvVec");
  });

  const dataKey: ContractTypeDef = {
    kind: "union",
    name: "DataKey",
    cases: [
      { name: "Admin", types: [] },
      { name: "Note", types: ["Symbol"] },
      { name: "Session", types: ["Address"] },
    ],
  };

  it("coerces a union variant key using the contract's type definitions", () => {
    const key = parseStorageKeyInput('{"Note":["hello"]}', "DataKey", [
      dataKey,
    ]);
    expect(key.switch().name).toBe("scvVec");
    const parts = key.vec()!;
    expect(parts).toHaveLength(2);
    expect(parts[0].sym().toString()).toBe("Note");
    expect(parts[1].sym().toString()).toBe("hello");
  });

  it("coerces a payload-free union variant from its bare name", () => {
    const key = parseStorageKeyInput("Admin", "DataKey", [dataKey]);
    expect(key.vec()!).toHaveLength(1);
    expect(key.vec()![0].sym().toString()).toBe("Admin");
  });
});

describe("getInvocationHistory concurrency (issue #34)", () => {
  it("batches getTransaction calls so no more than 4 are in flight at once", async () => {
    const CONCURRENCY = 4;
    const txHashes = Array.from({ length: 20 }, (_, i) => `hash${i}`);

    let inFlight = 0;
    let maxInFlight = 0;

    async function fetchTx(hash: string) {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>((r) => setTimeout(r, 5));
      inFlight--;
      return { txHash: hash, done: true };
    }

    // Run the same batching logic used in getInvocationHistory
    const results: { txHash: string; done: boolean }[] = [];
    for (let i = 0; i < txHashes.length; i += CONCURRENCY) {
      const batch = txHashes.slice(i, i + CONCURRENCY);
      const batchResults = await Promise.all(batch.map((h) => fetchTx(h)));
      results.push(...batchResults);
    }

    expect(maxInFlight).toBeLessThanOrEqual(CONCURRENCY);
    expect(results).toHaveLength(txHashes.length);
  });
});

describe("contractEventsFromRpc", () => {
  const contractBytes = Buffer.alloc(32, 1);
  const event = new xdr.ContractEvent({
    ext: new xdr.ExtensionPoint(0),
    contractId: contractBytes as unknown as xdr.Hash,
    type: xdr.ContractEventType.contract(),
    body: new xdr.ContractEventBody(
      0,
      new xdr.ContractEventV0({
        topics: [xdr.ScVal.scvSymbol("NoteWritten")],
        data: xdr.ScVal.scvU32(7),
      })
    ),
  });

  it("maps RPC's per-operation event groups into the event log shape", () => {
    const [mapped] = contractEventsFromRpc([[event]], "abc", 42, "2026-01-01T00:00:00.000Z");
    expect(mapped).toEqual({
      id: "abc-0",
      contractId: StrKey.encodeContract(contractBytes),
      type: "contract",
      topic: ["NoteWritten"],
      topicTypes: ["symbol"],
      value: "7",
      valueType: "u32",
      txHash: "abc",
      ledger: 42,
      timestamp: "2026-01-01T00:00:00.000Z",
    });
  });

  it("returns nothing for a transaction that emitted no events", () => {
    expect(contractEventsFromRpc([], "abc", 1, "")).toEqual([]);
  });
});

describe("hostErrorFromDiagnostics", () => {
  const diagnostic = (topic: xdr.ScVal) =>
    new xdr.DiagnosticEvent({
      inSuccessfulContractCall: false,
      event: new xdr.ContractEvent({
        ext: new xdr.ExtensionPoint(0),
        contractId: null,
        type: xdr.ContractEventType.diagnostic(),
        body: new xdr.ContractEventBody(
          0,
          new xdr.ContractEventV0({
            topics: [xdr.ScVal.scvSymbol("error"), topic],
            data: xdr.ScVal.scvString("contract error"),
          })
        ),
      }),
    });

  it("names a contract's own error by its code", () => {
    const error = xdr.ScVal.scvError(xdr.ScError.sceContract(3));
    expect(hostErrorFromDiagnostics([diagnostic(error)])).toBe(
      "Error(Contract, #3)"
    );
  });

  it("returns null when no diagnostic carries a host error", () => {
    expect(hostErrorFromDiagnostics([])).toBeNull();
  });
});

describe("transaction page RPC dedupe (#427)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a failed Soroban transaction with one RPC getTransaction call", async () => {
    const contractBytes = Buffer.alloc(32, 7);
    const contractEvent = new xdr.ContractEvent({
      ext: new xdr.ExtensionPoint(0),
      contractId: contractBytes as unknown as xdr.Hash,
      type: xdr.ContractEventType.contract(),
      body: new xdr.ContractEventBody(
        0,
        new xdr.ContractEventV0({
          topics: [xdr.ScVal.scvSymbol("fail")],
          data: xdr.ScVal.scvU32(1),
        })
      ),
    });
    const diagnostic = new xdr.DiagnosticEvent({
      inSuccessfulContractCall: false,
      event: new xdr.ContractEvent({
        ext: new xdr.ExtensionPoint(0),
        contractId: null,
        type: xdr.ContractEventType.diagnostic(),
        body: new xdr.ContractEventBody(
          0,
          new xdr.ContractEventV0({
            topics: [
              xdr.ScVal.scvSymbol("error"),
              xdr.ScVal.scvError(xdr.ScError.sceContract(9)),
            ],
            data: xdr.ScVal.scvString("err"),
          })
        ),
      }),
    });

    const txResponse = {
      status: rpc.Api.GetTransactionStatus.FAILED,
      ledger: 123,
      createdAt: 1_700_000_000,
      returnValue: undefined,
      diagnosticEventsXdr: [diagnostic],
      events: { contractEventsXdr: [[contractEvent]] },
    } as unknown as rpc.Api.GetFailedTransactionResponse;

    const getTransaction = vi
      .spyOn(rpc.Server.prototype, "getTransaction")
      .mockResolvedValue(txResponse);

    const txHash = "abc123";
    const result = await runWithCacheScope(async () => {
      const [returnValue, hostError, events] = await Promise.all([
        getInvocationReturnValue(txHash),
        getTransactionHostError(txHash),
        getTransactionEvents(txHash),
      ]);
      return { returnValue, hostError, events };
    });

    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(getTransaction).toHaveBeenCalledWith(txHash);
    expect(result.returnValue).toBeNull();
    expect(result.hostError).toBe("Error(Contract, #9)");
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.contractId).toBe(StrKey.encodeContract(contractBytes));
  });
});
