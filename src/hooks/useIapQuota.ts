import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  consumeIapQuota,
  getIapPurchases,
  getIapQuota,
  getPublicIapProducts,
  getPublicIapRules,
  grantIapQuota,
  type IapQuotaGrantRequest,
  type IapQuotaGrantResponse,
  type IapQuotaResponse,
  type IapSubscriptionItem,
  type IapUnconsumedPurchaseItem,
  type PublicIapProduct,
  type PublicIapRuleItem,
} from "../api";
import type { BillingProductDetail } from "../hooks/useAndroidBilling";
import {
  extractBasePlanOptions,
  extractUnconsumedItems,
  isSameIapKey,
  mergeCatalogWithNativeProducts,
  resolveOptionDisplayName,
} from "../utils/iapPurchase";

export type ParsedIapQuota = {
  quotaKey: string;
  remaining: number | null;
  unlimited: boolean;
  unlimitedUntil: string | null;
  isSubscribed: boolean;
  subscriptionStatus: string;
  willCancelAtExpiry: boolean;
  autoRenewEnabled: boolean | null;
  subscription: IapSubscriptionItem | null;
  subscriptions: IapSubscriptionItem[];
  subscriptionLastSyncedAt: string | null;
  initialLimitCount?: number | null;
  usedCount?: number | null;
  totalGranted?: number | null;
  updatedAt?: string | null;
};

export type ParsedIapQuotaLog = {
  id: string;
  action: "consume" | "grant" | "initial" | "other";
  actionLabel: string;
  delta: number | null;
  sku: string | null;
  optionId?: string | null;
  orderId?: string | null;
  purchaseToken?: string | null;
  explicitOptionTitle?: string | null;
  explicitProductTitle?: string | null;
  rawReason?: string | null;
  reason: string | null;
  balanceAfter: number | null;
  createdAt: string | null;
};

export type ParsedIapQuotaDetail = {
  quotas: ParsedIapQuota[];
  initialLimitCount: number | null;
  products: PublicIapProduct[];
  rules: PublicIapRuleItem[];
  purchases: IapUnconsumedPurchaseItem[];
  logs: ParsedIapQuotaLog[];
  syncedAt: string | null;
};

export type ConsumeQuotaResult =
  | { ok: true; unlimited: boolean; remaining: number | null }
  | { ok: false; insufficient: boolean; error: string };

export const DEFAULT_QUOTA_KEY = "default";

const quotaSnapshotListeners = new Map<string, Set<(next: ParsedIapQuota | null) => void>>();

function getSyncChannelKey(accessToken: string | undefined, quotaKey: string): string {
  return `${accessToken ? accessToken.slice(-24) : "anon"}:${quotaKey}`;
}

function broadcastQuotaSnapshot(
  accessToken: string | undefined,
  quotaKey: string,
  next: ParsedIapQuota | null,
) {
  const key = getSyncChannelKey(accessToken, quotaKey);
  const listeners = quotaSnapshotListeners.get(key);
  if (!listeners) return;
  for (const listener of listeners) {
    listener(next);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readNumberFromSources(
  sources: Array<Record<string, unknown> | null>,
  keys: string[],
  floorNonNeg = true,
): number | null {
  for (const src of sources) {
    if (!src) continue;
    for (const key of keys) {
      const value = src[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        return floorNonNeg ? Math.max(0, Math.floor(value)) : Math.trunc(value);
      }
      if (typeof value === "string" && value.trim() && /^-?\d+(\.\d+)?$/.test(value.trim())) {
        const parsed = Number(value.trim());
        if (Number.isFinite(parsed)) {
          return floorNonNeg ? Math.max(0, Math.floor(parsed)) : Math.trunc(parsed);
        }
      }
    }
  }
  return null;
}

function readStringFromSources(
  sources: Array<Record<string, unknown> | null>,
  keys: string[],
): string | null {
  for (const src of sources) {
    if (!src) continue;
    for (const key of keys) {
      const value = src[key];
      if (typeof value === "string" && value.trim()) {
        return value.trim();
      }
    }
  }
  return null;
}

function readBooleanFromSources(
  sources: Array<Record<string, unknown> | null>,
  keys: string[],
): boolean | undefined {
  for (const src of sources) {
    if (!src) continue;
    for (const key of keys) {
      if (typeof src[key] === "boolean") return src[key] as boolean;
    }
  }
  return undefined;
}

function parseSingleQuotaRecord(
  sources: Array<Record<string, unknown> | null>,
  fallbackKey = DEFAULT_QUOTA_KEY,
): ParsedIapQuota {
  const remaining = readNumberFromSources(sources, [
    "remaining",
    "balance",
    "remainingCount",
    "remaining_count",
    "count",
    "credits",
  ]);
  const initialLimitCount = readNumberFromSources(sources, [
    "initialLimitCount",
    "initial_limit_count",
    "freeLimitCount",
    "free_limit_count",
    "defaultLimitCount",
  ]);
  const usedCount = readNumberFromSources(sources, [
    "usedCount",
    "used_count",
    "consumedCount",
    "consumed_count",
    "totalUsed",
    "total_used",
    "totalConsumed",
    "total_consumed",
  ]);
  const totalGranted = readNumberFromSources(sources, [
    "totalGranted",
    "total_granted",
    "grantedCount",
    "granted_count",
    "grantedTotal",
    "cumulativeGranted",
  ]);
  const updatedAt = readStringFromSources(sources, ["updatedAt", "updated_at", "lastUsedAt"]);

  let subscription: IapSubscriptionItem | null = null;
  for (const src of sources) {
    if (!src) continue;
    const subObj = asRecord(src.subscription);
    if (subObj) {
      subscription = subObj as IapSubscriptionItem;
      break;
    }
  }

  let subscriptions: IapSubscriptionItem[] = [];
  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src.subscriptions)) {
      subscriptions = src.subscriptions.filter(
        (item): item is IapSubscriptionItem => Boolean(item && typeof item === "object"),
      );
      break;
    }
  }
  if (!subscription && subscriptions.length > 0) {
    subscription = subscriptions[0];
  } else if (subscription && subscriptions.length === 0) {
    subscriptions = [subscription];
  }

  const subscriptionStatus =
    readStringFromSources(sources, ["subscriptionStatus", "subscription_status"]) ??
    readStringFromSources([asRecord(subscription)], ["subscriptionStatus", "status"]) ??
    "none";

  const normalizedSubStatus = subscriptionStatus.trim().toLowerCase();
  const explicitSubscribed = readBooleanFromSources(sources, ["isSubscribed", "is_subscribed"]);
  const isSubscribed =
    explicitSubscribed ??
    (normalizedSubStatus === "active" ||
      normalizedSubStatus === "canceled_active" ||
      normalizedSubStatus === "in_grace_period");

  const willCancelAtExpiry =
    readBooleanFromSources([...sources, asRecord(subscription)], [
      "willCancelAtExpiry",
      "will_cancel_at_expiry",
    ]) ?? normalizedSubStatus === "canceled_active";

  const explicitAutoRenew = readBooleanFromSources([...sources, asRecord(subscription)], [
    "autoRenewEnabled",
    "auto_renew_enabled",
    "autoRenewing",
  ]);
  const autoRenewEnabled =
    typeof explicitAutoRenew === "boolean" ? explicitAutoRenew : null;

  const subscriptionLastSyncedAt = readStringFromSources(
    [...sources, asRecord(subscription)],
    ["subscriptionLastSyncedAt", "subscription_last_synced_at", "lastSyncedAt"],
  );

  const unlimitedUntil =
    readStringFromSources(sources, [
      "unlimitedUntil",
      "unlimited_until",
      "expiresAt",
      "expires_at",
    ]) ??
    (isSubscribed
      ? readStringFromSources([asRecord(subscription)], ["expiryTime", "expiry_time"])
      : null);

  let unlimited = false;
  for (const src of sources) {
    if (!src) continue;
    const u = src.unlimited ?? src.isUnlimited ?? src.is_unlimited;
    if (typeof u === "boolean") {
      unlimited = u;
      break;
    }
  }
  if (!unlimited && isSubscribed) {
    unlimited = true;
  }
  if (!unlimited && unlimitedUntil) {
    const exp = new Date(unlimitedUntil).getTime();
    if (!Number.isNaN(exp) && exp > Date.now()) {
      unlimited = true;
    }
  }

  const quotaKey =
    readStringFromSources(sources, ["quotaKey", "quota_key", "key"]) ?? fallbackKey;

  return {
    quotaKey,
    remaining,
    unlimited,
    unlimitedUntil,
    isSubscribed,
    subscriptionStatus,
    willCancelAtExpiry,
    autoRenewEnabled,
    subscription,
    subscriptions,
    subscriptionLastSyncedAt,
    initialLimitCount,
    usedCount,
    totalGranted,
    updatedAt,
  };
}

function parseQuotaSnapshot(raw: unknown, fallbackKey = DEFAULT_QUOTA_KEY): ParsedIapQuota {
  const root = asRecord(raw);
  const quotasArr = Array.isArray(root?.quotas)
    ? root.quotas.map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => item !== null)
    : [];
  const matchedArea =
    quotasArr.find((q) => (q.quotaKey ?? q.quota_key) === fallbackKey) ?? quotasArr[0] ?? null;
  const nested = asRecord(root?.quota) ?? asRecord(root?.data);
  const sources = [matchedArea, nested, root].filter(
    (s): s is Record<string, unknown> => s !== null,
  );
  const base = parseSingleQuotaRecord(sources, fallbackKey);
  if (base.initialLimitCount === null) {
    const defaultInit = asRecord(root?.defaultInitialQuota);
    base.initialLimitCount = readNumberFromSources([root, defaultInit], [
      "initialLimitCount",
      "limitCount",
      "count",
    ]);
  }
  return base;
}

function parseJsonRecord(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed);
        return asRecord(parsed);
      } catch {
        return null;
      }
    }
  }
  return null;
}

const TECHNICAL_REASON_CODES = new Set([
  "iap",
  "iap_grant",
  "iap_purchase",
  "iap_consume",
  "play_billing",
  "google_play",
  "grant",
  "purchase",
  "purchase_grant",
  "quota_grant",
  "auto",
  "manual",
  "admin_grant",
  "consume",
  "deduct",
  "initial",
  "initial_quota",
  "free_init",
  "default",
  "default_quota",
  "signup",
]);

function isMeaningfulTitle(
  value: string | null | undefined,
  idsToIgnore: Array<string | null | undefined>,
): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (TECHNICAL_REASON_CODES.has(lower)) return false;
  if (/^옵션\s*\d+$/.test(trimmed)) return false;
  for (const rawId of idsToIgnore) {
    if (typeof rawId === "string" && rawId.trim() && rawId.trim().toLowerCase() === lower) {
      return false;
    }
  }
  return true;
}

function findMatchingPurchaseForLog(
  purchases: IapUnconsumedPurchaseItem[],
  criteria: {
    orderId: string | null;
    purchaseToken: string | null;
    sku: string | null;
    delta: number | null;
    createdAt: string | null;
  },
): IapUnconsumedPurchaseItem | null {
  if (!purchases || purchases.length === 0) return null;
  if (criteria.orderId) {
    const byOrder = purchases.find(
      (p) =>
        p.orderId === criteria.orderId ||
        p.purchaseDetails?.orderId === criteria.orderId,
    );
    if (byOrder) return byOrder;
  }
  if (criteria.purchaseToken) {
    const byToken = purchases.find(
      (p) =>
        p.purchaseToken === criteria.purchaseToken ||
        p.purchaseDetails?.purchaseToken === criteria.purchaseToken,
    );
    if (byToken) return byToken;
  }
  if (criteria.delta !== null && criteria.delta > 0) {
    const logTime = criteria.createdAt ? new Date(criteria.createdAt).getTime() : NaN;
    const candidates = purchases.filter((p) => {
      const pRec = asRecord(p);
      const pSku = p.sku ?? p.productId ?? p.purchaseDetails?.sku ?? p.purchaseDetails?.productId ?? null;
      if (criteria.sku && pSku && pSku !== criteria.sku) return false;
      const pCount = readNumberFromSources([pRec, asRecord(p.purchaseDetails)], [
        "grantedCount",
        "granted",
        "grantCount",
      ]);
      return pCount === criteria.delta;
    });
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1 && Number.isFinite(logTime)) {
      let best: IapUnconsumedPurchaseItem | null = null;
      let bestDiff = 10 * 60 * 1000;
      for (const candidate of candidates) {
        const tsRaw = candidate.grantedAt ?? candidate.createdAt ?? candidate.updatedAt;
        const ts = typeof tsRaw === "string" ? new Date(tsRaw).getTime() : NaN;
        if (!Number.isFinite(ts)) continue;
        const diff = Math.abs(logTime - ts);
        if (diff <= bestDiff) {
          bestDiff = diff;
          best = candidate;
        }
      }
      if (best) return best;
    }
  }
  return null;
}

function resolveGrantOptionAndProductTitle(
  log: Pick<
    ParsedIapQuotaLog,
    | "action"
    | "delta"
    | "sku"
    | "optionId"
    | "orderId"
    | "purchaseToken"
    | "explicitOptionTitle"
    | "explicitProductTitle"
    | "rawReason"
    | "createdAt"
  >,
  catalogProducts: PublicIapProduct[],
  rules: PublicIapRuleItem[],
  purchases: IapUnconsumedPurchaseItem[],
): string | null {
  const matchedPurchase =
    log.action === "grant" && (!log.optionId || !log.explicitOptionTitle)
      ? findMatchingPurchaseForLog(purchases, {
          orderId: log.orderId ?? null,
          purchaseToken: log.purchaseToken ?? null,
          sku: log.sku,
          delta: log.delta,
          createdAt: log.createdAt,
        })
      : null;

  const mpRec = asRecord(matchedPurchase);
  const mpPd = asRecord(matchedPurchase?.purchaseDetails);
  const mpSelOpt = asRecord(matchedPurchase?.selectedOption) ?? asRecord(mpPd?.selectedOption);
  const mpProd = asRecord(matchedPurchase?.product);

  const sku =
    log.sku ??
    readStringFromSources([mpRec, mpPd], ["sku", "productId", "product_id"]) ??
    null;

  let optionId =
    log.optionId ??
    readStringFromSources([mpRec, mpPd, mpSelOpt], [
      "purchaseOptionId",
      "purchase_option_id",
      "optionId",
      "option_id",
      "basePlanId",
      "offerId",
    ]) ??
    null;

  if (!optionId && log.rawReason) {
    const trimmedReason = log.rawReason.trim();
    const matchedRule = rules.find(
      (r) =>
        isSameIapKey(typeof r.optionId === "string" ? r.optionId : undefined, trimmedReason) ||
        isSameIapKey(r.sku, trimmedReason) ||
        isSameIapKey(typeof r.matchedKey === "string" ? r.matchedKey : undefined, trimmedReason),
    );
    if (matchedRule) {
      optionId =
        (typeof matchedRule.optionId === "string" && matchedRule.optionId.trim()) ||
        matchedRule.sku ||
        trimmedReason;
    }
  }

  const idsToIgnore = [sku, optionId, log.orderId];

  const purchaseOptionTitle = readStringFromSources([mpSelOpt, mpPd], [
    "title",
    "name",
    "label",
    "optionTitle",
    "optionName",
    "displayName",
  ]);
  if (isMeaningfulTitle(log.explicitOptionTitle, idsToIgnore)) {
    return log.explicitOptionTitle.trim();
  }
  if (isMeaningfulTitle(purchaseOptionTitle, idsToIgnore)) {
    return purchaseOptionTitle.trim();
  }

  const catalogBySku = sku
    ? catalogProducts.find((p) => isSameIapKey(p.sku, sku))
    : undefined;
  if (optionId) {
    if (catalogBySku) {
      const resolved = resolveOptionDisplayName(catalogBySku, optionId);
      if (isMeaningfulTitle(resolved, idsToIgnore)) return resolved.trim();
    }
    for (const product of catalogProducts) {
      const resolved = resolveOptionDisplayName(product, optionId);
      if (isMeaningfulTitle(resolved, idsToIgnore)) return resolved.trim();
    }
    const ruleMatch = rules.find(
      (r) =>
        isSameIapKey(typeof r.optionId === "string" ? r.optionId : undefined, optionId) ||
        isSameIapKey(r.sku, optionId) ||
        isSameIapKey(typeof r.matchedKey === "string" ? r.matchedKey : undefined, optionId),
    );
    if (ruleMatch && isMeaningfulTitle(ruleMatch.label, idsToIgnore)) {
      return ruleMatch.label!.trim();
    }
  }

  // Fallback for grant logs without optionId: match unique option/rule by sku + delta count.
  if (log.action === "grant" && log.delta !== null && log.delta > 0) {
    const productsToScan = catalogBySku ? [catalogBySku] : catalogProducts;
    for (const product of productsToScan) {
      const opts = [
        ...(Array.isArray(product.purchaseOptions) ? product.purchaseOptions : []),
        ...(Array.isArray(product.offers) ? product.offers : []),
        ...extractBasePlanOptions(product.basePlans),
      ];
      for (const opt of opts) {
        const optRec = asRecord(opt);
        if (!optRec) continue;
        const optRule = asRecord(optRec.grantRule) ?? asRecord(optRec.usageLimit);
        const optCount = readNumberFromSources([optRule, optRec], ["grantCount", "limitCount"]);
        if (optCount !== log.delta) continue;
        const optKey = readStringFromSources([optRec], [
          "purchaseOptionId",
          "purchase_option_id",
          "offerId",
          "basePlanId",
        ]);
        const optName =
          (optKey ? resolveOptionDisplayName(product, optKey) : undefined) ??
          readStringFromSources([optRec, optRule], ["title", "name", "label"]);
        if (isMeaningfulTitle(optName, [...idsToIgnore, optKey])) {
          return optName.trim();
        }
      }
    }

    const matchingRule = rules.find((r) => {
      const parentSku = typeof r.parentSku === "string" ? r.parentSku : undefined;
      if (sku && !isSameIapKey(r.sku, sku) && !isSameIapKey(parentSku, sku)) return false;
      const gCount = typeof r.grantCount === "number" ? r.grantCount : r.limitCount;
      return gCount === log.delta;
    });
    if (matchingRule) {
      const ruleOptId =
        (typeof matchingRule.optionId === "string" && matchingRule.optionId.trim()) ||
        matchingRule.sku;
      const parentProd =
        catalogBySku ??
        (typeof matchingRule.parentSku === "string"
          ? catalogProducts.find((p) => isSameIapKey(p.sku, matchingRule.parentSku as string))
          : undefined);
      const fromParent = ruleOptId ? resolveOptionDisplayName(parentProd, ruleOptId) : undefined;
      if (isMeaningfulTitle(fromParent, [...idsToIgnore, ruleOptId])) {
        return fromParent.trim();
      }
      if (isMeaningfulTitle(matchingRule.label, [...idsToIgnore, ruleOptId])) {
        return matchingRule.label!.trim();
      }
    }
  }

  const resolvedProductTitle = [
    log.explicitProductTitle,
    readStringFromSources([mpPd, mpProd, mpRec], ["productTitle", "title"]),
    catalogBySku?.title,
  ].find((v) => isMeaningfulTitle(v, idsToIgnore));

  if (log.action === "grant") {
    if (resolvedProductTitle) {
      if (catalogBySku?.productType !== "subscription" && log.delta !== null && log.delta > 0) {
        return `${resolvedProductTitle.trim()} ${log.delta}회`;
      }
      return resolvedProductTitle.trim();
    }
    if (log.rawReason && isMeaningfulTitle(log.rawReason, idsToIgnore)) {
      return log.rawReason.trim();
    }
    return log.delta !== null && log.delta > 0 ? `상품 ${log.delta}회 충전` : "상품 충전";
  }

  if (log.action === "initial") {
    if (log.rawReason && isMeaningfulTitle(log.rawReason, idsToIgnore)) {
      return log.rawReason.trim();
    }
    return "신규 가입 기본 지급";
  }

  if (log.action === "consume") {
    if (log.rawReason === "glossary_lookup") return "용어 돋보기 사용";
    if (log.rawReason && isMeaningfulTitle(log.rawReason, idsToIgnore)) {
      return log.rawReason.trim();
    }
    return "용어 돋보기 사용";
  }

  if (log.rawReason && isMeaningfulTitle(log.rawReason, idsToIgnore)) {
    return log.rawReason.trim();
  }
  return resolvedProductTitle?.trim() ?? null;
}

export function resolveQuotaLogsWithCatalog(
  logs: ParsedIapQuotaLog[],
  products: PublicIapProduct[],
  rules: PublicIapRuleItem[],
  purchases: IapUnconsumedPurchaseItem[],
  nativeProducts: BillingProductDetail[] = [],
): ParsedIapQuotaLog[] {
  const mergedCatalog = mergeCatalogWithNativeProducts(products, nativeProducts);
  return logs.map((entry) => {
    const resolved = resolveGrantOptionAndProductTitle(
      entry,
      mergedCatalog,
      rules,
      purchases,
    );
    return resolved && resolved !== entry.reason
      ? { ...entry, reason: resolved }
      : entry;
  });
}

function parseQuotaLogs(
  rawLogs: unknown,
  products: PublicIapProduct[] = [],
  rules: PublicIapRuleItem[] = [],
  purchases: IapUnconsumedPurchaseItem[] = [],
): ParsedIapQuotaLog[] {
  if (!Array.isArray(rawLogs)) return [];
  return rawLogs
    .map((entry, idx): ParsedIapQuotaLog | null => {
      const rec = asRecord(entry);
      if (!rec) return null;
      const rawType = (
        readStringFromSources([rec], ["action", "type", "eventType", "kind", "grantType"]) ?? ""
      ).toLowerCase();
      const delta = readNumberFromSources(
        [rec],
        ["delta", "change", "amount", "count", "grantedCount", "deducted"],
        false,
      );
      const metaObj = parseJsonRecord(rec.meta) ?? parseJsonRecord(rec.metadata);
      const pd =
        parseJsonRecord(rec.purchaseDetails) ??
        parseJsonRecord(rec.purchase_details) ??
        parseJsonRecord(metaObj?.purchaseDetails);
      const selOpt =
        parseJsonRecord(pd?.selectedOption) ??
        parseJsonRecord(rec.selectedOption) ??
        parseJsonRecord(metaObj?.selectedOption);
      const purchaseObj = parseJsonRecord(rec.purchase) ?? parseJsonRecord(rec.order);
      const productObj = parseJsonRecord(rec.product) ?? parseJsonRecord(metaObj?.product);

      const sku = readStringFromSources([rec, metaObj, pd, purchaseObj], [
        "sku",
        "productId",
        "product_id",
        "parentSku",
      ]);
      const optionId = readStringFromSources([rec, metaObj, pd, selOpt, purchaseObj], [
        "purchaseOptionId",
        "purchase_option_id",
        "optionId",
        "option_id",
        "basePlanId",
        "base_plan_id",
        "offerId",
        "offer_id",
        "matchedKey",
      ]);
      const orderId = readStringFromSources([rec, metaObj, pd, purchaseObj], ["orderId", "order_id"]);
      const purchaseToken = readStringFromSources([rec, metaObj, pd, purchaseObj], [
        "purchaseToken",
        "purchase_token",
      ]);

      const explicitOptionTitle = readStringFromSources([selOpt, metaObj, pd, rec], [
        "optionTitle",
        "optionName",
        "purchaseOptionTitle",
        "title",
        "name",
        "label",
      ]);
      const explicitProductTitle = readStringFromSources([pd, productObj, metaObj, rec], [
        "productTitle",
        "title",
      ]);
      const rawReason = readStringFromSources([rec, metaObj], ["reason", "description", "label", "source"]);

      const balanceAfter = readNumberFromSources([rec], [
        "balanceAfter",
        "balance_after",
        "remainingAfter",
        "remaining_after",
        "remaining",
      ]);
      const createdAt = readStringFromSources([rec], ["createdAt", "created_at", "timestamp", "at"]);

      let action: ParsedIapQuotaLog["action"] = "other";
      if (rawType.includes("consume") || rawType.includes("deduct") || rawType.includes("use") || (delta !== null && delta < 0)) {
        action = "consume";
      } else if (rawType.includes("init") || rawType.includes("free") || rawType.includes("default")) {
        action = "initial";
      } else if (rawType.includes("grant") || rawType.includes("purchase") || rawType.includes("buy") || (delta !== null && delta > 0)) {
        action = "grant";
      }

      const actionLabel =
        action === "consume"
          ? "차감"
          : action === "initial"
            ? "기본 지급"
            : action === "grant"
              ? "충전"
              : rawType || "기록";

      const normalizedDelta =
        delta === null
          ? null
          : action === "consume" && delta > 0
            ? -delta
            : delta;

      const reason = resolveGrantOptionAndProductTitle(
        {
          action,
          delta: normalizedDelta,
          sku,
          optionId,
          orderId,
          purchaseToken,
          explicitOptionTitle,
          explicitProductTitle,
          rawReason,
          createdAt,
        },
        products,
        rules,
        purchases,
      );

      return {
        id: String(rec.id ?? rec.logId ?? `${createdAt ?? "log"}-${idx}`),
        action,
        actionLabel,
        delta: normalizedDelta,
        sku,
        optionId,
        orderId,
        purchaseToken,
        explicitOptionTitle,
        explicitProductTitle,
        rawReason,
        reason,
        balanceAfter,
        createdAt,
      };
    })
    .filter((item): item is ParsedIapQuotaLog => item !== null);
}

function parseQuotaDetail(
  res: IapQuotaResponse | null,
  fallbackProducts: PublicIapProduct[],
  fallbackRules: PublicIapRuleItem[],
  fallbackInitialLimit: number | null,
  fallbackKey = DEFAULT_QUOTA_KEY,
  purchases: IapUnconsumedPurchaseItem[] = [],
): ParsedIapQuotaDetail {
  const root = asRecord(res);
  const defaultInit = asRecord(root?.defaultInitialQuota);
  const resolvedInitial =
    readNumberFromSources([root, defaultInit], ["initialLimitCount", "limitCount", "count"]) ??
    fallbackInitialLimit;

  const quotasArr = Array.isArray(root?.quotas)
    ? root.quotas
        .map((item) => asRecord(item))
        .filter((item): item is Record<string, unknown> => item !== null)
    : [];

  let parsedQuotas: ParsedIapQuota[] = quotasArr.map((area) => {
    const parsed = parseSingleQuotaRecord([area, root], fallbackKey);
    if (parsed.initialLimitCount === null && resolvedInitial !== null) {
      parsed.initialLimitCount = resolvedInitial;
    }
    return parsed;
  });

  if (parsedQuotas.length === 0 && res) {
    parsedQuotas = [parseQuotaSnapshot(res, fallbackKey)];
  }

  const rawProducts =
    (Array.isArray(res?.availableProducts) && res.availableProducts.length > 0
      ? res.availableProducts
      : Array.isArray(res?.products) && res.products.length > 0
        ? res.products
        : fallbackProducts) ?? [];

  const rules =
    (Array.isArray(res?.rules) && res.rules.length > 0 ? res.rules : fallbackRules) ?? [];

  return {
    quotas: parsedQuotas,
    initialLimitCount: resolvedInitial,
    products: rawProducts,
    rules,
    purchases,
    logs: parseQuotaLogs(res?.logs, rawProducts, rules, purchases),
    syncedAt: readStringFromSources([root], ["syncedAt", "updatedAt"]),
  };
}

export async function fetchAndBroadcastQuota(
  accessToken: string,
  quotaKey = DEFAULT_QUOTA_KEY,
): Promise<ParsedIapQuota | null> {
  if (!accessToken) return null;
  try {
    const res = await getIapQuota(accessToken, { quotaKey });
    const parsed = parseQuotaSnapshot(res, quotaKey);
    broadcastQuotaSnapshot(accessToken, quotaKey, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}:${rand}`;
}

export function useIapQuota(accessToken?: string, quotaKey = DEFAULT_QUOTA_KEY) {
  const [quota, setQuota] = useState<ParsedIapQuota | null>(null);
  const [detail, setDetail] = useState<ParsedIapQuotaDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const key = getSyncChannelKey(accessToken, quotaKey);
    let setForKey = quotaSnapshotListeners.get(key);
    if (!setForKey) {
      setForKey = new Set();
      quotaSnapshotListeners.set(key, setForKey);
    }
    const listener = (next: ParsedIapQuota | null) => {
      setQuota(next);
    };
    setForKey.add(listener);
    return () => {
      setForKey?.delete(listener);
      if (setForKey && setForKey.size === 0) {
        quotaSnapshotListeners.delete(key);
      }
    };
  }, [accessToken, quotaKey]);

  const refresh = useCallback(async (): Promise<ParsedIapQuota | null> => {
    if (!accessToken) {
      setQuota(null);
      setError("");
      return null;
    }
    setLoading(true);
    setError("");
    try {
      const res = await getIapQuota(accessToken, { quotaKey });
      const parsed = parseQuotaSnapshot(res, quotaKey);
      setQuota(parsed);
      broadcastQuotaSnapshot(accessToken, quotaKey, parsed);
      return parsed;
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "잔여 돋보기 횟수를 조회하지 못했습니다.";
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  }, [accessToken, quotaKey]);

  const refreshDetailed = useCallback(
    async (options: { includeLogs?: boolean } = {}): Promise<ParsedIapQuotaDetail | null> => {
      setDetailLoading(true);
      if (!accessToken) {
        setError("");
      }
      try {
        const shouldFetchLogs = options.includeLogs ?? true;
        const [quotaRes, rulesRes, productsRes, purchasesRes] = await Promise.all([
          accessToken
            ? getIapQuota(accessToken, {
                includeProducts: true,
                includeLogs: shouldFetchLogs,
                lang: "ko-KR",
                limit: 20,
              }).catch(() => null)
            : Promise.resolve(null),
          getPublicIapRules({ lang: "ko-KR" }).catch(() => null),
          getPublicIapProducts().catch(() => null),
          accessToken && shouldFetchLogs
            ? getIapPurchases(accessToken, {
                status: "all",
                productType: "all",
                includeToken: false,
                limit: 50,
                offset: 0,
              }).catch(() => null)
            : Promise.resolve(null),
        ]);

        const fallbackProducts = Array.isArray(productsRes?.products) ? productsRes.products : [];
        const fallbackRules = Array.isArray(rulesRes?.rules) ? rulesRes.rules : [];
        const fallbackPurchases = purchasesRes ? extractUnconsumedItems(purchasesRes) : [];
        const fallbackInitial =
          typeof rulesRes?.defaultInitialQuota?.limitCount === "number"
            ? rulesRes.defaultInitialQuota.limitCount
            : typeof productsRes?.defaultInitialQuota?.limitCount === "number"
              ? productsRes.defaultInitialQuota.limitCount
              : null;

        if (quotaRes) {
          const parsed = parseQuotaSnapshot(quotaRes, quotaKey);
          setQuota(parsed);
          broadcastQuotaSnapshot(accessToken, quotaKey, parsed);
        }

        const nextDetail = parseQuotaDetail(
          quotaRes,
          fallbackProducts,
          fallbackRules,
          fallbackInitial,
          quotaKey,
          fallbackPurchases,
        );
        setDetail(nextDetail);
        return nextDetail;
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "상품 이용현황을 조회하지 못했습니다.";
        setError(message);
        return null;
      } finally {
        setDetailLoading(false);
      }
    },
    [accessToken, quotaKey],
  );

  useEffect(() => {
    if (!accessToken) {
      setQuota(null);
      setError("");
      return;
    }
    void refresh();
  }, [accessToken, refresh]);

  const consume = useCallback(
    async (options?: {
      amount?: number;
      reason?: string;
      meta?: Record<string, unknown>;
      idempotencyKey?: string;
    }): Promise<ConsumeQuotaResult> => {
      if (!accessToken) {
        return { ok: true, unlimited: false, remaining: null };
      }
      const amount = options?.amount ?? 1;
      try {
        const res = await consumeIapQuota(accessToken, {
          quotaKey,
          amount,
          reason: options?.reason ?? "glossary_lookup",
          meta: options?.meta,
          idempotencyKey: options?.idempotencyKey ?? makeIdempotencyKey("glossary"),
        });
        const parsed = parseQuotaSnapshot(res, quotaKey);
        const exempted = Boolean(
          res.exemptedBySubscription || res.isSubscribed || (res.deducted === 0 && res.unlimited),
        );
        setQuota((prev) => {
          const isSubscribed = parsed.isSubscribed || exempted || Boolean(prev?.isSubscribed);
          const merged: ParsedIapQuota = {
            quotaKey: parsed.quotaKey || prev?.quotaKey || quotaKey,
            unlimited: parsed.unlimited || Boolean(res.unlimited) || isSubscribed,
            unlimitedUntil: parsed.unlimitedUntil ?? prev?.unlimitedUntil ?? null,
            isSubscribed,
            subscriptionStatus:
              parsed.subscriptionStatus && parsed.subscriptionStatus !== "none"
                ? parsed.subscriptionStatus
                : (prev?.subscriptionStatus ?? "none"),
            willCancelAtExpiry:
              parsed.subscriptionStatus && parsed.subscriptionStatus !== "none"
                ? parsed.willCancelAtExpiry
                : Boolean(prev?.willCancelAtExpiry),
            autoRenewEnabled: parsed.autoRenewEnabled ?? prev?.autoRenewEnabled ?? null,
            subscription: parsed.subscription ?? prev?.subscription ?? null,
            subscriptions:
              parsed.subscriptions.length > 0
                ? parsed.subscriptions
                : (prev?.subscriptions ?? []),
            subscriptionLastSyncedAt:
              parsed.subscriptionLastSyncedAt ?? prev?.subscriptionLastSyncedAt ?? null,
            initialLimitCount: parsed.initialLimitCount ?? prev?.initialLimitCount ?? null,
            usedCount: parsed.usedCount ?? prev?.usedCount ?? null,
            totalGranted: parsed.totalGranted ?? prev?.totalGranted ?? null,
            updatedAt: parsed.updatedAt ?? prev?.updatedAt ?? null,
            remaining:
              parsed.remaining !== null
                ? parsed.remaining
                : res.unlimited || isSubscribed || exempted
                  ? (prev?.remaining ?? null)
                  : prev?.remaining !== null && prev?.remaining !== undefined
                    ? Math.max(0, prev.remaining - amount)
                    : null,
          };
          broadcastQuotaSnapshot(accessToken, quotaKey, merged);
          return merged;
        });
        return {
          ok: true,
          unlimited: Boolean(res.unlimited) || parsed.unlimited || exempted,
          remaining: parsed.remaining,
        };
      } catch (caught) {
        const isInsufficient =
          caught instanceof ApiError &&
          (caught.status === 409 ||
            caught.code === "INSUFFICIENT_QUOTA" ||
            caught.message.includes("INSUFFICIENT_QUOTA") ||
            caught.message.includes("부족"));
        if (isInsufficient) {
          const exhausted: ParsedIapQuota = {
            quotaKey,
            unlimited: false,
            unlimitedUntil: null,
            isSubscribed: false,
            subscriptionStatus: "none",
            willCancelAtExpiry: false,
            autoRenewEnabled: null,
            subscription: null,
            subscriptions: [],
            subscriptionLastSyncedAt: null,
            remaining: 0,
          };
          setQuota((prev) => ({
            ...exhausted,
            initialLimitCount: prev?.initialLimitCount ?? null,
            usedCount: prev?.usedCount ?? null,
            totalGranted: prev?.totalGranted ?? null,
          }));
          broadcastQuotaSnapshot(accessToken, quotaKey, exhausted);
        }
        return {
          ok: false,
          insufficient: isInsufficient,
          error:
            caught instanceof Error
              ? caught.message
              : "돋보기 횟수 차감에 실패했습니다.",
        };
      }
    },
    [accessToken, quotaKey],
  );

  const grant = useCallback(
    async (payload: IapQuotaGrantRequest): Promise<IapQuotaGrantResponse> => {
      if (!accessToken) {
        throw new Error("로그인이 필요합니다.");
      }
      const res = await grantIapQuota(accessToken, payload);
      const parsed = parseQuotaSnapshot(res, quotaKey);
      if (parsed.remaining !== null || parsed.unlimited) {
        setQuota(parsed);
        broadcastQuotaSnapshot(accessToken, quotaKey, parsed);
      }
      void refresh();
      return res;
    },
    [accessToken, quotaKey, refresh],
  );

  return {
    quota,
    detail,
    loading,
    detailLoading,
    error,
    refresh,
    refreshDetailed,
    consume,
    grant,
  };
}
