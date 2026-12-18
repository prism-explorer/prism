import { NextResponse } from "next/server";
export const dynamic = "force-static";
const document = {
  openapi: "3.0.3",
  info: {
    title: "Prism API",
    version: "1.0.0",
    description: "Read-only Soroban explorer API.",
  },
  paths: {
    "/api/health": {
      get: {
        parameters: [
          {
            name: "deep",
            in: "query",
            schema: { type: "string", enum: ["1"] },
            description: "Perform deep health check on dependencies",
          },
        ],
        responses: {
          "200": { description: "Service healthy" },
          "503": { description: "Service unhealthy" },
        },
      },
    },
    "/api/account/{id}": {
      get: {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Account address (G... format)",
          },
        ],
        responses: {
          "200": { description: "Account details" },
          "400": { description: "Invalid account ID" },
          "404": { description: "Account not found" },
          "429": { description: "Rate limited" },
        },
      },
    },
    "/api/ledger/{seq}": {
      get: {
        parameters: [
          {
            name: "seq",
            in: "path",
            required: true,
            schema: { type: "integer" },
            description: "Ledger sequence number",
          },
        ],
        responses: {
          "200": { description: "Ledger details" },
          "400": { description: "Invalid ledger sequence" },
          "404": { description: "Ledger not found" },
          "429": { description: "Rate limited" },
        },
      },
    },
    "/api/tx/{hash}": {
      get: {
        parameters: [
          {
            name: "hash",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Transaction hash",
          },
        ],
        responses: {
          "200": { description: "Transaction details with metadata" },
          "400": { description: "Invalid transaction hash" },
          "404": { description: "Transaction not found" },
          "429": { description: "Rate limited" },
        },
      },
    },
    "/api/contract/{id}": {
      get: {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Contract ID (C... format)",
          },
        ],
        responses: {
          "200": { description: "Contract details" },
          "404": { description: "Not found" },
          "502": { description: "RPC unavailable" },
        },
      },
    },
    "/api/contract/{id}/wasm": {
      get: {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Contract ID (C... format)",
          },
        ],
        responses: {
          "200": { description: "Parsed WASM ABI" },
          "400": { description: "Not a WASM contract" },
          "404": { description: "Not found" },
          "502": { description: "WASM unavailable" },
        },
      },
    },
    "/api/contract/{id}/events": {
      get: {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Contract ID (C... format)",
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", default: 25 },
            description: "Page size",
          },
          {
            name: "cursor",
            in: "query",
            schema: { type: "string" },
            description: "Pagination cursor",
          },
        ],
        responses: {
          "200": { description: "Paged events" },
          "400": { description: "Invalid cursor" },
          "502": { description: "RPC unavailable" },
        },
      },
    },
    "/api/contract/{id}/invocations": {
      get: {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Contract ID (C... format)",
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", default: 25 },
            description: "Page size",
          },
          {
            name: "cursor",
            in: "query",
            schema: { type: "string" },
            description: "Pagination cursor",
          },
        ],
        responses: {
          "200": { description: "Paged invocations" },
          "400": { description: "Invalid cursor" },
          "502": { description: "RPC unavailable" },
        },
      },
    },
    "/api/contract/{id}/storage": {
      get: {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Contract ID (C... format)",
          },
          {
            name: "key",
            in: "query",
            required: true,
            schema: { type: "string" },
            description: "Storage key (as ScVal display string)",
          },
          {
            name: "kind",
            in: "query",
            required: true,
            schema: { type: "string" },
            description: "Storage key type (e.g., Symbol, U32, or contract-defined type)",
          },
          {
            name: "durability",
            in: "query",
            schema: { type: "string", enum: ["persistent", "temporary"] },
            description: "Storage durability (defaults to persistent)",
          },
        ],
        responses: {
          "200": { description: "Storage entry" },
          "400": { description: "Invalid key or parameters" },
          "404": { description: "Not found" },
        },
      },
    },
    "/api/contract/{id}/storage/full": {
      get: {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Contract ID (C... format)",
          },
        ],
        responses: {
          "200": { description: "Indexed storage" },
          "501": { description: "Indexer required" },
        },
      },
    },
    "/api/contract/{id}/simulate": {
      post: {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Contract ID (C... format)",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  function: { type: "string", description: "Function name" },
                  args: {
                    type: "array",
                    description: "Function arguments as ScVal display strings",
                  },
                },
                required: ["function"],
              },
            },
          },
        },
        responses: {
          "200": { description: "Simulation result" },
          "400": { description: "Invalid request" },
          "502": { description: "Simulation failed" },
        },
      },
    },
  },
} as const;
export function GET() {
  return NextResponse.json(document);
}
