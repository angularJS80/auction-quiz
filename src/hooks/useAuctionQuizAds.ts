import { useEffect } from "react";
import type { AdModeResponse, AdTypeKey } from "../api";

export type AuctionQuizAdType = "interstitial" | "rewarded";

export type AuctionQuizAdEventDetail = {
  type: AuctionQuizAdType;
  placement: string;
  status: string;
  error: string | null;
};

export interface AuctionQuizAdsBridge {
  showInterstitial?: (placement: string) => void;
  showRewarded?: (placement: string) => void;
}

declare global {
  interface Window {
    AuctionQuizAds?: AuctionQuizAdsBridge;
  }
}

export const AUCTION_QUIZ_AD_EVENT = "auction-quiz-ad-event";

/**
 * Computes whether a specific ad type may be shown based on backend ad-mode config.
 * Global enabled=false always overrides individual ad-type flags.
 */
export function isAdTypeAllowed(
  adMode: AdModeResponse | null | undefined,
  type: AdTypeKey,
): boolean {
  if (!adMode || adMode.enabled !== true) return false;
  const effectiveFlag = adMode.effectiveAdTypes?.[type] ?? adMode.adTypes?.[type];
  return effectiveFlag === true;
}

export function isAndroidAdsAvailable(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.AuctionQuizAds &&
      (typeof window.AuctionQuizAds.showInterstitial === "function" ||
        typeof window.AuctionQuizAds.showRewarded === "function"),
  );
}

export function showInterstitialAd(
  placement: string,
  adMode?: AdModeResponse | null,
): boolean {
  if (adMode !== undefined && !isAdTypeAllowed(adMode, "interstitial")) {
    return false;
  }
  if (typeof window === "undefined") return false;
  const fn = window.AuctionQuizAds?.showInterstitial;
  if (typeof fn !== "function") return false;
  fn(placement);
  return true;
}

export function showRewardedAd(
  placement: string,
  adMode?: AdModeResponse | null,
): boolean {
  if (adMode !== undefined && !isAdTypeAllowed(adMode, "rewarded")) {
    return false;
  }
  if (typeof window === "undefined") return false;
  const fn = window.AuctionQuizAds?.showRewarded;
  if (typeof fn !== "function") return false;
  fn(placement);
  return true;
}

function normalizeAdEventDetail(raw: unknown): AuctionQuizAdEventDetail | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const type = record.type === "rewarded" ? "rewarded" : record.type === "interstitial" ? "interstitial" : null;
  if (!type) return null;
  return {
    type,
    placement: typeof record.placement === "string" ? record.placement : "",
    status: typeof record.status === "string" ? record.status : "",
    error: typeof record.error === "string" ? record.error : null,
  };
}

export function useAuctionQuizAds(
  onEvent?: (detail: AuctionQuizAdEventDetail) => void,
  adMode?: AdModeResponse | null,
) {
  useEffect(() => {
    if (!onEvent || typeof window === "undefined") return;

    const handleAdEvent = (event: Event) => {
      const detail = normalizeAdEventDetail((event as CustomEvent<unknown>).detail);
      if (detail) onEvent(detail);
    };

    window.addEventListener(AUCTION_QUIZ_AD_EVENT, handleAdEvent);
    return () => {
      window.removeEventListener(AUCTION_QUIZ_AD_EVENT, handleAdEvent);
    };
  }, [onEvent]);

  return {
    available: isAndroidAdsAvailable(),
    adminEnabled: Boolean(adMode?.enabled),
    isTypeAllowed: (type: AdTypeKey) => isAdTypeAllowed(adMode, type),
    showInterstitial: (placement: string) => showInterstitialAd(placement, adMode),
    showRewarded: (placement: string) => showRewardedAd(placement, adMode),
  };
}
