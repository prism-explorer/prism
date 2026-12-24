import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

vi.mock("@/lib/horizon", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/horizon")>();
  return {
    ...actual,
    getTransaction: vi.fn(),
  };
});

vi.mock("@/lib/soroban", () => ({
  getInvocationReturnValue: vi.fn(),
  getTransactionHostError: vi.fn(),
  getTransactionEvents: vi.fn(),
}));

vi.mock("@/lib/xdr", async () => {
  const invocation = await import("@/lib/xdr/invocation");
  return {
    decodeInvocations: invocation.decodeInvocations,
    decodeDeployments: invocation.decodeDeployments,
    getResourceUsage: invocation.getResourceUsage,
    decodeTransactionFailure: vi.fn(),
  };
});

vi.mock("@/lib/rate-limit", () => ({
  rateLimitRequest: vi.fn().mockReturnValue(null),
  getRateLimitResult: vi.fn().mockResolvedValue({ result: null, headers: {} }),
}));

import { getTransaction, HorizonError } from "@/lib/horizon";
import { decodeTransactionFailure } from "@/lib/xdr";
import {
  getInvocationReturnValue,
  getTransactionEvents,
  getTransactionHostError,
} from "@/lib/soroban";
import { GET } from "./route";

const HASH = "a".repeat(64);
const firstContract = StrKey.encodeContract(Buffer.alloc(32, 1));
const secondContract = StrKey.encodeContract(Buffer.alloc(32, 2));

function makeRequest(hash: string) {
  return new Request(`http://localhost/api/tx/${hash}`);
}

function envelopeWith(...operations: xdr.Operation[]): xdr.TransactionEnvelope {
  const account = new Account(Keypair.random().publicKey(), "1");
  const builder = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  });
  for (const op of operations) builder.addOperation(op);
  return builder.setTimeout(30).build().toEnvelope();
}

function transactionFor(envelope: xdr.TransactionEnvelope) {
  return {
    hash: HASH,
    ledger: 12345,
    createdAt: "2026-12-01T00:00:00Z",
    sourceAccount: Keypair.random().publicKey(),
    fee: 100,
    operationCount: 1,
    successful: true,
    envelopeXdr: envelope.toXDR("base64"),
    resultXdr: "",
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/tx/[hash]", () => {
  it.each(["abc", "../ledgers/1", "..%2Fledgers%2F1"])(
    "rejects invalid hash %s without calling Horizon",
    async (hash) => {
      const res = await GET(makeRequest(hash), { params: { hash } });
      expect(res.status).toBe(400);
      expect(getTransaction).not.toHaveBeenCalled();
    }
  );

  it("returns 404 when Horizon reports the transaction missing", async () => {
    vi.mocked(getTransaction).mockRejectedValueOnce(
      new HorizonError(404, `/transactions/${HASH}`)
    );
    const res = await GET(makeRequest(HASH), { params: { hash: HASH } });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Transaction not found" });
  });

  it.each([
    ["a Horizon 503", new HorizonError(503, `/transactions/${HASH}`)],
    ["a timeout", new Error("The operation timed out")],
  ])("returns 502 for %s", async (_name, error) => {
    vi.mocked(getTransaction).mockRejectedValueOnce(error);
    const res = await GET(makeRequest(HASH), { params: { hash: HASH } });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: "Transaction lookup unavailable",
    });
  });

  it("returns every invocation of a multi-call transaction", async () => {
    const envelope = envelopeWith(
      new Contract(firstContract).call("transfer"),
      new Contract(secondContract).call("mint")
    );
    vi.mocked(getTransaction).mockResolvedValueOnce(transactionFor(envelope));
    vi.mocked(getInvocationReturnValue).mockResolvedValueOnce("42");
    vi.mocked(getTransactionEvents).mockResolvedValueOnce([]);

    const res = await GET(makeRequest(HASH), { params: { hash: HASH } });
    expect(res.status).toBe(200);
    const body = await res.json();
    const expected = [
      {
        operationIndex: 0,
        contractId: firstContract,
        functionName: "transfer",
        args: [],
      },
      {
        operationIndex: 1,
        contractId: secondContract,
        functionName: "mint",
        args: [],
      },
    ];
    expect(body.invocations).toEqual(expected);
    expect(body.invocation).toEqual(expected[0]);
    expect(body.failure).toBeNull();
    expect(body.hostError).toBeNull();
    expect(body.events).toEqual([]);
    expect(body.deployments).toEqual([]);
  });

  it("returns the decoded failure, host error and events of a failed call", async () => {
    const envelope = envelopeWith(new Contract(firstContract).call("transfer"));
    const resultXdr = new xdr.TransactionResult({
      feeCharged: xdr.Int64.fromString("100"),
      result: xdr.TransactionResultResult.txFailed([
        xdr.OperationResult.opInner(
          xdr.OperationResultTr.invokeHostFunction(
            xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped()
          )
        ),
      ]),
      ext: new xdr.TransactionResultExt(0),
    }).toXDR("base64");
    const event = {
      id: "event-1",
      contractId: firstContract,
      type: "contract",
      topic: ["transfer"],
      value: "1",
      txHash: HASH,
      ledger: 12345,
      timestamp: "2026-12-01T00:00:00Z",
    };
    vi.mocked(getTransaction).mockResolvedValueOnce({
      ...transactionFor(envelope),
      successful: false,
      resultXdr,
    });
    vi.mocked(getInvocationReturnValue).mockResolvedValueOnce(null);
    vi.mocked(getTransactionHostError).mockResolvedValueOnce(
      "HostError: Error(Contract, #1)"
    );
    vi.mocked(getTransactionEvents).mockResolvedValueOnce([event]);
    vi.mocked(decodeTransactionFailure).mockReturnValueOnce({
      status: "failed",
      failure: {
        resultCode: "txFailed",
        operations: [
          { index: 0, code: "invokeHostFunctionTrapped", failed: true },
        ],
      },
    });

    const res = await GET(makeRequest(HASH), { params: { hash: HASH } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(decodeTransactionFailure).toHaveBeenCalledWith(resultXdr);
    expect(body.failure).toEqual({
      resultCode: "txFailed",
      operations: [
        { index: 0, code: "invokeHostFunctionTrapped", failed: true },
      ],
    });
    expect(body.hostError).toBe("HostError: Error(Contract, #1)");
    expect(body.events).toEqual([event]);
  });

  it("returns contract deployments decoded from the envelope", async () => {
    const deployer = Keypair.random().publicKey();
    const wasmHash = Buffer.alloc(32, 9);
    const envelope = envelopeWith(
      new xdr.Operation({
        sourceAccount: null,
        body: xdr.OperationBody.invokeHostFunction(
          new xdr.InvokeHostFunctionOp({
            hostFunction: xdr.HostFunction.hostFunctionTypeCreateContract(
              new xdr.CreateContractArgs({
                contractIdPreimage:
                  xdr.ContractIdPreimage.contractIdPreimageFromAddress(
                    new xdr.ContractIdPreimageFromAddress({
                      address: new Address(deployer).toScAddress(),
                      salt: Buffer.alloc(32, 3),
                    })
                  ),
                executable:
                  xdr.ContractExecutable.contractExecutableWasm(wasmHash),
              })
            ),
            auth: [],
          })
        ),
      })
    );
    vi.mocked(getTransaction).mockResolvedValueOnce(transactionFor(envelope));

    const res = await GET(makeRequest(HASH), { params: { hash: HASH } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deployments).toEqual([
      {
        operationIndex: 0,
        kind: "createContract",
        wasmHash: "09".repeat(32),
        constructorArgs: [],
      },
    ]);
  });
});
