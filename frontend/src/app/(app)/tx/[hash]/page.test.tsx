import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showcaseEnvelope, source, contractId } from "@/lib/fixtures/tx";
import type {
  ContractEvent,
  OperationInvocation,
  TransactionRecord,
} from "@/types";

vi.mock("@/lib/horizon", () => ({
  getTransaction: vi.fn(),
  getTransactionOperations: vi.fn(),
  isNotFound: vi.fn(() => false),
  normalizeTransactionHash: vi.fn((hash: string) => hash),
}));
vi.mock("@/lib/soroban", () => ({
  getContractInfo: vi.fn(),
  getContractWasmInfo: vi.fn(),
  getInvocationReturnValue: vi.fn(),
  getTransactionEvents: vi.fn(),
  getTransactionHostError: vi.fn(),
}));
vi.mock("@/lib/xdr", () => ({
  decodeAuthorizations: vi.fn(() => []),
  decodeDeployments: vi.fn(async () => []),
  decodeInvocations: vi.fn(),
  decodePreconditions: vi.fn(() => null),
  decodeSignatures: vi.fn(() => null),
  decodeTransactionFailure: vi.fn(() => ({ status: "undecodable" })),
  getResourceUsage: vi.fn(() => null),
}));
vi.mock("@/lib/contract-error", () => ({
  describeContractError: vi.fn(() => null),
}));
vi.mock("@/lib/format", () => ({
  formatFee: vi.fn(() => "100"),
  formatMemoDetail: vi.fn(() => null),
  formatNumber: vi.fn((value: number) => String(value)),
  formatTimestampUtc: vi.fn(() => "timestamp"),
  stroopsToXlm: vi.fn(() => "0.00001"),
}));
vi.mock("@/lib/linkify", () => ({
  addressHref: vi.fn(() => "/account"),
}));
vi.mock("@/lib/muxed", () => ({
  splitMuxedAddress: vi.fn(() => null),
}));
vi.mock("@/components/AuthorizationTree", () => ({ default: () => null }));
vi.mock("@/components/CopyButton", () => ({ default: () => null }));
vi.mock("@/components/DetailRow", () => ({ default: () => null }));
vi.mock("@/components/EventLog", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import TxPage from "./page";
import {
  getTransaction,
  getTransactionOperations,
  isNotFound,
  normalizeTransactionHash,
} from "@/lib/horizon";
import {
  getContractInfo,
  getContractWasmInfo,
  getInvocationReturnValue,
  getTransactionEvents,
  getTransactionHostError,
} from "@/lib/soroban";
import {
  decodeAuthorizations,
  decodeDeployments,
  decodeInvocations,
  decodePreconditions,
  decodeSignatures,
  decodeTransactionFailure,
  getResourceUsage,
} from "@/lib/xdr";

const HASH = "a".repeat(64);
const tx: TransactionRecord = {
  hash: HASH,
  ledger: 1,
  createdAt: "2026-12-01T00:00:00Z",
  sourceAccount: source,
  fee: 100,
  operationCount: 1,
  successful: false,
  memoType: "none",
  envelopeXdr: showcaseEnvelope.toXDR("base64"),
  resultXdr: "AAAAAAAAAAE=",
};
const invocation: OperationInvocation = {
  operationIndex: 0,
  contractId,
  functionName: "hello",
  args: [],
};
const event: ContractEvent = {
  id: "event-1",
  contractId,
  type: "contract",
  topic: [],
  value: "value",
  txHash: HASH,
  ledger: 1,
  timestamp: tx.createdAt,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getTransaction).mockResolvedValue(tx);
  vi.mocked(getTransactionOperations).mockResolvedValue([]);
  vi.mocked(isNotFound).mockReturnValue(false);
  vi.mocked(normalizeTransactionHash).mockImplementation((hash) => hash);
  vi.mocked(getContractInfo).mockResolvedValue({ status: "missing" });
  vi.mocked(getContractWasmInfo).mockResolvedValue(null);
  vi.mocked(getInvocationReturnValue).mockResolvedValue("42");
  vi.mocked(getTransactionEvents).mockResolvedValue([event]);
  vi.mocked(getTransactionHostError).mockResolvedValue("HostError");
  vi.mocked(decodeAuthorizations).mockReturnValue([]);
  vi.mocked(decodeDeployments).mockResolvedValue([]);
  vi.mocked(decodeInvocations).mockReturnValue([invocation]);
  vi.mocked(decodePreconditions).mockReturnValue(null);
  vi.mocked(decodeSignatures).mockReturnValue(null);
  vi.mocked(decodeTransactionFailure).mockReturnValue({
    status: "undecodable",
  });
  vi.mocked(getResourceUsage).mockReturnValue(null);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("transaction detail page lookups", () => {
  it("starts independent lookups before any of their delayed results resolve", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(getInvocationReturnValue).mockImplementation(async () => {
      await gate;
      return "42";
    });
    vi.mocked(getTransactionHostError).mockImplementation(async () => {
      await gate;
      return "HostError";
    });
    vi.mocked(getTransactionEvents).mockImplementation(async () => {
      await gate;
      return [event];
    });
    vi.mocked(getTransactionOperations).mockImplementation(async () => {
      await gate;
      return [];
    });

    const page = TxPage({ params: Promise.resolve({ hash: HASH }) });
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(getInvocationReturnValue).toHaveBeenCalledOnce();
      expect(getTransactionHostError).toHaveBeenCalledOnce();
      expect(getTransactionEvents).toHaveBeenCalledOnce();
      expect(getTransactionOperations).toHaveBeenCalledOnce();
      expect(getContractInfo).not.toHaveBeenCalled();
      expect(getContractWasmInfo).not.toHaveBeenCalled();
    } finally {
      release();
      await page;
    }

    expect(getContractWasmInfo).toHaveBeenCalledWith(contractId);
    expect(getContractInfo).toHaveBeenCalledWith(contractId);
  });
});
