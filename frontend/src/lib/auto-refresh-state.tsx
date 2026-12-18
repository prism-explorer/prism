"use client";

import { createContext, useContext, useCallback, useRef, useState, ReactNode } from "react";

interface AutoRefreshContextType {
  reportSuccess: () => void;
  reportFailure: () => void;
  currentInterval: number;
}

const AutoRefreshContext = createContext<AutoRefreshContextType | undefined>(undefined);

const MAX_BACKOFF_MS = 60000; // 60 seconds
const BACKOFF_MULTIPLIER = 2;

export function AutoRefreshProvider({ children, baseInterval }: { children: ReactNode; baseInterval: number }) {
  const [currentInterval, setCurrentInterval] = useState(baseInterval);
  const failureCountRef = useRef(0);

  const reportSuccess = useCallback(() => {
    if (failureCountRef.current > 0) {
      failureCountRef.current = 0;
      setCurrentInterval(baseInterval);
    }
  }, [baseInterval]);

  const reportFailure = useCallback(() => {
    failureCountRef.current += 1;
    const newInterval = Math.min(
      baseInterval * Math.pow(BACKOFF_MULTIPLIER, failureCountRef.current - 1),
      MAX_BACKOFF_MS
    );
    setCurrentInterval(newInterval);
  }, [baseInterval]);

  return (
    <AutoRefreshContext.Provider value={{ reportSuccess, reportFailure, currentInterval }}>
      {children}
    </AutoRefreshContext.Provider>
  );
}

export function useAutoRefresh() {
  const context = useContext(AutoRefreshContext);
  if (context === undefined) {
    throw new Error("useAutoRefresh must be used within AutoRefreshProvider");
  }
  return context;
}
