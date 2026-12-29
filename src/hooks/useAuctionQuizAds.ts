import { useCallback, useEffect, useRef, useState } from "react";
import type { AdModeResponse, AdTypeKey } from "../api";

export type AuctionQuizAdType = "banner" | "interstitial" | "rewarded";
export type AuctionQuizBannerPosition = "top" | "bottom";

export type AuctionQuizAdEventDetail = {
  type: AuctionQuizAdType;
  placement: string;
  status: string;
  error: string | null;
  position?: AuctionQuizBannerPosition;
  height?: number;
  overlay?: boolean;
};

export interface AuctionQuizAdsBridge {
  showInterstitial?: (placement: string) => void;
  showRewarded?: (placement: string) => void;
  showBanner?: (placement: string, position?: AuctionQuizBannerPosition) => void;
  hideBanner?: (placement?: string) => void;
}

export type AuctionQuizBannerState = {
  placement: string;
  position: AuctionQuizBannerPosition;
  visible: boolean;
  height: number;
  overlay: boolean;
};

declare global {
  interface Window {
    AuctionQuizAds?: AuctionQuizAdsBridge;
  }
}

export const AUCTION_QUIZ_AD_EVENT = "auction-quiz-ad-event";

const TERMINAL_AD_STATUSES = new Set([
  "closed",
  "close",
  "dismissed",
  "dismiss",
  "completed",
  "complete",
  "finished",
  "finish",
  "failed",
  "fail",
  "error",
  "load_failed",
  "show_failed",
  "not_ready",
  "unavailable",
  "skipped",
  "skip",
  "disabled",
  "timeout",
  "cancelled",
  "canceled",
  "hidden",
  "hide",
  "removed",
]);

const BANNER_HIDE_STATUSES = new Set([
  "failed",
  "fail",
  "error",
  "load_failed",
  "show_failed",
  "not_ready",
  "unavailable",
  "skipped",
  "skip",
  "disabled",
  "timeout",
  "hidden",
  "hide",
  "removed",
]);

const ACTIVE_SHOWN_STATUSES = new Set([
  "shown",
  "show",
  "loaded",
  "load",
  "opened",
  "open",
  "displayed",
  "impression",
  "clicked",
  "click",
]);

const LOAD_TIMEOUT_MS = 10000;
const SHOWN_TIMEOUT_MS = 60000;

function adsDebugLog(stage: string, payload?: unknown) {
  try {
    const serialized = payload === undefined ? "" : ` ${JSON.stringify(payload)}`;
    console.info(`[AuctionQuizAds] ${stage}${serialized}`);
  } catch {
    console.info(`[AuctionQuizAds] ${stage}`);
  }
}

/**
 * Returns true only when both the admin global switch and the individual user switch are ON.
 */
export function isUserAdEnabled(adMode: AdModeResponse | null | undefined): boolean {
  if (!adMode) return false;
  const globalOn = typeof adMode.globalEnabled === "boolean" ? adMode.globalEnabled : adMode.enabled;
  if (globalOn !== true) return false;
  if (typeof adMode.effectiveEnabled === "boolean" && !adMode.effectiveEnabled) return false;
  if (typeof adMode.userAdModeEnabled === "boolean" && !adMode.userAdModeEnabled) return false;
  return true;
}

/**
 * Computes whether a specific ad type may be shown based on backend ad-mode config.
 * Both global enabled and individual user ad mode must be ON.
 */
export function isAdTypeAllowed(
  adMode: AdModeResponse | null | undefined,
  type: AdTypeKey,
): boolean {
  if (!isUserAdEnabled(adMode) || !adMode) return false;
  const effectiveFlag = adMode.effectiveAdTypes?.[type] ?? adMode.adTypes?.[type];
  return effectiveFlag === true;
}

export function isAndroidAdsAvailable(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    window.AuctionQuizAds &&
      (typeof window.AuctionQuizAds.showInterstitial === "function" ||
        typeof window.AuctionQuizAds.showRewarded === "function" ||
        typeof window.AuctionQuizAds.showBanner === "function"),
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
  const bridge = window.AuctionQuizAds;
  if (!bridge || typeof bridge.showInterstitial !== "function") {
    return false;
  }
  try {
    adsDebugLog("bridge.showInterstitial", { placement });
    bridge.showInterstitial(placement);
    return true;
  } catch (error) {
    console.warn("[AuctionQuizAds] showInterstitial failed:", error);
    return false;
  }
}

export function showRewardedAd(
  placement: string,
  adMode?: AdModeResponse | null,
): boolean {
  if (adMode !== undefined && !isAdTypeAllowed(adMode, "rewarded")) {
    return false;
  }
  if (typeof window === "undefined") return false;
  const bridge = window.AuctionQuizAds;
  if (!bridge || typeof bridge.showRewarded !== "function") {
    return false;
  }
  try {
    adsDebugLog("bridge.showRewarded", { placement });
    bridge.showRewarded(placement);
    return true;
  } catch (error) {
    console.warn("[AuctionQuizAds] showRewarded failed:", error);
    return false;
  }
}

export function showBannerAd(
  placement: string,
  position: AuctionQuizBannerPosition = "top",
  adMode?: AdModeResponse | null,
): boolean {
  if (adMode !== undefined && !isAdTypeAllowed(adMode, "banner")) {
    return false;
  }
  if (typeof window === "undefined") return false;
  const bridge = window.AuctionQuizAds;
  if (!bridge || typeof bridge.showBanner !== "function") {
    return false;
  }
  try {
    adsDebugLog("bridge.showBanner", { placement, position });
    bridge.showBanner(placement, position);
    return true;
  } catch (error) {
    console.warn("[AuctionQuizAds] showBanner failed:", error);
    return false;
  }
}

export function hideBannerAd(placement?: string): boolean {
  if (typeof window === "undefined") return false;
  const bridge = window.AuctionQuizAds;
  if (!bridge || typeof bridge.hideBanner !== "function") {
    return false;
  }
  try {
    adsDebugLog("bridge.hideBanner", { placement: placement ?? null });
    bridge.hideBanner(placement);
    return true;
  } catch (error) {
    console.warn("[AuctionQuizAds] hideBanner failed:", error);
    return false;
  }
}

function normalizeAdEventDetail(raw: unknown): AuctionQuizAdEventDetail | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const type: AuctionQuizAdType | null =
    record.type === "rewarded"
      ? "rewarded"
      : record.type === "interstitial"
        ? "interstitial"
        : record.type === "banner"
          ? "banner"
          : null;
  if (!type) return null;
  return {
    type,
    placement: typeof record.placement === "string" ? record.placement : "",
    status: typeof record.status === "string" ? record.status : "",
    error: typeof record.error === "string" ? record.error : null,
    position: record.position === "bottom" ? "bottom" : record.position === "top" ? "top" : undefined,
    height: typeof record.height === "number" && Number.isFinite(record.height) ? record.height : undefined,
    overlay: typeof record.overlay === "boolean" ? record.overlay : undefined,
  };
}

type PendingAdCallback = {
  type: AuctionQuizAdType;
  placement: string;
  onComplete: () => void;
  timerId: number;
};

export function useAuctionQuizAds(
  onEvent?: (detail: AuctionQuizAdEventDetail) => void,
  adMode?: AdModeResponse | null,
) {
  const [adPending, setAdPending] = useState(false);
  const [bannerState, setBannerState] = useState<AuctionQuizBannerState | null>(null);
  const pendingRef = useRef<PendingAdCallback | null>(null);
  const activeBannerPlacementRef = useRef<string | null>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const adModeRef = useRef(adMode);
  adModeRef.current = adMode;

  const completePendingAd = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timerId);
    pendingRef.current = null;
    setAdPending(false);
    pending.onComplete();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleAdEvent = (event: Event) => {
      const detail = normalizeAdEventDetail((event as CustomEvent<unknown>).detail);
      if (!detail) return;
      adsDebugLog("event:auction-quiz-ad-event", detail);
      onEventRef.current?.(detail);

      const normalizedStatus = detail.status.trim().toLowerCase();

      if (detail.type === "banner") {
        if (BANNER_HIDE_STATUSES.has(normalizedStatus) || Boolean(detail.error)) {
          setBannerState(null);
          return;
        }
        if (ACTIVE_SHOWN_STATUSES.has(normalizedStatus)) {
          setBannerState({
            placement: detail.placement || activeBannerPlacementRef.current || "",
            position: detail.position ?? "top",
            visible: true,
            height: detail.height ?? 0,
            overlay: Boolean(detail.overlay),
          });
          return;
        }
        return;
      }

      const pending = pendingRef.current;
      if (!pending) return;
      if (detail.type !== pending.type) return;
      if (detail.placement && pending.placement && detail.placement !== pending.placement) {
        return;
      }

      if (TERMINAL_AD_STATUSES.has(normalizedStatus) || Boolean(detail.error)) {
        completePendingAd();
        return;
      }

      if (ACTIVE_SHOWN_STATUSES.has(normalizedStatus)) {
        window.clearTimeout(pending.timerId);
        pending.timerId = window.setTimeout(() => {
          completePendingAd();
        }, SHOWN_TIMEOUT_MS);
      }
    };

    window.addEventListener(AUCTION_QUIZ_AD_EVENT, handleAdEvent);
    return () => {
      window.removeEventListener(AUCTION_QUIZ_AD_EVENT, handleAdEvent);
      if (pendingRef.current) {
        window.clearTimeout(pendingRef.current.timerId);
        pendingRef.current = null;
      }
    };
  }, [completePendingAd]);

  const showBanner = useCallback(
    (placement: string, position: AuctionQuizBannerPosition = "top"): boolean => {
      const shown = showBannerAd(placement, position, adModeRef.current);
      if (shown) {
        activeBannerPlacementRef.current = placement;
      }
      return shown;
    },
    [],
  );

  const hideBanner = useCallback((placement?: string): boolean => {
    const target = placement ?? activeBannerPlacementRef.current ?? undefined;
    if (!activeBannerPlacementRef.current) {
      return false;
    }
    if (placement && activeBannerPlacementRef.current !== placement) {
      return false;
    }
    activeBannerPlacementRef.current = null;
    setBannerState(null);
    return hideBannerAd(target);
  }, []);

  const runAdThen = useCallback(
    (type: AuctionQuizAdType, placement: string, onAfterAd: () => void): boolean => {
      if (pendingRef.current) {
        return true;
      }

      const timerId = window.setTimeout(() => {
        completePendingAd();
      }, LOAD_TIMEOUT_MS);

      pendingRef.current = {
        type,
        placement,
        onComplete: onAfterAd,
        timerId,
      };
      setAdPending(true);

      const triggered = type === "interstitial"
        ? showInterstitialAd(placement, adModeRef.current)
        : showRewardedAd(placement, adModeRef.current);

      if (!triggered) {
        window.clearTimeout(timerId);
        pendingRef.current = null;
        setAdPending(false);
        onAfterAd();
        return false;
      }

      return true;
    },
    [completePendingAd],
  );

  return {
    available: isAndroidAdsAvailable(),
    bannerAvailable:
      typeof window !== "undefined" && typeof window.AuctionQuizAds?.showBanner === "function",
    adPending,
    bannerState,
    adminEnabled: Boolean(adMode?.globalEnabled ?? adMode?.enabled),
    userEnabled: Boolean(adMode?.userAdModeEnabled),
    effectiveEnabled: isUserAdEnabled(adMode),
    isTypeAllowed: (type: AdTypeKey) => isAdTypeAllowed(adMode, type),
    showInterstitial: (placement: string) => showInterstitialAd(placement, adMode),
    showRewarded: (placement: string) => showRewardedAd(placement, adMode),
    showBanner,
    hideBanner,
    showInterstitialThen: (placement: string, onAfterAd: () => void) =>
      runAdThen("interstitial", placement, onAfterAd),
    showRewardedThen: (placement: string, onAfterAd: () => void) =>
      runAdThen("rewarded", placement, onAfterAd),
  };
}
