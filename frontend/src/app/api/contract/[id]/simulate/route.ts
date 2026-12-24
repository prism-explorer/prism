import { NextResponse } from "next/server";
import { getContractWasmInfo, simulateInvocation } from "@/lib/soroban";
import { coerceArgInput } from "@/lib/xdr";
import { rateLimitRequest } from "@/lib/rate-limit";
import { isAccountId, isContractId } from "@/lib/strkey-validation";
import {
  simulateInputError,
  MAX_SIMULATE_BYTES,
} from "@/lib/simulate-limits";
import type { ContractFunctionSpec, ContractTypeDef } from "@/types";

export const dynamic = "force-dynamic";

interface Params {
  params: { id: string };
}

interface SimulateBody {
  functionName?: string;
  /**
   * `type` is optional. When it is left out, the argument's type comes from the
   * function's declared signature in the contract's spec. When it is given, it
   * must agree with that signature.
   */
  args?: { value: string; type?: string }[];
  /**
   * Optional contract type definitions (structs, unions, enums) used to
   * coerce structured arguments correctly — the same path the UI takes via
   * the server action. When omitted, Prism fetches the types from the WASM
   * (using the cached result when available) so API callers get the same
   * coercion quality as the UI without having to supply the types themselves.
   */
  types?: ContractTypeDef[];
  /** Optional G… account to use as the transaction source. */
  source?: string;
}

/** An argument needs a string `value`; `type` is optional, but a string when given. */
function isArgShape(arg: unknown): arg is { value: string; type?: string } {
  if (typeof arg !== "object" || arg === null) return false;
  const { value, type } = arg as Record<string, unknown>;
  return (
    typeof value === "string" &&
    (type === undefined || typeof type === "string")
  );
}

/**
 * Read the request body, giving up as soon as it passes `maxBytes` so an
 * oversized body is never buffered in full. Returns null when it is too large.
 */
async function readCappedBody(
  req: Request,
  maxBytes: number
): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Normalize a spec type for comparison: "Map<Symbol, U32>" and "map<symbol,u32>" name the same type. */
function normalizeType(type: string): string {
  return type.replace(/\s+/g, "").toLowerCase();
}

/**
 * The spec type to coerce argument `index` as. A type the caller leaves out is
 * taken from the declared signature. A type they give must match it, so a
 * wrong one fails here with a message that names the mismatch, not as a
 * confusing failure from the contract.
 */
function argumentType(
  functionName: string,
  index: number,
  given: string | undefined,
  declared: ContractFunctionSpec | undefined
): string {
  const expected = declared?.inputs[index]?.type;
  if (expected === undefined) {
    if (given === undefined) {
      throw new Error(
        `args[${index}] needs a type, because Prism couldn't read the signature of ${functionName} from this contract.`
      );
    }
    return given;
  }
  if (
    given !== undefined &&
    normalizeType(given) !== normalizeType(expected)
  ) {
    throw new Error(
      `args[${index}] is typed ${given}, but ${functionName} takes ${expected} there.`
    );
  }
  // The declared spelling, not the caller's: coercion matches user-defined
  // type names case-sensitively.
  return expected;
}

export async function POST(req: Request, { params }: Params) {
  const limited = await rateLimitRequest(req, {
    scope: "contract-simulate",
    max: 10,
  });
  if (limited) return limited;
  if (!isContractId(params.id))
    return NextResponse.json({ error: "Invalid contract ID" }, { status: 400 });

  const raw = await readCappedBody(req, MAX_SIMULATE_BYTES);
  if (raw === null) {
    return NextResponse.json(
      { error: "Request body too large" },
      { status: 413 }
    );
  }

  let body: SimulateBody;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const functionName = body?.functionName;
  if (functionName === undefined) {
    return NextResponse.json(
      { error: "Missing required field: functionName" },
      { status: 400 }
    );
  }
  if (typeof functionName !== "string") {
    return NextResponse.json(
      { error: "functionName must be a string" },
      { status: 400 }
    );
  }
  if (!/^[A-Za-z0-9_]{1,32}$/.test(functionName)) {
    return NextResponse.json(
      {
        error:
          "functionName must be a valid Symbol: 1 to 32 characters using only letters, numbers, and underscores",
      },
      { status: 400 }
    );
  }

  const source = body.source;
  if (
    source !== undefined &&
    (typeof source !== "string" || !isAccountId(source))
  ) {
    return NextResponse.json(
      { error: "source must be a G… account address" },
      { status: 400 }
    );
  }

  const args = body.args ?? [];
  if (!Array.isArray(args)) {
    return NextResponse.json(
      { error: "args must be an array" },
      { status: 400 }
    );
  }

  for (let i = 0; i < args.length; i++) {
    if (!isArgShape(args[i])) {
      return NextResponse.json(
        {
          error: `args[${i}] must be { value: string, type?: string }`,
        },
        { status: 400 }
      );
    }
  }

  if (body.types !== undefined) {
    if (!Array.isArray(body.types)) {
      return NextResponse.json(
        { error: "types must be an array of objects with kind and name" },
        { status: 400 }
      );
    }
    for (let i = 0; i < body.types.length; i++) {
      const type = body.types[i] as unknown;
      const shape =
        typeof type === "object" && type !== null
          ? (type as Record<string, unknown>)
          : null;
      if (
        !shape ||
        typeof shape.kind !== "string" ||
        typeof shape.name !== "string"
      ) {
        return NextResponse.json(
          {
            error: `types[${i}] must be an object with kind and name`,
          },
          { status: 400 }
        );
      }
    }
  }

  const tooLarge = simulateInputError(args, body.types ?? []);
  if (tooLarge) {
    return NextResponse.json(
      { success: false, error: tooLarge },
      { status: 400 }
    );
  }

  // The contract's spec supplies the declared signature: it types any argument
  // the caller leaves untyped, checks the ones they do type, and rejects calls
  // that do not match it. It also supplies the type definitions when the caller
  // hasn't sent them.
  const wasm = await getContractWasmInfo(params.id);
  const types: ContractTypeDef[] = body.types ?? wasm?.types ?? [];

  // An empty function list means the spec could not be read, so calls are only
  // checked against a spec that actually declares functions.
  const spec = wasm?.functions ?? [];
  const declared = spec.find((f) => f.name === functionName);
  if (spec.length > 0) {
    if (!declared) {
      const names = spec.map((f) => f.name).join(", ");
      return NextResponse.json(
        {
          success: false,
          error: `Unknown function "${functionName}". The contract declares: ${names}`,
        },
        { status: 400 }
      );
    }
    if (args.length !== declared.inputs.length) {
      return NextResponse.json(
        {
          success: false,
          error: `${declared.name} takes ${declared.inputs.length} argument(s), but ${args.length} were given`,
        },
        { status: 400 }
      );
    }
  }

  try {
    const scArgs = args.map((a, i) =>
      coerceArgInput(
        a.value,
        argumentType(functionName, i, a.type, declared),
        types
      )
    );
    const result = source
      ? await simulateInvocation(params.id, functionName, scArgs, source)
      : await simulateInvocation(params.id, functionName, scArgs);
    const { transportError, ...body } = result;
    return NextResponse.json(body, { status: transportError ? 502 : 200 });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Invalid arguments",
      },
      { status: 400 }
    );
  }
}
