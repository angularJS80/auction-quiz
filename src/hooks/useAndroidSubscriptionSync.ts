import { useEffect, useRef } from "react";
import {
  getIapSubscriptions,
  syncIapSubscriptions,
  type IapSubscriptionItem,
} from "../api";
import { fetchAndBroadcastQuota } from "./useIapQuota";
import { isSameIapKey } from "../utils/iapPurchase";

type UseAndroidSubscriptionSyncOptions = {
  accessToken?: string;
  enabled?: boolean;
};

type ParsedDeviceSub = {
  purchaseToken: string;
  sku?: string;
  orderId?: string;
  autoRenewing?: boolean;
  expiryTime?: string;
};

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === "string" && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) return n;
    }
    const ms = new Date(trimmed).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function toIsoIfValid(raw: unknown): string | undefined {
  const ms = parseTimestampMs(raw);
  if (ms === null) return undefined;
  return new Date(ms).toISOString();
}

function isSubscriptionRecord(obj: Record<string, unknown>): boolean {
  const rawType = String(obj.productType ?? obj.product_type ?? "").trim().toLowerCase();
  if (rawType === "subscription" || rawType === "subs") return true;
  if (rawType === "inapp") return false;
  if (typeof obj.autoRenewing === "boolean" || typeof obj.isAutoRenewing === "boolean") {
    return true;
  }
  const sku = String(obj.sku ?? obj.productId ?? obj.product_id ?? "").trim();
  if (isSameIapKey(sku, "quiz_item_pass")) return true;
  return false;
}

function extractDeviceSubs(rawPurchases: unknown): ParsedDeviceSub[] {
  if (!Array.isArray(rawPurchases)) return [];
  const subs: ParsedDeviceSub[] = [];
  for (const entry of rawPurchases) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    if (!isSubscriptionRecord(obj)) continue;
    const token = String(obj.purchaseToken ?? obj.purchase_token ?? obj.token ?? "").trim();
    if (!token) continue;
    const sku = String(obj.sku ?? obj.productId ?? obj.product_id ?? "").trim() || undefined;
    const orderId = String(obj.orderId ?? obj.order_id ?? "").trim() || undefined;
    const autoRenewing =
      typeof obj.autoRenewing === "boolean"
        ? obj.autoRenewing
        : typeof obj.isAutoRenewing === "boolean"
          ? obj.isAutoRenewing
          : typeof obj.autoRenewEnabled === "boolean"
            ? obj.autoRenewEnabled
            : undefined;
    const expiryTime = toIsoIfValid(obj.expiryTime ?? obj.expiry_time ?? obj.expiryTimeMillis);
    subs.push({
      purchaseToken: token,
      sku,
      orderId,
      autoRenewing,
      expiryTime,
    });
  }
  return subs;
}

function parseBillingPurchasesEventDetail(rawDetail: unknown): {
  success: boolean;
  purchases: unknown[];
  reason?: string;
} | null {
  let detail = rawDetail;
  if (typeof rawDetail === "string") {
    const trimmed = rawDetail.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
    try {
      detail = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (Array.isArray(detail)) {
    return { success: true, purchases: detail };
  }
  if (!detail || typeof detail !== "object") return null;
  const obj = detail as Record<string, unknown>;
  const purchases = Array.isArray(obj.purchases)
    ? obj.purchases
    : Array.isArray(obj.ownedPurchases)
      ? obj.ownedPurchases
      : null;
  if (!purchases) return null;
  const success =
    typeof obj.success === "boolean" ? obj.success : obj.ok !== false && !obj.error;
  const reason = typeof obj.reason === "string" ? obj.reason.trim().toLowerCase() : undefined;
  return { success, purchases, reason };
}

function hasSubscriptionDiff(
  deviceSubs: ParsedDeviceSub[],
  backend: {
    isSubscribed?: boolean;
    subscription?: IapSubscriptionItem | null;
    subscriptions?: IapSubscriptionItem[];
  },
): boolean {
  const backendList =
    Array.isArray(backend.subscriptions) && backend.subscriptions.length > 0
      ? backend.subscriptions
      : backend.subscription
        ? [backend.subscription]
        : [];
  const activeBackendSubs = backendList.filter((item) => {
    const st = String(item.subscriptionStatus ?? item.status ?? "").trim().toLowerCase();
    if (st === "expired" || st === "on_hold" || st === "paused" || st === "none") {
      return false;
    }
    return Boolean(item.purchaseToken);
  });

  if (deviceSubs.length === 0) {
    return Boolean(backend.isSubscribed) || activeBackendSubs.length > 0;
  }

  const backendByToken = new Map<string, IapSubscriptionItem>();
  for (const sub of activeBackendSubs) {
    if (sub.purchaseToken) {
      backendByToken.set(sub.purchaseToken, sub);
    }
  }

  for (const activeSub of activeBackendSubs) {
    if (
      activeSub.purchaseToken &&
      !deviceSubs.some((d) => d.purchaseToken === activeSub.purchaseToken)
    ) {
      return true;
    }
  }

  for (const dev of deviceSubs) {
    const match = backendByToken.get(dev.purchaseToken);
    if (!match) return true;
    if (dev.orderId && match.orderId && dev.orderId !== match.orderId) {
      return true;
    }
    const backendRenew =
      typeof match.autoRenewEnabled === "boolean"
        ? match.autoRenewEnabled
        : typeof match.autoRenewing === "boolean"
          ? match.autoRenewing
          : undefined;
    if (
      typeof dev.autoRenewing === "boolean" &&
      typeof backendRenew === "boolean" &&
      dev.autoRenewing !== backendRenew
    ) {
      return true;
    }
    const devExp = parseTimestampMs(dev.expiryTime);
    const backExp = parseTimestampMs(match.expiryTime ?? match.expiry_time);
    if (devExp !== null && backExp !== null && Math.abs(devExp - backExp) > 60_000) {
      return true;
    }
  }

  return false;
}

export function useAndroidSubscriptionSync({
  accessToken,
  enabled = true,
}: UseAndroidSubscriptionSyncOptions) {
  const syncingRef = useRef(false);
  const lastSyncRef = useRef<{ sig: string; at: number } | null>(null);

  useEffect(() => {
    if (!enabled || !accessToken || typeof window === "undefined") return;
    let cancelled = false;

    const reconcileDevicePurchases = async (
      rawPurchases: unknown,
      eventReason?: string,
    ) => {
      if (cancelled || syncingRef.current) return;
      const deviceSubs = extractDeviceSubs(rawPurchases);
      const sig = `${accessToken.slice(-16)}|${deviceSubs
        .map((d) => `${d.purchaseToken}:${d.orderId ?? ""}:${String(d.autoRenewing)}:${d.expiryTime ?? ""}`)
        .sort()
        .join(",")}`;
      const now = Date.now();
      if (
        lastSyncRef.current &&
        lastSyncRef.current.sig === sig &&
        now - lastSyncRef.current.at < 30_000
      ) {
        return;
      }

      syncingRef.current = true;
      try {
        const backendSubs = await getIapSubscriptions(accessToken);
        if (cancelled) return;
        const diffDetected = hasSubscriptionDiff(deviceSubs, backendSubs);
        if (!diffDetected) {
          lastSyncRef.current = { sig, at: Date.now() };
          return;
        }

        await syncIapSubscriptions(
          accessToken,
          deviceSubs.length > 0
            ? {
                purchases: deviceSubs.map((d) => ({
                  purchaseToken: d.purchaseToken,
                  ...(d.sku ? { sku: d.sku } : {}),
                  ...(d.orderId ? { orderId: d.orderId } : {}),
                  productType: "subscription",
                })),
                reconcileMissing: true,
                autoAcknowledge: true,
                source: eventReason === "resume_sync" ? "app_resume_sync" : "app_launch_sync",
                reason: "web_state_change_detected",
              }
            : {
                purchases: [],
                reconcileMissing: true,
                source: eventReason === "resume_sync" ? "app_resume_sync" : "app_launch_sync",
                reason: "no_active_subs_on_device",
              },
        );
        lastSyncRef.current = { sig, at: Date.now() };
        if (!cancelled) {
          await fetchAndBroadcastQuota(accessToken);
        }
      } catch {
        // Non-fatal: background subscription reconciliation retries on next sync event.
      } finally {
        syncingRef.current = false;
      }
    };

    const snapshot = window.__AUCTION_QUIZ_BILLING__?.lastPurchasesSync;
    if (snapshot?.success && Array.isArray(snapshot.purchases)) {
      void reconcileDevicePurchases(snapshot.purchases, snapshot.reason);
    } else if (typeof window.AuctionQuizBilling?.getCachedPurchases === "function") {
      try {
        const raw = window.AuctionQuizBilling.getCachedPurchases();
        const cached = raw ? JSON.parse(raw) : [];
        if (Array.isArray(cached) && cached.length > 0) {
          void reconcileDevicePurchases(cached, "cached_init");
        }
      } catch {
        // Ignore malformed bridge cache JSON.
      }
    }

    const handlePurchases = (event: Event) => {
      const parsed = parseBillingPurchasesEventDetail(
        (event as CustomEvent<unknown>).detail,
      );
      if (!parsed || !parsed.success) return;
      void reconcileDevicePurchases(parsed.purchases, parsed.reason);
    };

    window.addEventListener("auction-quiz-billing-purchases", handlePurchases);
    return () => {
      cancelled = true;
      window.removeEventListener("auction-quiz-billing-purchases", handlePurchases);
    };
  }, [accessToken, enabled]);
}
