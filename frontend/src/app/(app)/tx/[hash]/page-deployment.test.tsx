import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Account,
  Address,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { getTransaction } from "@/lib/horizon";
import { getTransactionEvents, getTransactionHostError } from "@/lib/soroban";
import TxPage from "./page";

vi.mock("@/lib/horizon", () => ({
  getTransaction: vi.fn(),
  getTransactionOperations: vi.fn().mockResolvedValue([]),
  isNotFound: () => false,
  normalizeTransactionHash: (hash: string) =>
    /^[0-9a-f]{64}$/i.test(hash) ? hash.toLowerCase() : null,
}));

vi.mock("@/lib/soroban", () => ({
  getContractWasmInfo: vi.fn().mockResolvedValue(null),
  getInvocationReturnValue: vi.fn().mockResolvedValue(null),
  getTransactionEvents: vi.fn(),
  getTransactionHostError: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
}));

const TX_HASH = "ab".repeat(32);
const SOURCE = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 1));
const CREATED_CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 9));

function deploymentEnvelopeXdr(): string {
  const deployer = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 4));
  const preimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({
      address: new Address(deployer).toScAddress(),
      salt: Buffer.alloc(32, 3),
    })
  );
  const operation = new xdr.Operation({
    sourceAccount: null,
    body: xdr.OperationBody.invokeHostFunction(
      new xdr.InvokeHostFunctionOp({
        hostFunction: xdr.HostFunction.hostFunctionTypeCreateContractV2(
          new xdr.CreateContractArgsV2({
            contractIdPreimage: preimage,
            executable: xdr.ContractExecutable.contractExecutableWasm(
              Buffer.alloc(32, 7)
            ),
            constructorArgs: [xdr.ScVal.scvSymbol("admin")],
          })
        ),
        auth: [],
      })
    ),
  });
  const source = new Account(Keypair.random().publicKey(), "1");
  const tx = new TransactionBuilder(source, {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(operation)
    .setTimeout(30)
    .build();
  return tx.toEnvelope().toXDR("base64");
}

function resultXdr(successful: boolean): string {
  if (successful) {
    return new xdr.TransactionResult({
      feeCharged: xdr.Int64.fromString("100"),
      result: xdr.TransactionResultResult.txSuccess([]),
      ext: new xdr.TransactionResultExt(0),
    }).toXDR("base64");
  }
  return new xdr.TransactionResult({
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
}

beforeEach(() => {
  vi.mocked(getTransactionHostError).mockReset();
  vi.mocked(getTransactionEvents).mockReset();
  vi.mocked(getTransactionEvents).mockResolvedValue([]);
  vi.mocked(getTransactionHostError).mockResolvedValue(null);
});

describe("TxPage deployment transactions", () => {
  it("shows constructor events emitted by a CreateContractV2 deployment", async () => {
    vi.mocked(getTransaction).mockResolvedValue({
      hash: TX_HASH,
      ledger: 123,
      createdAt: "2026-09-14T10:23:22Z",
      sourceAccount: SOURCE,
      fee: 100,
      operationCount: 1,
      successful: true,
      envelopeXdr: deploymentEnvelopeXdr(),
      resultXdr: resultXdr(true),
    } as never);
    vi.mocked(getTransactionEvents).mockResolvedValue([
      {
        id: "evt-1",
        contractId: CREATED_CONTRACT,
        type: "contract",
        topic: ["initialized"],
        value: "constructor-ran",
        txHash: TX_HASH,
        ledger: 123,
        timestamp: "2026-09-14T10:23:22Z",
      },
    ]);

    const html = renderToStaticMarkup(
      await TxPage({ params: { hash: TX_HASH } })
    );

    expect(getTransactionEvents).toHaveBeenCalledWith(TX_HASH);
    expect(html).toContain("Events");
    expect(html).toContain("initialized");
    expect(html).toContain("constructor-ran");
  });

  it("shows the host error of a failed CreateContractV2 deployment", async () => {
    vi.mocked(getTransaction).mockResolvedValue({
      hash: TX_HASH,
      ledger: 124,
      createdAt: "2026-09-14T10:23:22Z",
      sourceAccount: SOURCE,
      fee: 100,
      operationCount: 1,
      successful: false,
      envelopeXdr: deploymentEnvelopeXdr(),
      resultXdr: resultXdr(false),
    } as never);
    vi.mocked(getTransactionHostError).mockResolvedValue("Error(Contract, #7)");

    const html = renderToStaticMarkup(
      await TxPage({ params: { hash: TX_HASH } })
    );

    expect(getTransactionHostError).toHaveBeenCalledWith(TX_HASH);
    expect(html).toContain("Host error:");
    expect(html).toContain("Error(Contract, #7)");
  });
});
