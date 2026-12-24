import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement, ReactNode } from "react";

// No DOM in this suite, so state setters are captured and the button's handler is called directly.
const { setters, stub } = vi.hoisted(() => ({ setters: [] as ReturnType<typeof vi.fn>[], stub: { on: false } }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: <T,>(init: T) => {
      if (!stub.on) return actual.useState(init);
      const set = vi.fn();
      setters.push(set);
      return [init, set];
    },
  };
});
vi.mock("./TransactionCard", () => ({
  default: ({ tx }: { tx: { hash: string } }) => <div>card {tx.hash}</div>,
}));

import LedgerTransactions from "./LedgerTransactions";
import type { TransactionRecord } from "@/types";

const txs = (...hashes: string[]) => hashes.map((hash) => ({ hash }) as TransactionRecord);
const base = { sequence: 12, total: 4, initialRecords: txs("a", "b"), initialNextCursor: "pt1" };

function findButton(node: ReactNode): ReactElement<{ onClick: () => Promise<void> }> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findButton(child);
      if (hit) return hit;
    }
    return null;
  }
  const el = node as ReactElement<{ children?: ReactNode; onClick?: () => Promise<void> }>;
  if (el.type === "button") return el as ReactElement<{ onClick: () => Promise<void> }>;
  return findButton(el.props?.children);
}

async function clickLoadMore(props = base) {
  stub.on = true;
  setters.length = 0;
  const button = findButton(LedgerTransactions(props));
  stub.on = false;
  expect(button).not.toBeNull();
  await button!.props.onClick();
  const [setRecords, setNextCursor, setLoadingMore, setError] = setters;
  return { setRecords, setNextCursor, setLoadingMore, setError };
}

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  stub.on = false;
});

describe("LedgerTransactions rendering (#423)", () => {
  it("shows N of M and Load more while a cursor remains", () => {
    const html = renderToStaticMarkup(<LedgerTransactions {...base} />);
    expect(html).toContain("Showing 2 of 4");
    expect(html).toContain("card a");
    expect(html).toContain("Load more");
  });

  it("hides Load more once every transaction is shown", () => {
    const html = renderToStaticMarkup(<LedgerTransactions {...base} total={2} />);
    expect(html).toContain("Showing 2 of 2");
    expect(html).not.toContain("Load more");
  });

  it("hides Load more without a cursor", () => {
    const html = renderToStaticMarkup(<LedgerTransactions {...base} initialNextCursor={null} />);
    expect(html).not.toContain("Load more");
  });

  it("shows the initial error instead of the list", () => {
    const html = renderToStaticMarkup(<LedgerTransactions {...base} initialError="Boom" />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Boom");
    expect(html).not.toContain("Showing");
  });

  it("renders nothing for an empty ledger", () => {
    const html = renderToStaticMarkup(
      <LedgerTransactions {...base} total={0} initialRecords={[]} initialNextCursor={null} />
    );
    expect(html).toBe("");
  });
});

describe("LedgerTransactions Load more (#423)", () => {
  it("fetches the next page by cursor and appends new records once", async () => {
    const fetchMock = vi.fn(async () => Response.json({ records: txs("b", "c"), nextCursor: "pt2" }));
    vi.stubGlobal("fetch", fetchMock);
    const s = await clickLoadMore({ ...base, initialNextCursor: "p/t 1" });
    expect(fetchMock).toHaveBeenCalledWith("/api/ledger/12/transactions?cursor=p%2Ft%201");
    const update = s.setRecords.mock.calls[0][0];
    expect(update(txs("a", "b")).map((t: TransactionRecord) => t.hash)).toEqual(["a", "b", "c"]);
    expect(s.setNextCursor).toHaveBeenCalledWith("pt2");
    expect(s.setLoadingMore.mock.calls).toEqual([[true], [false]]);
    expect(s.setError.mock.calls).toEqual([[null]]);
  });

  it("clears the cursor on the last page", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ records: txs("c") })));
    const s = await clickLoadMore();
    expect(s.setNextCursor).toHaveBeenCalledWith(null);
  });

  it("shows an error when the API fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 502 })));
    const s = await clickLoadMore();
    expect(s.setRecords).not.toHaveBeenCalled();
    expect(s.setError).toHaveBeenLastCalledWith("Could not load more transactions.");
    expect(s.setLoadingMore).toHaveBeenLastCalledWith(false);
  });

  it("shows a generic error for a non-Error rejection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject("offline")));
    const s = await clickLoadMore();
    expect(s.setError).toHaveBeenLastCalledWith("Could not load more transactions.");
  });
});
