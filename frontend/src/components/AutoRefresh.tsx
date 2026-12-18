"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { shouldRefresh } from "@/lib/visibility";
import { useAutoRefresh } from "@/lib/auto-refresh-state";

interface Props {
  intervalMs?: number;
}

/**
 * Periodically re-runs the server components on this route so data stays
 * fresh without a manual reload. There's no push/websocket feed from
 * Horizon or Soroban RPC to subscribe to — this is polling, not a live
 * stream, bounded by the same revalidate window as the underlying fetches.
 *
 * When pages report failures via useAutoRefresh, the interval backs off
 * exponentially up to a maximum, resetting on success.
 */
export default function AutoRefresh({ intervalMs = 6000 }: Props) {
  const router = useRouter();
  const { currentInterval } = useAutoRefresh();

  useEffect(() => {
    const refreshIfVisible = () => {
      if (shouldRefresh(document.visibilityState)) router.refresh();
    };
    const id = setInterval(refreshIfVisible, currentInterval);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [router, currentInterval]);

  return null;
}
