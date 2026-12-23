import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Account,
  Address,
  Keypair,
  Networks,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { contractId, outerHash, source } from "@/lib/fixtures/tx";
import type { ContractEvent, TransactionRecord } from "@/types";

const horizonMocks = vi.hoisted(() => ({
  getTransaction: vi.fn(),
  getTransactionOperations: vi.fn(async () => []),
  isNotFound: vi.fn(() => false),
  normalizeTransactionHash: vi.fn((hash: string) =>
    /^[0-9a-f]{64}$/i.test(hash) ? hash.toLowerCase() : null
  ),
}));
vi.mock("@/lib/horizon", () => horizonMocks);

const sorobanMocks = vi.hoisted(() => ({
  getContractInfo: vi.fn(async () => ({ status: "missing" as const })),
  getContractWasmInfo: vi.fn(async () => null),
  getInvocationReturnValue: vi.fn(async () => null),
  getTransactionEvents: vi.fn(async (): Promise<ContractEvent[]> => []),
  getTransactionHostError: vi.fn(async (): Promise<string | null> => null),
}));
vi.mock("@/lib/soroban", () => sorobanMocks);

import TxPage from "./page";

function deploymentEnvelope(): string {
  const deployer = Keypair.random().publicKey();
  const preimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({
      address: new Address(deployer).toScAddress(),
      salt: Buffer.alloc(32, 3),
    })
  );
  const op = new xdr.Operation({
    sourceAccount: null,
    body: xdr.OperationBody.invokeHostFunction(
      new xdr.InvokeHostFunctionOp({
        hostFunction: xdr.HostFunction.hostFunctionTypeCreateContractV2(
          new xdr.CreateContractArgsV2({
            contractIdPreimage: preimage,
            executable:
              xdr.ContractExecutable.contractExecutableWasm(
                Buffer.alloc(32, 9)
              ),
            constructorArgs: [xdr.ScVal.scvU32(7)],
          })
        ),
        auth: [],
      })
    ),
  });
  return new TransactionBuilder(new Account(source, "1"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(30)
    .build()
    .toEnvelope()
    .toXDR("base64");
}

function transactionRecord(
  envelopeXdr: string,
  successful: boolean
): TransactionRecord {
  return {
    hash: outerHash,
    ledger: 12345,
    createdAt: "2026-09-14T10:23:22Z",
    sourceAccount: source,
    fee: 100,
    operationCount: 0,
    successful,
    envelopeXdr,
    resultXdr: "AAAAAAAAAAE=",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  horizonMocks.getTransactionOperations.mockResolvedValue([]);
  sorobanMocks.getContractInfo.mockResolvedValue({ status: "missing" });
  sorobanMocks.getContractWasmInfo.mockResolvedValue(null);
  sorobanMocks.getInvocationReturnValue.mockResolvedValue(null);
  sorobanMocks.getTransactionEvents.mockResolvedValue([]);
  sorobanMocks.getTransactionHostError.mockResolvedValue(null);
});

describe("transaction page Soroban lookup for deployments (#430)", () => {
  it("shows constructor events emitted by a contract deployment", async () => {
    const envelopeXdr = deploymentEnvelope();
    horizonMocks.getTransaction.mockResolvedValue(
      transactionRecord(envelopeXdr, true)
    );
    sorobanMocks.getTransactionEvents.mockResolvedValue([
      {
        id: `${outerHash}-0`,
        contractId,
        type: "contract",
        topic: ["created"],
        value: "constructor said hi",
        txHash: outerHash,
        ledger: 12345,
        timestamp: "2026-09-14T10:23:22Z",
      },
    ]);

    const html = renderToStaticMarkup(
      await TxPage({ params: Promise.resolve({ hash: outerHash }) })
    );

    expect(sorobanMocks.getTransactionEvents).toHaveBeenCalledWith(outerHash);
    expect(html).toContain("constructor said hi");
  });

  it("shows the host error when a contract deployment fails", async () => {
    const envelopeXdr = deploymentEnvelope();
    horizonMocks.getTransaction.mockResolvedValue(
      transactionRecord(envelopeXdr, false)
    );
    sorobanMocks.getTransactionHostError.mockResolvedValue(
      "Error(Contract, #3)"
    );

    const html = renderToStaticMarkup(
      await TxPage({ params: Promise.resolve({ hash: outerHash }) })
    );

    expect(sorobanMocks.getTransactionHostError).toHaveBeenCalledWith(
      outerHash
    );
    expect(sorobanMocks.getTransactionEvents).toHaveBeenCalledWith(outerHash);
    expect(html).toContain("Host error");
    expect(html).toContain("Error(Contract, #3)");
  });
});
