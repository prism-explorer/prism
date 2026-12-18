import { renderHook, act } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { AutoRefreshProvider, useAutoRefresh } from "./auto-refresh-state";

describe("AutoRefresh backoff", () => {
  it("grows interval after consecutive failures and resets on success", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AutoRefreshProvider baseInterval={1000}>
        {children}
      </AutoRefreshProvider>
    );

    const { result } = renderHook(() => useAutoRefresh(), { wrapper });

    expect(result.current.currentInterval).toBe(1000);

    act(() => {
      result.current.reportFailure();
    });
    expect(result.current.currentInterval).toBe(2000);

    act(() => {
      result.current.reportFailure();
    });
    expect(result.current.currentInterval).toBe(4000);

    act(() => {
      result.current.reportFailure();
    });
    expect(result.current.currentInterval).toBe(8000);

    act(() => {
      result.current.reportSuccess();
    });
    expect(result.current.currentInterval).toBe(1000);
  });

  it("caps backoff at maximum interval", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AutoRefreshProvider baseInterval={10000}>
        {children}
      </AutoRefreshProvider>
    );

    const { result } = renderHook(() => useAutoRefresh(), { wrapper });

    for (let i = 0; i < 10; i++) {
      act(() => {
        result.current.reportFailure();
      });
    }

    expect(result.current.currentInterval).toBe(60000);
  });
});
