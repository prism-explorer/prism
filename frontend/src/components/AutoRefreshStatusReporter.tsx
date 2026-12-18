"use client";

import { useEffect } from "react";
import { useAutoRefresh } from "@/lib/auto-refresh-state";

interface Props {
  /** Whether the page load failed (passed from server component) */
  failed: boolean;
}

/**
 * Reports page load status to AutoRefresh for backoff management.
 * When a page fails to load data from Horizon/RPC, this component
 * reports the failure so AutoRefresh can back off on refresh intervals.
 */
export default function AutoRefreshStatusReporter({ failed }: Props) {
  const { reportSuccess, reportFailure } = useAutoRefresh();

  useEffect(() => {
    if (failed) {
      reportFailure();
    } else {
      reportSuccess();
    }
  }, [failed, reportSuccess, reportFailure]);

  return null;
}
