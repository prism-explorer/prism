// Decoders for the read-only simulation payload returned by Soroban RPC.
//
// Like the rest of the XDR helpers, this stays on the server side of the
// server-action boundary: the SDK's XDR machinery never reaches the browser.
import { Address, xdr } from "@stellar/stellar-sdk";
import type {
  AuthorizationEntry,
  AuthorizedInvocationNode,
  ContractEvent,
  SimulationFootprint,
} from "@/types";
import { scValToDisplay, scValTypeLabel } from "./display";
import { decodeAuthorizationEntry } from "./invocation";

/** Render one authorized call tree, including nested sub-invocations. */
function describeInvocationNode(node: AuthorizedInvocationNode): string {
  const subs = node.subInvocations.map(describeInvocationNode);
  return subs.length === 0 ? node.label : `${node.label} → ${subs.join(" → ")}`;
}

/** Render one decoded authorization entry as "signer authorizes call tree". */
function describeEntry(entry: AuthorizationEntry): string {
  const { credentials, root } = entry;
  const signer =
    credentials.kind === "sourceAccount"
      ? "source account"
      : credentials.kind === "address"
        ? credentials.address
        : credentials.type;
  return `${signer} authorizes ${describeInvocationNode(root)}`;
}

/**
 * Turn simulation `result.auth` entries into lines of the form
 * "address X authorizes contract.fn(args)", including nested calls.
 */
export function describeAuthorizations(
  auth: xdr.SorobanAuthorizationEntry[]
): string[] {
  return auth.map((entry) => {
    try {
      return describeEntry(decodeAuthorizationEntry(entry));
    } catch {
      return "(unparseable authorization)";
    }
  });
}

/**
 * Decode the contract events a simulation emitted. Diagnostic events also
 * contain system/diagnostic entries, which we drop — only `contract` events
 * are meaningful to the Explorer's event log.
 *
 * A simulation has no transaction hash, ledger or close time, so those fields
 * are left empty; EventLog is told not to render them for simulated events.
 */
export function decodeSimulationEvents(
  diagnostics: xdr.DiagnosticEvent[],
  fallbackContractId: string
): ContractEvent[] {
  const events: ContractEvent[] = [];
  diagnostics.forEach((diagnostic, i) => {
    try {
      const event = diagnostic.event();
      if (event.type().name !== "contract") return;
      const body = event.body().v0();
      const contractId = event.contractId()
        ? Address.contract(event.contractId() as unknown as Buffer).toString()
        : fallbackContractId;
      events.push({
        id: `sim-${i}`,
        contractId,
        type: event.type().name,
        topic: body.topics().map(scValToDisplay),
        topicTypes: body.topics().map(scValTypeLabel),
        value: scValToDisplay(body.data()),
        valueType: scValTypeLabel(body.data()),
        txHash: "",
        ledger: 0,
        timestamp: "",
      });
    } catch {
      // A single malformed diagnostic event shouldn't hide the rest.
    }
  });
  return events;
}

/** Render a footprint ledger key as a short, readable description. */
export function describeLedgerKey(key: xdr.LedgerKey): string {
  try {
    const type = key.switch().name;
    if (type === "contractData") {
      const data = key.contractData();
      return `${Address.fromScAddress(data.contract()).toString()} / ${scValToDisplay(data.key())}`;
    }
    if (type === "contractCode") {
      return `wasm ${key.contractCode().hash().toString("hex")}`;
    }
    if (type === "account") {
      return Address.account(
        Buffer.from(key.account().accountId().ed25519())
      ).toString();
    }
    return type;
  } catch {
    return key.switch().name;
  }
}

/** Decode a simulation's Soroban resources into the figures the UI displays. */
export function decodeSimulationFootprint(
  resources: xdr.SorobanResources
): SimulationFootprint {
  const footprint = resources.footprint();
  return {
    readOnly: footprint.readOnly().map(describeLedgerKey),
    readWrite: footprint.readWrite().map(describeLedgerKey),
    readBytes: resources.diskReadBytes(),
    writeBytes: resources.writeBytes(),
  };
}
