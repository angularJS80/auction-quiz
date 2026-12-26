import { useEffect, useRef } from "react";

type BackHandlerEntry = {
  id: number;
  priority: number;
  order: number;
  handler: () => boolean;
};

declare global {
  interface Window {
    onAndroidBackPressed?: () => boolean;
    onAndroidBack?: () => boolean;
    handleAndroidBack?: () => boolean;
    handleBackPressed?: () => boolean;
    AuctionQuizBackHandler?: {
      onBackPressed?: () => boolean;
    };
  }
}

const ANDROID_BACK_EVENTS = [
  "auction-quiz-back",
  "auction-quiz-back-pressed",
  "android-back",
  "androidBack",
  "androidBackPressed",
  "backbutton",
  "hardwareBackPress",
] as const;

let nextEntryId = 1;
let registrationSeq = 1;
const registry = new Map<number, BackHandlerEntry>();
let lastBackHandledMs = 0;

export function isAndroidWebViewContext(): boolean {
  if (typeof window === "undefined") return false;
  if (document.documentElement.classList.contains("android-wv")) return true;
  if (window.AuctionQuizApp || window.__AUCTION_QUIZ_DEVICE__) return true;
  const ua = navigator.userAgent || "";
  return /Android/i.test(ua) && /;\s*wv\)|\bwv\b/i.test(ua);
}

export function triggerAndroidBack(): boolean {
  const now = Date.now();
  if (now - lastBackHandledMs < 60) {
    return true;
  }

  const ordered = Array.from(registry.values()).sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.order - a.order;
  });

  for (const entry of ordered) {
    try {
      const handled = entry.handler();
      if (handled) {
        lastBackHandledMs = Date.now();
        return true;
      }
    } catch {
      // Continue trying lower-priority back handlers if one throws.
    }
  }
  return false;
}

/**
 * Registers a back-button action while `enabled` is true.
 * Higher priority runs first; within the same priority, most recently mounted/enabled runs first (LIFO).
 * Return true from `handler` if the back action was consumed.
 */
export function useBackAction(
  priority: number,
  enabled: boolean,
  handler: () => boolean | void,
) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;
    const id = nextEntryId++;
    const order = registrationSeq++;
    registry.set(id, {
      id,
      priority,
      order,
      handler: () => {
        const result = handlerRef.current();
        return result !== false;
      },
    });
    return () => {
      registry.delete(id);
    };
  }, [priority, enabled]);
}

export function useAndroidBackListener(options?: {
  historyGuardEnabled?: boolean;
}) {
  const historyGuardEnabled = Boolean(options?.historyGuardEnabled);
  const guardPushedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleCustomBackEvent = (event: Event) => {
      const handled = triggerAndroidBack();
      if (handled && event.cancelable) {
        event.preventDefault();
      }
    };

    for (const eventName of ANDROID_BACK_EVENTS) {
      window.addEventListener(eventName, handleCustomBackEvent);
      document.addEventListener(eventName, handleCustomBackEvent);
    }

    const invokeBack = () => triggerAndroidBack();
    window.onAndroidBackPressed = invokeBack;
    window.onAndroidBack = invokeBack;
    window.handleAndroidBack = invokeBack;
    window.handleBackPressed = invokeBack;
    window.AuctionQuizBackHandler = {
      onBackPressed: invokeBack,
    };

    return () => {
      for (const eventName of ANDROID_BACK_EVENTS) {
        window.removeEventListener(eventName, handleCustomBackEvent);
        document.removeEventListener(eventName, handleCustomBackEvent);
      }
      if (window.onAndroidBackPressed === invokeBack) delete window.onAndroidBackPressed;
      if (window.onAndroidBack === invokeBack) delete window.onAndroidBack;
      if (window.handleAndroidBack === invokeBack) delete window.handleAndroidBack;
      if (window.handleBackPressed === invokeBack) delete window.handleBackPressed;
      if (window.AuctionQuizBackHandler?.onBackPressed === invokeBack) {
        delete window.AuctionQuizBackHandler;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !historyGuardEnabled) return;
    if (!isAndroidWebViewContext()) return;

    const pushGuardState = () => {
      try {
        const currentState = window.history.state as { auctionQuizGuard?: boolean } | null;
        if (!currentState?.auctionQuizGuard) {
          window.history.pushState(
            { ...(currentState ?? {}), auctionQuizGuard: true },
            "",
            window.location.href,
          );
        }
        guardPushedRef.current = true;
      } catch {
        // Ignore History API restrictions in sandboxed environments.
      }
    };

    pushGuardState();

    const handlePopState = () => {
      const handled = triggerAndroidBack();
      if (handled) {
        pushGuardState();
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [historyGuardEnabled]);
}
