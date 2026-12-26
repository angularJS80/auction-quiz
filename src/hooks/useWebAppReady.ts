import { useEffect, useRef } from "react";

export type WebAppReadyStage = "quiz_ready" | "auth_required" | "timeout";

export type WebAppReadyPayload = {
  ready: true;
  stage: WebAppReadyStage;
  view: string;
  authenticated: boolean;
  questionCount: number;
  forced: boolean;
  timestamp: string;
};

type WebReadyBridge = {
  onWebAppReady?: (payloadJson: string) => void;
  onAppReady?: (payloadJson: string) => void;
  hideLoading?: () => void;
};

declare global {
  interface Window {
    __AUCTION_QUIZ_WEB_READY__?: WebAppReadyPayload;
    isAuctionQuizWebReady?: () => boolean;
  }
}

export const AUCTION_QUIZ_WEB_READY_EVENT = "auction-quiz-web-ready";
const SAFETY_READY_TIMEOUT_MS = 6000;

type UseWebAppReadyOptions = {
  authReady: boolean;
  anonIssuing: boolean;
  canAccessQuiz: boolean;
  quizLoading: boolean;
  view: string;
  questionCount: number;
};

function notifyNativeWebAppReady(payload: WebAppReadyPayload): void {
  if (typeof window === "undefined") return;
  window.__AUCTION_QUIZ_WEB_READY__ = payload;
  window.isAuctionQuizWebReady = () => Boolean(window.__AUCTION_QUIZ_WEB_READY__?.ready);

  window.dispatchEvent(
    new CustomEvent<WebAppReadyPayload>(AUCTION_QUIZ_WEB_READY_EVENT, {
      detail: payload,
    }),
  );

  const bridge = (window as Window & { AuctionQuizApp?: WebReadyBridge }).AuctionQuizApp;
  if (!bridge) return;

  const payloadJson = JSON.stringify(payload);
  try {
    if (typeof bridge.onWebAppReady === "function") {
      bridge.onWebAppReady(payloadJson);
    } else if (typeof bridge.onAppReady === "function") {
      bridge.onAppReady(payloadJson);
    } else if (typeof bridge.hideLoading === "function") {
      bridge.hideLoading();
    }
  } catch (error) {
    console.warn("[AuctionQuizApp] onWebAppReady failed:", error);
  }
}

/**
 * Fires a one-shot readiness signal after auth initialization and the initial screen
 * (either the login/onboarding UI or the initial quiz questions) have painted,
 * allowing an Android WebView wrapper to keep its native splash/loading overlay visible
 * until the web UI is ready for interaction.
 */
export function useWebAppReady({
  authReady,
  anonIssuing,
  canAccessQuiz,
  quizLoading,
  view,
  questionCount,
}: UseWebAppReadyOptions) {
  const emittedRef = useRef(false);
  const latestRef = useRef({ canAccessQuiz, view, questionCount });
  latestRef.current = { canAccessQuiz, view, questionCount };

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.isAuctionQuizWebReady = () => Boolean(window.__AUCTION_QUIZ_WEB_READY__?.ready);

    const fallbackTimer = window.setTimeout(() => {
      if (emittedRef.current) return;
      emittedRef.current = true;
      const latest = latestRef.current;
      notifyNativeWebAppReady({
        ready: true,
        stage: "timeout",
        view: latest.canAccessQuiz ? latest.view : "login",
        authenticated: latest.canAccessQuiz,
        questionCount: latest.questionCount,
        forced: true,
        timestamp: new Date().toISOString(),
      });
    }, SAFETY_READY_TIMEOUT_MS);

    return () => {
      window.clearTimeout(fallbackTimer);
    };
  }, []);

  const isUiSettled = authReady && !anonIssuing && (!canAccessQuiz || !quizLoading);

  useEffect(() => {
    if (emittedRef.current || !isUiSettled || typeof window === "undefined") return;

    let cancelled = false;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled || emittedRef.current) return;
        emittedRef.current = true;
        const latest = latestRef.current;
        notifyNativeWebAppReady({
          ready: true,
          stage: latest.canAccessQuiz ? "quiz_ready" : "auth_required",
          view: latest.canAccessQuiz ? latest.view : "login",
          authenticated: latest.canAccessQuiz,
          questionCount: latest.questionCount,
          forced: false,
          timestamp: new Date().toISOString(),
        });
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [isUiSettled]);
}
