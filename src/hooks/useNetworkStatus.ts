import { useEffect, useState, useCallback, useRef } from "react";
import type { AuctionQuizNetworkStatus } from "./useAndroidFcm";

export const NETWORK_CHANGED_EVENT = "auction-quiz-network-changed";
export const NETWORK_UNAVAILABLE_EVENT = "auction-quiz-network-unavailable";

function readInitialNetworkStatus(): AuctionQuizNetworkStatus {
  if (typeof window === "undefined") return { online: true };
  const globalSnap = window.__AUCTION_QUIZ_NETWORK__;
  if (globalSnap && typeof globalSnap.online === "boolean") {
    return globalSnap;
  }
  const bridge = window.AuctionQuizApp;
  if (bridge?.getNetworkStatus) {
    try {
      const raw = bridge.getNetworkStatus();
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (parsed && typeof parsed === "object" && typeof parsed.online === "boolean") {
        return parsed as AuctionQuizNetworkStatus;
      }
    } catch {}
  }
  if (bridge?.isNetworkAvailable) {
    try {
      const available = bridge.isNetworkAvailable();
      return { online: Boolean(available) };
    } catch {}
  }
  if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
    return { online: navigator.onLine };
  }
  return { online: true };
}

export function useNetworkStatus() {
  const [status, setStatus] = useState<AuctionQuizNetworkStatus>(() => readInitialNetworkStatus());
  const statusRef = useRef(status);
  statusRef.current = status;

  const updateStatus = useCallback((next: AuctionQuizNetworkStatus) => {
    const online = Boolean(next.online);
    const resolved: AuctionQuizNetworkStatus = {
      ...next,
      online,
      timestamp: next.timestamp || new Date().toISOString(),
    };
    window.__AUCTION_QUIZ_NETWORK__ = resolved;
    setStatus(resolved);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleBrowserOnline = () => {
      updateStatus({ online: true, source: "navigator_online" });
    };

    const handleBrowserOffline = () => {
      updateStatus({ online: false, source: "navigator_offline" });
    };

    const handleNetworkChanged = (event: Event) => {
      const detail = (event as CustomEvent<AuctionQuizNetworkStatus | undefined>).detail;
      if (detail && typeof detail.online === "boolean") {
        updateStatus(detail);
      } else {
        const current = readInitialNetworkStatus();
        updateStatus(current);
      }
    };

    const handleNetworkUnavailable = (event: Event) => {
      const detail = (event as CustomEvent<AuctionQuizNetworkStatus | undefined>).detail;
      updateStatus({
        online: false,
        source: typeof detail?.source === "string" ? detail.source : "unavailable_event",
        error: typeof detail?.error === "string" ? detail.error : "네트워크 연결 오류",
        ...(detail && typeof detail === "object" ? detail : {}),
      });
    };

    window.addEventListener("online", handleBrowserOnline);
    window.addEventListener("offline", handleBrowserOffline);
    window.addEventListener(NETWORK_CHANGED_EVENT, handleNetworkChanged);
    window.addEventListener(NETWORK_UNAVAILABLE_EVENT, handleNetworkUnavailable);

    const initial = readInitialNetworkStatus();
    updateStatus(initial);

    return () => {
      window.removeEventListener("online", handleBrowserOnline);
      window.removeEventListener("offline", handleBrowserOffline);
      window.removeEventListener(NETWORK_CHANGED_EVENT, handleNetworkChanged);
      window.removeEventListener(NETWORK_UNAVAILABLE_EVENT, handleNetworkUnavailable);
    };
  }, [updateStatus]);

  return status;
}
