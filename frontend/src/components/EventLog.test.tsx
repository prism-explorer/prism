import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import EventLog from "./EventLog";
import type { ContractEvent, ContractEventSpec } from "@/types";

describe("EventLog", () => {
  it("shows error state when error is provided", () => {
    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [],
        specs: [],
        error: "Failed to connect to RPC node",
      })
    );

    expect(html).toContain("Couldn't load events");
    expect(html).toContain("Failed to connect to RPC node");
  });

  it("shows default empty message when events list is empty", () => {
    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [],
        specs: [],
        error: null,
      })
    );

    expect(html).toContain("No events emitted");
    expect(html).toContain("~24h");
    expect(html).toContain("retention window");
  });

  it("shows custom empty message when provided", () => {
    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [],
        specs: [],
        error: null,
        emptyMessage: "No events found for this contract",
      })
    );

    expect(html).toContain("No events found for this contract");
    expect(html).not.toContain("~24h");
  });

  it("renders event with matching spec and labelled topics", () => {
    const event: ContractEvent = {
      id: "event-1",
      type: "transfer",
      topic: ["0x01", "0x02"],
      value: "0x03",
      txHash: "abc123def456",
      timestamp: "2026-12-17T10:00:00Z",
    };

    const spec: ContractEventSpec = {
      name: "Transfer",
      doc: "Transfer event documentation",
      topic_specs: [
        { label: "From", doc: "Sender address" },
        { label: "To", doc: "Recipient address" },
      ],
      data_spec: [{ label: "Amount", doc: "Transfer amount" }],
    };

    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [event],
        specs: [spec],
        error: null,
        showMeta: true,
      })
    );

    expect(html).toContain("Transfer");
    expect(html).toContain("From");
    expect(html).toContain("To");
    expect(html).toContain("Amount");
    expect(html).toContain("abc123");
  });

  it("renders event without spec showing raw topics", () => {
    const event: ContractEvent = {
      id: "event-2",
      type: "unknown",
      topic: ["GBUQWP3BOUZX34ULNQG23RQ6F5LGNQJWJ3CQJEXQEUNCODVXMF2B6MXU"],
      value: "0x01",
      txHash: "xyz789",
      timestamp: "2026-12-17T11:00:00Z",
    };

    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [event],
        specs: [],
        error: null,
        showMeta: true,
      })
    );

    expect(html).toContain("unknown");
    expect(html).toContain("Topic:");
    expect(html).toContain("GBUQWP3B");
    expect(html).toContain("href=");
  });

  it("hides transaction and timestamp metadata when showMeta is false", () => {
    const event: ContractEvent = {
      id: "event-3",
      type: "simulated",
      topic: [],
      value: "0x01",
      txHash: "metadata-test",
      timestamp: "2026-12-17T12:00:00Z",
    };

    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [event],
        specs: [],
        error: null,
        showMeta: false,
      })
    );

    expect(html).not.toContain("metadata-test");
    expect(html).not.toContain("tx/");
  });

  it("renders event with data when spec is not found", () => {
    const event: ContractEvent = {
      id: "event-4",
      type: "unknown",
      topic: [],
      value: "0xdead",
      txHash: "data-test",
      timestamp: "2026-12-17T13:00:00Z",
    };

    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [event],
        specs: [],
        error: null,
        showMeta: true,
      })
    );

    expect(html).toContain("0xdead");
    expect(html).toContain("unknown");
  });

  it("renders multiple events", () => {
    const events: ContractEvent[] = [
      {
        id: "event-a",
        type: "event1",
        topic: [],
        value: "0x01",
        txHash: "tx-a",
        timestamp: "2026-12-17T10:00:00Z",
      },
      {
        id: "event-b",
        type: "event2",
        topic: [],
        value: "0x02",
        txHash: "tx-b",
        timestamp: "2026-12-17T10:01:00Z",
      },
    ];

    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events,
        specs: [],
        error: null,
        showMeta: true,
      })
    );

    expect(html).toContain("event1");
    expect(html).toContain("event2");
    expect(html).toContain("tx-a");
    expect(html).toContain("tx-b");
  });

  it("renders event with labelled data from spec", () => {
    const event: ContractEvent = {
      id: "event-5",
      type: "transfer",
      topic: ["0x01"],
      value: "1000",
      txHash: "data-spec-test",
      timestamp: "2026-12-17T14:00:00Z",
    };

    const spec: ContractEventSpec = {
      name: "Transfer",
      doc: "Transfer event",
      topic_specs: [{ label: "From", doc: "Sender" }],
      data_spec: [{ label: "Amount", doc: "Amount transferred" }],
    };

    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [event],
        specs: [spec],
        error: null,
        showMeta: true,
      })
    );

    expect(html).toContain("From");
    expect(html).toContain("Amount");
  });

  it("renders event without topics and without spec match", () => {
    const event: ContractEvent = {
      id: "event-6",
      type: "noTopics",
      topic: [],
      value: "0xaa",
      txHash: "no-topics",
      timestamp: "2026-12-17T15:00:00Z",
    };

    const html = renderToStaticMarkup(
      createElement(EventLog, {
        events: [event],
        specs: [],
        error: null,
        showMeta: true,
      })
    );

    expect(html).toContain("noTopics");
    expect(html).toContain("0xaa");
    expect(html).not.toContain("Topic:");
  });
});
