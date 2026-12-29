// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContractEvent, InvocationHistoryItem } from "@/types";
import type { VisibilityPollOptions } from "@/lib/visibility-poll";
import LiveEventLog from "./LiveEventLog";
import LiveInvocationHistory from "./LiveInvocationHistory";

const polling = vi.hoisted(() => ({
  refresh: null as VisibilityPollOptions["refresh"] | null,
}));
vi.mock("@/lib/visibility-poll", () => ({
  startVisibilityPolling: ({ refresh }: VisibilityPollOptions) => {
    polling.refresh = refresh;
    return () => {
      polling.refresh = null;
    };
  },
}));
// Keep the pagination components and their React state real; simplify row rendering.
vi.mock("./EventLog", () => ({
  default: ({ events }: { events: ContractEvent[] }) => (
    <div>{events.map((event) => event.id).join(",")}</div>
  ),
}));
vi.mock("./InvocationHistory", () => ({
  default: ({ items }: { items: InvocationHistoryItem[] }) => (
    <div>{items.map((item) => item.txHash).join(",")}</div>
  ),
}));

const fetchMock = vi.fn<typeof fetch>();
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

for (const endpoint of ["events", "invocations"] as const) {
  describe(endpoint, () => {
    function item(id: string) {
      return {
        id,
        txHash: id,
        contractId: "contract",
        type: "contract",
        topic: [],
        value: "",
        ledger: 1,
        timestamp: "2026-01-01",
        successful: true,
      };
    }
    function response(id: string | null, nextCursor: string | null) {
      return Response.json({ [endpoint]: id ? [item(id)] : [], nextCursor });
    }
    async function mount() {
      await act(async () => {
        root.render(
          endpoint === "events" ? (
            <LiveEventLog
              contractId="contract"
              initialEvents={[item("first")]}
              initialNextCursor="page2"
              limit={1}
              rpcFallback={false}
              title="Events"
            />
          ) : (
            <LiveInvocationHistory
              contractId="contract"
              initialItems={[item("first")]}
              initialNextCursor="page2"
              limit={1}
              derivedFromEvents={false}
              title="Invocations"
            />
          )
        );
      });
    }
    async function loadOlder() {
      const button = container.querySelector("button");
      expect(button?.textContent).toBe("Load older");
      await act(async () => button!.click());
    }
    async function poll() {
      await act(async () => {
        await polling.refresh!();
      });
    }
    it("delays the next poll according to Retry-After on a 429", async () => {
      await mount();
      fetchMock.mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "60" } })
      );
      await act(async () => {
        expect(await polling.refresh!()).toBe(60_000);
      });
      expect(container.textContent).toContain("first");
    });
    it("loads page three after loading page two and refreshing the first page", async () => {
      await mount();
      fetchMock.mockResolvedValueOnce(response("second", "page3"));
      await loadOlder();
      fetchMock.mockResolvedValueOnce(response("new-first", "page2-new"));
      await poll();
      expect(container.textContent).toContain("new-first,second");
      fetchMock.mockResolvedValueOnce(response("third", null));
      await loadOlder();
      expect(fetchMock).toHaveBeenLastCalledWith(
        `/api/contract/contract/${endpoint}?cursor=page3`
      );
      expect(container.textContent).toContain("new-first,second,third");
    });
    it("keeps an exhausted cursor even when the older page was empty", async () => {
      await mount();
      fetchMock.mockResolvedValueOnce(response(null, null));
      await loadOlder();
      fetchMock.mockResolvedValueOnce(response("new-first", "page2-new"));
      await poll();
      expect(container.querySelector("button")).toBeNull();
    });
    it("does not let a poll already in flight rewind a successful older load", async () => {
      await mount();
      let finishPoll!: (value: Response) => void;
      fetchMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishPoll = resolve;
          })
      );
      const pending = polling.refresh!();
      fetchMock.mockResolvedValueOnce(response("second", "page3"));
      await loadOlder();
      await act(async () => {
        finishPoll(response("new-first", "page2-new"));
        await pending;
      });
      fetchMock.mockResolvedValueOnce(response("third", null));
      await loadOlder();
      expect(fetchMock).toHaveBeenLastCalledWith(
        `/api/contract/contract/${endpoint}?cursor=page3`
      );
    });
    it("updates the first-page cursor before any older page succeeds", async () => {
      await mount();
      fetchMock.mockResolvedValueOnce(Response.json({}, { status: 500 }));
      await loadOlder();
      fetchMock.mockResolvedValueOnce(response("new-first", "page2-new"));
      await poll();
      fetchMock.mockResolvedValueOnce(response("second", null));
      await loadOlder();
      expect(fetchMock).toHaveBeenLastCalledWith(
        `/api/contract/contract/${endpoint}?cursor=page2-new`
      );
    });
  });
}
