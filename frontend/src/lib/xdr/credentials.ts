import type { AuthorizationCredentials } from "@/types";

/**
 * One line saying who signed an authorization entry.
 *
 * Kept free of SDK imports so client components (e.g. AuthorizationTree,
 * rendered by InvokeTool) can use it without pulling XDR decoding into the
 * browser bundle; the entry itself is decoded on the server.
 */
export function describeCredentials(
  credentials: AuthorizationCredentials
): string {
  switch (credentials.kind) {
    case "sourceAccount":
      return "transaction source account";
    case "address":
      return `${credentials.address} (nonce ${credentials.nonce}, expires at ledger ${credentials.expirationLedger})`;
    case "other":
      return credentials.type;
  }
}
