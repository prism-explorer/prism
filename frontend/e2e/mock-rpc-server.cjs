const http = require("node:http");
const url = require("node:url");

const fixtures = {
  "/accounts/GBRPYHIL2CI3WHZDTOOQFC6EB4RRJC3D5NZ6GNLUYQESY5FU5EDHNAH": {
    account_id: "GBRPYHIL2CI3WHZDTOOQFC6EB4RRJC3D5NZ6GNLUYQESY5FU5EDHNAH",
    sequence: "123456789",
    subentry_count: 42,
    last_modified_ledger: 1000000,
    thresholds: {
      low_threshold: 1,
      med_threshold: 2,
      high_threshold: 3,
    },
    flags: {
      auth_required: false,
      auth_revocable: false,
      auth_immutable: false,
      auth_clawback_enabled: false,
    },
    balances: [
      {
        balance: "100.0000000",
        asset_type: "native",
      },
    ],
    signers: [],
    home_domain: "example.com",
    sponsor: null,
    num_sponsoring: 0,
    num_sponsored: 0,
  },
  "/ledgers/1000": {
    sequence: 1000,
    hash: "a".repeat(64),
    closed_at: "2024-01-01T00:00:00Z",
    operation_count: 50,
    base_fee_in_stroops: 100,
    successful_transaction_count: 25,
    failed_transaction_count: 0,
    protocol_version: 20,
    max_tx_set_size: 1000,
    tx_set_operation_count: 500,
  },
  "/ledgers/1000/transactions": {
    _embedded: {
      records: [],
    },
  },
};

const rpcResponses = {
  simulateTransaction: {
    id: "1",
    jsonrpc: "2.0",
    result: {
      error: null,
      transactionData: "AAAAAgAAAAA=",
      minFeeRate: 100,
      minResourceFee: "0",
      events: [],
      restorePreamble: null,
      invocations: [
        {
          returnValue: "AAAAAwAAAAE=",
          events: [],
        },
      ],
    },
  },
  getLedgerEntries: {
    id: "1",
    jsonrpc: "2.0",
    result: {
      entries: [
        {
          key: "AAAADwAAAAhGaW5hbGl6ZWQ=",
          xdr: "AAAADwAAAAhGaW5hbGl6ZWQAAAAAAAAEA",
          lastModifiedLedgerSeq: "1000000",
          liveUntilLedgerSeq: null,
        },
      ],
      latestLedger: 1000000,
    },
  },
  getContractData: {
    id: "1",
    jsonrpc: "2.0",
    result: {
      xdr: "AAAADwAAAAhGaW5hbGl6ZWQAAAAAAAAEA",
      lastModifiedLedgerSeq: "1000000",
      liveUntilLedgerSeq: null,
    },
  },
};

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200);
    res.end("ok");
    return;
  }

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  if (pathname in fixtures) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(fixtures[pathname]));
    return;
  }

  if (req.method === "POST") {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      let request;
      let id = null;
      try {
        request = JSON.parse(body);
        id = request.id;
      } catch {
        request = null;
      }

      if (!request || !request.method) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            error: { code: -32000, message: "No fixture data" },
          })
        );
        return;
      }

      const methodResponse = rpcResponses[request.method];
      if (methodResponse) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ...methodResponse,
            id,
          })
        );
        return;
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32000, message: "No fixture data" },
        })
      );
    });
    return;
  }

  res.writeHead(404, { "content-type": "application/json" });
  res.end(
    JSON.stringify({
      title: "Resource Missing",
      status: 404,
      detail: "No fixture data",
    })
  );
});

server.listen(8765, "127.0.0.1");
