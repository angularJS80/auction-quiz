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
const USER_AD_ENABLED_KEY = "auction_quiz_user_ad_enabled_v1";

export function getUserAdEnabled(): boolean {
  try {
    return localStorage.getItem(USER_AD_ENABLED_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setUserAdEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(USER_AD_ENABLED_KEY, String(enabled));
  } catch {
    // Ignore storage quota errors.
  }
}

/**
 * Computes whether a specific ad type may be shown.
 * Admin global OFF always overrides user individual ON.
 */
export function isAdTypeAllowed(
  adMode: AdModeResponse | null | undefined,
  userAdEnabled: boolean,
  type: AdTypeKey,
): boolean {
  if (!adMode || adMode.enabled !== true) return false;
  if (!userAdEnabled) return false;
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
  guard?: { adMode?: AdModeResponse | null; userAdEnabled?: boolean },
): boolean {
  if (guard && !isAdTypeAllowed(guard.adMode, guard.userAdEnabled ?? getUserAdEnabled(), "interstitial")) {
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
  guard?: { adMode?: AdModeResponse | null; userAdEnabled?: boolean },
): boolean {
  if (guard && !isAdTypeAllowed(guard.adMode, guard.userAdEnabled ?? getUserAdEnabled(), "rewarded")) {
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
  options?: { adMode?: AdModeResponse | null; userAdEnabled?: boolean },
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

  const userEnabled = options?.userAdEnabled ?? getUserAdEnabled();
  const adminEnabled = options?.adMode ? options.adMode.enabled === true : false;
  const effectiveEnabled = Boolean(adminEnabled && userEnabled);

  return {
    available: isAndroidAdsAvailable(),
    adminEnabled,
    userEnabled,
    effectiveEnabled,
    isTypeAllowed: (type: AdTypeKey) => isAdTypeAllowed(options?.adMode, userEnabled, type),
    showInterstitial: (placement: string) =>
      showInterstitialAd(placement, options ? { adMode: options.adMode, userAdEnabled: userEnabled } : undefined),
    showRewarded: (placement: string) =>
      showRewardedAd(placement, options ? { adMode: options.adMode, userAdEnabled: userEnabled } : undefined),
  };
}
