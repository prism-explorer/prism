"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { shouldRefresh } from "@/lib/visibility";
import {
  createAutoRefreshBackoff,
  type AutoRefreshBackoff,
} from "@/lib/auto-refresh-backoff";

interface Props {
  intervalMs?: number;
  /**
   * Whether the page's latest server-side load failed (for example Horizon
   * did not answer or returned a 429). Consecutive failures back the refresh
   * interval off; a successful load resets it to `intervalMs`.
   */
  loadFailed?: boolean;
}

/**
 * Periodically re-runs the server components on this route so data stays
 * fresh without a manual reload. There's no push/websocket feed from
 * Horizon or Soroban RPC to subscribe to — this is polling, not a live
 * stream, bounded by the same revalidate window as the underlying fetches.
 */
export default function AutoRefresh({
  intervalMs = 6000,
  loadFailed = false,
}: Props) {
  const router = useRouter();

  // The backoff lives in a ref so it survives the re-renders that each
  // server refresh produces. The page's initial load counts as the first
  // outcome; later outcomes are reported below once per refresh we start.
  const backoffRef = useRef<AutoRefreshBackoff | null>(null);
  if (backoffRef.current === null) {
    backoffRef.current = createAutoRefreshBackoff(intervalMs, loadFailed);
  }
  const [currentIntervalMs, setCurrentIntervalMs] = useState(
    () => backoffRef.current?.intervalMs() ?? intervalMs
  );
  const awaitingResultRef = useRef(false);

  // A refresh we started produces a new commit carrying the load outcome.
  // Report that outcome exactly once, which also keeps counting when
  // consecutive loads fail and `loadFailed` stays true: the boolean alone
  // does not change between those commits, but a refresh is awaiting a
  // result each time.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- must run after every commit, see above
  useEffect(() => {
    if (!awaitingResultRef.current) return;
    awaitingResultRef.current = false;
    const backoff = backoffRef.current;
    if (backoff) setCurrentIntervalMs(backoff.report(loadFailed));
  });

  useEffect(() => {
    // Don't re-run the server components for a tab nobody is looking at.
    // Refresh once when the tab becomes visible again so it isn't stale.
    const refreshIfVisible = () => {
      if (!shouldRefresh(document.visibilityState)) return;
      awaitingResultRef.current = true;
      router.refresh();
    };
    const id = setInterval(refreshIfVisible, currentIntervalMs);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [router, currentIntervalMs]);

  return null;
}
