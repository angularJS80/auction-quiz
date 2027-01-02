import { useCallback, useEffect, useRef, useState } from "react";

export type BillingPurchaseOption = {
  id: string;
  label: string;
  purchaseOptionId?: string;
  offerId?: string;
  basePlanId?: string;
  offerToken?: string;
  formattedPrice?: string;
  priceAmountMicros?: number;
  priceCurrencyCode?: string;
  raw?: Record<string, unknown>;
};

export type BillingProductDetail = {
  productId: string;
  title?: string;
  name?: string;
  description?: string;
  productType?: string;
  formattedPrice?: string;
  price?: string;
  priceAmountMicros?: number;
  priceCurrencyCode?: string;
  offerToken?: string;
  purchaseOptions?: BillingPurchaseOption[];
  magnifierCount?: number | null;
  raw?: Record<string, unknown>;
};

export interface AuctionQuizBillingBridge {
  isBillingReady?: () => boolean;
  queryProductDetails?: (productIds?: string | string[]) => void;
  purchase?: (
    productId: string,
    offerToken?: string,
    accountId?: string,
    purchaseOptionId?: string,
  ) => void;
  purchaseWithOption?: (
    productId: string,
    purchaseOptionId?: string,
    offerToken?: string,
  ) => void;
  consumePurchase?: (purchaseToken: string, productId?: string, accessToken?: string) => void;
  acknowledgePurchase?: (
    purchaseToken: string,
    productId?: string,
    productType?: string,
    accessToken?: string,
  ) => void;
  finalizePurchase?: (
    purchaseToken: string,
    productId?: string,
    productType?: string,
    accessToken?: string,
  ) => void;
  queryPurchases?: () => void;
  setAccessToken?: (accessToken: string) => void;
  setAuthToken?: (accessToken: string) => void;
  clearAccessToken?: () => void;
  hasAccessToken?: () => boolean;
  getBackendEndpoint?: () => string;
  openPlayStoreSubscriptions?: (productId?: string) => boolean;
  openPlayStoreOrderHistory?: () => boolean;
  openPlayStorePaymentMethods?: () => boolean;
  openPlayStoreDeepLink?: (target: string, productId?: string) => boolean;
  getPlayStoreDeepLinkUrl?: (target: string, productId?: string) => string;
  getCachedPurchases?: () => string;
  lastPurchasesSync?: { success: boolean; purchases: unknown[]; reason: string };
}

declare global {
  interface Window {
    AuctionQuizBilling?: AuctionQuizBillingBridge;
    __AUCTION_QUIZ_BILLING__?: {
      lastPurchasesSync?: { success: boolean; purchases: unknown[]; reason: string };
      [key: string]: unknown;
    };
    __AUCTION_QUIZ_PRODUCTS__?: unknown;
  }
}

export const BILLING_EVENT_NAMES = [
  "auction-quiz-billing-event",
  "auction-quiz-billing-products",
  "auction-quiz-product-details",
  "auction-quiz-billing-ready",
  "auction-quiz-products-ready",
  "auction-quiz-purchase",
  "auction-quiz-billing-purchase",
  "auction-quiz-purchase-result",
  "auction-quiz-billing-purchases",
  "auction-quiz-billing-deeplink",
] as const;

export type BillingSyncReason =
  | "startup_sync"
  | "item_already_owned"
  | "query"
  | "resume_sync"
  | (string & {});

export type OwnedPurchaseItem = {
  sku?: string;
  productType?: "inapp" | "subscription";
  purchaseToken: string;
  orderId?: string;
  isAcknowledged?: boolean;
  autoRenewing?: boolean;
  expiryTime?: string;
  purchaseState?: number | string;
  purchaseOptionId?: string;
  offerId?: string;
  basePlanId?: string;
  offerToken?: string;
  raw: Record<string, unknown>;
};

export type OwnedPurchasesEvent = {
  seq: number;
  eventName: string;
  success: boolean;
  purchases: OwnedPurchaseItem[];
  error?: string;
  reason?: BillingSyncReason;
  productId?: string;
  responseCode?: number | string;
  raw: unknown;
};

export type BillingSyncResult = {
  eventName: string;
  at: string;
  tone: "info" | "ok" | "warn" | "err";
  message: string;
  rawPayload?: string;
};

function billingDebugLog(stage: string, payload?: unknown) {
  try {
    const serialized = payload === undefined ? "" : ` ${JSON.stringify(payload)}`;
    console.info(`[AuctionQuizBilling] ${stage}${serialized}`);
  } catch {
    console.info(`[AuctionQuizBilling] ${stage}`);
  }
}

function billingDebugWarn(stage: string, payload?: unknown) {
  try {
    const serialized = payload === undefined ? "" : ` ${JSON.stringify(payload)}`;
    console.warn(`[AuctionQuizBilling] ${stage}${serialized}`);
  } catch {
    console.warn(`[AuctionQuizBilling] ${stage}`);
  }
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * Parses trailing usage count from product IDs following the rule `*_횟수`
 * (e.g. "quiz_magnifier_10", "퀴즈_돋보기_30").
 */
export function parseMagnifierCountFromProductId(productId: string): number | null {
  const match = productId.trim().match(/_(\d+)$/);
  if (!match) return null;
  const count = Number(match[1]);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

function extractPurchaseOptionsFromRecord(record: Record<string, unknown>): BillingPurchaseOption[] {
  const candidates: unknown[] = [];
  for (const key of [
    "purchaseOptions",
    "purchase_options",
    "oneTimePurchaseOfferDetailsList",
    "oneTimePurchaseOffers",
    "offers",
    "subscriptionOfferDetails",
    "offerDetails",
  ]) {
    if (Array.isArray(record[key])) {
      candidates.push(...(record[key] as unknown[]));
    }
  }

  if (
    candidates.length === 0 &&
    record.oneTimePurchaseOfferDetails &&
    typeof record.oneTimePurchaseOfferDetails === "object"
  ) {
    candidates.push(record.oneTimePurchaseOfferDetails);
  }

  const parsed: BillingPurchaseOption[] = [];
  candidates.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") return;
    const item = entry as Record<string, unknown>;

    const purchaseOptionId =
      typeof item.purchaseOptionId === "string"
        ? item.purchaseOptionId.trim()
        : typeof item.purchase_option_id === "string"
          ? item.purchase_option_id.trim()
          : undefined;
    const offerId =
      typeof item.offerId === "string"
        ? item.offerId.trim()
        : typeof item.offer_id === "string"
          ? item.offer_id.trim()
          : undefined;
    const basePlanId =
      typeof item.basePlanId === "string"
        ? item.basePlanId.trim()
        : typeof item.base_plan_id === "string"
          ? item.base_plan_id.trim()
          : undefined;
    const offerToken =
      typeof item.offerToken === "string" && item.offerToken.trim()
        ? item.offerToken.trim()
        : typeof item.offer_token === "string" && item.offer_token.trim()
          ? item.offer_token.trim()
          : undefined;

    const firstPhase =
      item.pricingPhases &&
      typeof item.pricingPhases === "object" &&
      Array.isArray((item.pricingPhases as Record<string, unknown>).pricingPhaseList)
        ? ((item.pricingPhases as Record<string, unknown>).pricingPhaseList as Record<string, unknown>[])[0]
        : null;

    const formattedPrice =
      typeof item.formattedPrice === "string" && item.formattedPrice.trim()
        ? item.formattedPrice.trim()
        : typeof item.formatted_price === "string" && item.formatted_price.trim()
          ? item.formatted_price.trim()
          : typeof firstPhase?.formattedPrice === "string" && firstPhase.formattedPrice.trim()
            ? firstPhase.formattedPrice.trim()
            : typeof item.price === "string" && item.price.trim()
              ? item.price.trim()
              : undefined;

    const rawMicros =
      typeof item.priceAmountMicros === "number"
        ? item.priceAmountMicros
        : typeof item.priceMicros === "number"
          ? item.priceMicros
          : typeof firstPhase?.priceAmountMicros === "number"
            ? firstPhase.priceAmountMicros
            : undefined;
    const priceAmountMicros =
      typeof rawMicros === "number" && Number.isFinite(rawMicros) ? rawMicros : undefined;

    const priceCurrencyCode =
      typeof item.priceCurrencyCode === "string"
        ? item.priceCurrencyCode
        : typeof item.currency === "string"
          ? item.currency
          : typeof firstPhase?.priceCurrencyCode === "string"
            ? firstPhase.priceCurrencyCode
            : undefined;

    const rawLabel =
      [
        item.title,
        item.name,
        item.label,
        item.optionTitle,
        item.optionName,
        item.displayName,
        item.purchaseOptionTitle,
      ].find((v): v is string => typeof v === "string" && v.trim().length > 0)?.trim() ||
      purchaseOptionId ||
      offerId ||
      basePlanId ||
      `옵션 ${index + 1}`;

    const id = offerToken || purchaseOptionId || offerId || basePlanId || `opt-${index}`;
    parsed.push({
      id,
      label: rawLabel,
      purchaseOptionId,
      offerId,
      basePlanId,
      offerToken,
      formattedPrice,
      priceAmountMicros,
      priceCurrencyCode,
      raw: item,
    });
  });

  return parsed;
}

function normalizeProductItem(raw: unknown): BillingProductDetail | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const productId = String(record.productId ?? record.id ?? record.sku ?? "").trim();
  if (!productId) return null;

  const purchaseOptions = extractPurchaseOptionsFromRecord(record);

  const formattedPrice =
    typeof record.formattedPrice === "string"
      ? record.formattedPrice
      : typeof record.price === "string"
        ? record.price
        : purchaseOptions[0]?.formattedPrice;

  const priceAmountMicros =
    typeof record.priceAmountMicros === "number" && Number.isFinite(record.priceAmountMicros)
      ? record.priceAmountMicros
      : purchaseOptions[0]?.priceAmountMicros;

  const offerToken =
    typeof record.offerToken === "string" && record.offerToken.trim()
      ? record.offerToken.trim()
      : purchaseOptions[0]?.offerToken;

  return {
    productId,
    title: typeof record.title === "string" ? record.title : undefined,
    name: typeof record.name === "string" ? record.name : undefined,
    description: typeof record.description === "string" ? record.description : undefined,
    productType: typeof record.productType === "string" ? record.productType : undefined,
    formattedPrice,
    price: typeof record.price === "string" ? record.price : undefined,
    priceAmountMicros,
    priceCurrencyCode:
      typeof record.priceCurrencyCode === "string" ? record.priceCurrencyCode : undefined,
    offerToken,
    purchaseOptions: purchaseOptions.length > 0 ? purchaseOptions : undefined,
    magnifierCount: parseMagnifierCountFromProductId(productId),
    raw: record,
  };
}

function extractProductList(payload: unknown): BillingProductDetail[] | null {
  if (Array.isArray(payload)) {
    return payload.map(normalizeProductItem).filter((item): item is BillingProductDetail => item !== null);
  }
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const candidates = [
    record.products,
    record.productDetails,
    record.items,
    record.data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate
        .map(normalizeProductItem)
        .filter((item): item is BillingProductDetail => item !== null);
    }
  }
  return null;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function isBillingBridgeAvailable(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.AuctionQuizBilling);
}

export function readBillingReady(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = window.AuctionQuizBilling;
  if (!bridge || typeof bridge.isBillingReady !== "function") return false;
  try {
    return Boolean(bridge.isBillingReady());
  } catch (error) {
    billingDebugWarn("isBillingReady error", {
      message: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export function syncBillingAccessToken(accessToken?: string | null): boolean {
  if (typeof window === "undefined") return false;
  const bridge = window.AuctionQuizBilling;
  if (!bridge) return false;
  const trimmed = typeof accessToken === "string" ? accessToken.trim() : "";
  try {
    if (trimmed) {
      if (typeof bridge.setAccessToken === "function") {
        bridge.setAccessToken(trimmed);
        return true;
      }
      if (typeof bridge.setAuthToken === "function") {
        bridge.setAuthToken(trimmed);
        return true;
      }
      return false;
    }
    if (typeof bridge.clearAccessToken === "function") {
      bridge.clearAccessToken();
    }
    return false;
  } catch (error) {
    billingDebugWarn("syncBillingAccessToken error", {
      hasToken: Boolean(trimmed),
      message: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

export function clearBillingAccessToken(): void {
  if (typeof window === "undefined") return;
  const bridge = window.AuctionQuizBilling;
  if (!bridge || typeof bridge.clearAccessToken !== "function") return;
  try {
    bridge.clearAccessToken();
  } catch (error) {
    billingDebugWarn("clearBillingAccessToken error", {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

export function hasBillingAccessToken(): boolean | undefined {
  if (typeof window === "undefined") return undefined;
  const bridge = window.AuctionQuizBilling;
  if (!bridge || typeof bridge.hasAccessToken !== "function") return undefined;
  try {
    return Boolean(bridge.hasAccessToken());
  } catch {
    return undefined;
  }
}

export function getBillingBackendEndpoint(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const bridge = window.AuctionQuizBilling;
  if (!bridge || typeof bridge.getBackendEndpoint !== "function") return undefined;
  try {
    const endpoint = bridge.getBackendEndpoint();
    return typeof endpoint === "string" && endpoint.trim() ? endpoint.trim() : undefined;
  } catch {
    return undefined;
  }
}

export function useAndroidBilling() {
  const [bridgeAvailable, setBridgeAvailable] = useState<boolean>(() => isBillingBridgeAvailable());
  const [billingReady, setBillingReady] = useState<boolean>(() => readBillingReady());
  const [products, setProducts] = useState<BillingProductDetail[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [queryingOwned, setQueryingOwned] = useState(false);
  const [purchasingSku, setPurchasingSku] = useState<string | null>(null);
  const [ownedPurchases, setOwnedPurchases] = useState<OwnedPurchaseItem[]>([]);
  const [lastResult, setLastResult] = useState<BillingSyncResult | null>(null);
  const [lastPurchaseEvent, setLastPurchaseEvent] = useState<{
    seq: number;
    eventName: string;
    sku?: string;
    productType?: "inapp" | "subscription";
    purchaseToken?: string;
    orderId?: string;
    status?: string;
    reason?: BillingSyncReason;
    responseCode?: number | string;
    purchaseOptionId?: string;
    offerId?: string;
    basePlanId?: string;
    offerToken?: string;
    purchases?: OwnedPurchaseItem[];
    ok?: boolean;
    cancelled?: boolean;
    alreadyOwned?: boolean;
    backendSynced?: boolean;
    granted?: boolean;
    consumed?: boolean;
    acknowledged?: boolean;
    requiresAccessToken?: boolean;
    grantResponse?: Record<string, unknown> | null;
    consumeResponse?: Record<string, unknown> | null;
    message?: string;
    raw: unknown;
  } | null>(null);
  const [lastOwnedPurchasesEvent, setLastOwnedPurchasesEvent] = useState<OwnedPurchasesEvent | null>(
    null,
  );
  const [lastConsumeEvent, setLastConsumeEvent] = useState<{
    seq: number;
    eventName: string;
    kind: "consume" | "acknowledge";
    purchaseToken?: string;
    sku?: string;
    ok: boolean;
    backendSynced?: boolean;
    consumed?: boolean;
    acknowledged?: boolean;
    requiresAccessToken?: boolean;
    consumeResponse?: Record<string, unknown> | null;
    message?: string;
    raw: unknown;
  } | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const ownedTimeoutRef = useRef<number | null>(null);
  const purchaseSeqRef = useRef(0);
  const ownedSeqRef = useRef(0);
  const consumeSeqRef = useRef(0);
  const lastPurchaseEventDedupRef = useRef<{ sig: string; at: number } | null>(null);
  const lastOwnedEventDedupRef = useRef<{ sig: string; at: number } | null>(null);

  const clearWaitTimeout = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const clearOwnedTimeout = useCallback(() => {
    if (ownedTimeoutRef.current !== null) {
      window.clearTimeout(ownedTimeoutRef.current);
      ownedTimeoutRef.current = null;
    }
  }, []);

  const refreshBillingStatus = useCallback(() => {
    const available = isBillingBridgeAvailable();
    const ready = readBillingReady();
    setBridgeAvailable(available);
    setBillingReady(ready);
    billingDebugLog("refreshBillingStatus", { available, ready });
    return { available, ready };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const initialGlobalProducts = extractProductList(window.__AUCTION_QUIZ_PRODUCTS__);
    if (initialGlobalProducts && initialGlobalProducts.length > 0) {
      setProducts(initialGlobalProducts);
    }

    const snapshot = window.__AUCTION_QUIZ_BILLING__?.lastPurchasesSync;
    if (snapshot?.success && Array.isArray(snapshot.purchases)) {
      const hydrated: OwnedPurchaseItem[] = snapshot.purchases
        .map((entry): OwnedPurchaseItem | null => {
          if (!entry || typeof entry !== "object") return null;
          const obj = entry as Record<string, unknown>;
          const tok = String(obj.purchaseToken ?? obj.purchase_token ?? obj.token ?? "").trim();
          if (!tok) return null;
          const rawType = String(obj.productType ?? obj.product_type ?? "").toLowerCase();
          const expRaw = obj.expiryTime ?? obj.expiry_time ?? obj.expiryTimeMillis;
          const expiryTime =
            typeof expRaw === "string" && expRaw.trim()
              ? expRaw.trim()
              : typeof expRaw === "number" && Number.isFinite(expRaw) && expRaw > 0
                ? new Date(expRaw).toISOString()
                : undefined;
          return {
            sku: String(obj.sku ?? obj.productId ?? obj.product_id ?? "").trim() || undefined,
            productType:
              rawType === "subscription" || rawType === "subs"
                ? "subscription"
                : rawType === "inapp"
                  ? "inapp"
                  : undefined,
            purchaseToken: tok,
            orderId: String(obj.orderId ?? obj.order_id ?? "").trim() || undefined,
            isAcknowledged:
              typeof obj.isAcknowledged === "boolean"
                ? obj.isAcknowledged
                : typeof obj.acknowledged === "boolean"
                  ? obj.acknowledged
                  : undefined,
            autoRenewing:
              typeof obj.autoRenewing === "boolean"
                ? obj.autoRenewing
                : typeof obj.isAutoRenewing === "boolean"
                  ? obj.isAutoRenewing
                  : typeof obj.autoRenewEnabled === "boolean"
                    ? obj.autoRenewEnabled
                    : undefined,
            expiryTime,
            purchaseOptionId:
              String(obj.purchaseOptionId ?? obj.purchase_option_id ?? "").trim() || undefined,
            offerId: String(obj.offerId ?? obj.offer_id ?? "").trim() || undefined,
            basePlanId: String(obj.basePlanId ?? obj.base_plan_id ?? "").trim() || undefined,
            offerToken: String(obj.offerToken ?? obj.offer_token ?? "").trim() || undefined,
            raw: obj,
          };
        })
        .filter((item): item is OwnedPurchaseItem => item !== null);
      setOwnedPurchases(hydrated);
    }

    const handleBillingEvent = (event: Event) => {
      const eventName = event.type;
      const rawDetail = (event as CustomEvent<unknown>).detail;
      let detail: unknown = rawDetail;
      if (typeof rawDetail === "string") {
        const trimmed = rawDetail.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          try {
            detail = JSON.parse(trimmed);
          } catch {
            detail = rawDetail;
          }
        }
      }
      billingDebugLog(`event:${eventName}`, detail);

      const isProductListEvent =
        eventName === "auction-quiz-billing-products" ||
        eventName === "auction-quiz-product-details" ||
        eventName === "auction-quiz-products-ready";
      const directStringToken =
        typeof detail === "string" &&
        detail.trim().length > 0 &&
        !isProductListEvent &&
        eventName !== "auction-quiz-billing-ready"
          ? detail.trim()
          : undefined;

      const parseRecordCandidate = (value: unknown): Record<string, unknown> | null => {
        if (value && typeof value === "object" && !Array.isArray(value)) {
          return value as Record<string, unknown>;
        }
        if (typeof value === "string") {
          const trimmed = value.trim();
          if (trimmed.startsWith("{")) {
            try {
              const parsed = JSON.parse(trimmed);
              if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                return parsed as Record<string, unknown>;
              }
            } catch {
              return null;
            }
          }
        }
        return null;
      };
      const isPlainTokenString = (value: unknown): value is string => {
        if (typeof value !== "string") return false;
        const trimmed = value.trim();
        return trimmed.length > 0 && !trimmed.startsWith("{") && !trimmed.startsWith("[");
      };

      const record = parseRecordCandidate(detail);
      const nestedPurchase =
        parseRecordCandidate(record?.purchase) ??
        parseRecordCandidate(record?.data) ??
        parseRecordCandidate(record?.purchaseData) ??
        parseRecordCandidate(record?.originalJson) ??
        parseRecordCandidate(record?.receipt) ??
        parseRecordCandidate(record?.payload) ??
        parseRecordCandidate(record?.result);
      const deepOriginalJson =
        nestedPurchase
          ? parseRecordCandidate(nestedPurchase.originalJson) ??
            parseRecordCandidate(nestedPurchase.purchaseData)
          : null;
      const sources = [record, nestedPurchase, deepOriginalJson].filter(
        (item): item is Record<string, unknown> => item !== null,
      );

      const readStr = (keys: string[]): string | undefined => {
        for (const src of sources) {
          for (const key of keys) {
            const value = src[key];
            if (typeof value === "string" && value.trim()) return value.trim();
          }
        }
        return undefined;
      };

      const readFirstProductId = (srcList: Record<string, unknown>[]): string | undefined => {
        for (const src of srcList) {
          for (const key of ["sku", "productId", "product_id"]) {
            const value = src[key];
            if (typeof value === "string" && value.trim()) return value.trim();
          }
          for (const arrKey of ["products", "productIds", "product_ids", "skus"]) {
            const arr = src[arrKey];
            if (Array.isArray(arr) && typeof arr[0] === "string" && arr[0].trim()) {
              return arr[0].trim();
            }
          }
        }
        return undefined;
      };

      const parseOwnedList = (): OwnedPurchaseItem[] | null => {
        const listCandidates: Array<{ list: unknown; allowStringTokens: boolean }> = [
          { list: record?.purchases, allowStringTokens: true },
          { list: record?.ownedPurchases, allowStringTokens: true },
          { list: record?.purchaseTokens, allowStringTokens: true },
          { list: record?.items, allowStringTokens: false },
          {
            list: nestedPurchase && Array.isArray(nestedPurchase.purchases) ? nestedPurchase.purchases : null,
            allowStringTokens: true,
          },
          {
            list: Array.isArray(detail) ? detail : null,
            allowStringTokens: eventName === "auction-quiz-billing-purchases",
          },
        ];
        for (const { list: candidate, allowStringTokens } of listCandidates) {
          if (!Array.isArray(candidate)) continue;
          const items: OwnedPurchaseItem[] = [];
          for (const entry of candidate) {
            if (typeof entry === "string") {
              const tok = entry.trim();
              if (allowStringTokens && tok) {
                items.push({
                  purchaseToken: tok,
                  raw: { purchaseToken: tok },
                });
              }
              continue;
            }
            if (!entry || typeof entry !== "object") continue;
            const obj = entry as Record<string, unknown>;
            const tok =
              typeof obj.purchaseToken === "string" && obj.purchaseToken.trim()
                ? obj.purchaseToken.trim()
                : typeof obj.purchase_token === "string" && obj.purchase_token.trim()
                  ? obj.purchase_token.trim()
                  : typeof obj.token === "string" && obj.token.trim()
                    ? obj.token.trim()
                    : "";
            if (!tok) continue;
            const rawType = String(obj.productType ?? obj.product_type ?? "").toLowerCase();
            const readOptStr = (keys: string[]): string | undefined => {
              for (const k of keys) {
                const v = obj[k];
                if (typeof v === "string" && v.trim()) return v.trim();
              }
              return undefined;
            };
            const expRaw = obj.expiryTime ?? obj.expiry_time ?? obj.expiryTimeMillis;
            const expiryTime =
              typeof expRaw === "string" && expRaw.trim()
                ? expRaw.trim()
                : typeof expRaw === "number" && Number.isFinite(expRaw) && expRaw > 0
                  ? new Date(expRaw).toISOString()
                  : undefined;
            items.push({
              sku: readFirstProductId([obj]),
              productType:
                rawType === "subscription" || rawType === "subs"
                  ? "subscription"
                  : rawType === "inapp"
                    ? "inapp"
                    : undefined,
              purchaseToken: tok,
              orderId: readOptStr(["orderId", "order_id"]),
              isAcknowledged:
                typeof obj.isAcknowledged === "boolean"
                  ? obj.isAcknowledged
                  : typeof obj.acknowledged === "boolean"
                    ? obj.acknowledged
                    : undefined,
              autoRenewing:
                typeof obj.autoRenewing === "boolean"
                  ? obj.autoRenewing
                  : typeof obj.isAutoRenewing === "boolean"
                    ? obj.isAutoRenewing
                    : typeof obj.autoRenewEnabled === "boolean"
                      ? obj.autoRenewEnabled
                      : undefined,
              expiryTime,
              purchaseState:
                typeof obj.purchaseState === "number" || typeof obj.purchaseState === "string"
                  ? obj.purchaseState
                  : undefined,
              purchaseOptionId: readOptStr(["purchaseOptionId", "purchase_option_id"]),
              offerId: readOptStr(["offerId", "offer_id"]),
              basePlanId: readOptStr(["basePlanId", "base_plan_id"]),
              offerToken: readOptStr(["offerToken", "offer_token"]),
              raw: obj,
            });
          }
          if (
            items.length > 0 ||
            candidate === record?.purchases ||
            candidate === record?.ownedPurchases ||
            candidate === record?.purchaseTokens
          ) {
            return items;
          }
        }
        return null;
      };

      const isReadyFlag =
        typeof record?.ready === "boolean"
          ? record.ready
          : typeof record?.isReady === "boolean"
            ? record.isReady
            : undefined;
      if (typeof isReadyFlag === "boolean") {
        setBillingReady(isReadyFlag);
      } else {
        setBillingReady(readBillingReady());
      }
      setBridgeAvailable(isBillingBridgeAvailable());

      const parsedOwned = parseOwnedList();
      if (parsedOwned !== null) {
        setOwnedPurchases(parsedOwned);
      }

      const extracted = extractProductList(detail);
      const rawErrorCandidate =
        typeof record?.error === "string" && record.error.trim()
          ? record.error.trim()
          : typeof record?.message === "string" && record.ok === false
            ? record.message.trim()
            : "";
      const rawError = ["none", "null", "ok"].includes(rawErrorCandidate.toLowerCase())
        ? ""
        : rawErrorCandidate;

      const statusText = (readStr(["status", "state", "type", "action", "result"]) ?? "").toLowerCase();
      const rawReason = readStr(["reason", "syncReason", "sync_reason"]);
      const reason: BillingSyncReason | undefined = rawReason
        ? (rawReason.toLowerCase() as BillingSyncReason)
        : undefined;
      const rawResponseCode = record?.responseCode ?? record?.code;
      const responseCode =
        typeof rawResponseCode === "number" || typeof rawResponseCode === "string"
          ? rawResponseCode
          : undefined;
      const explicitPurchaseToken =
        readStr(["purchaseToken", "purchase_token", "token"]) ??
        (isPlainTokenString(record?.purchase) ? record.purchase.trim() : undefined) ??
        (isPlainTokenString(record?.data) ? record.data.trim() : undefined) ??
        (directStringToken && !directStringToken.startsWith("{") && !directStringToken.startsWith("[")
          ? directStringToken
          : undefined);
      const readBool = (keys: string[]): boolean | undefined => {
        for (const src of [record, nestedPurchase]) {
          if (!src) continue;
          for (const key of keys) {
            if (typeof src[key] === "boolean") return src[key] as boolean;
          }
        }
        return undefined;
      };

      const backendSynced = readBool(["backendSynced", "backend_synced"]);
      const granted = readBool(["granted"]);
      const consumed = readBool(["consumed", "isConsumed", "is_consumed"]);
      const acknowledged = readBool(["acknowledged", "isAcknowledged", "is_acknowledged"]);
      const requiresAccessToken = readBool(["requiresAccessToken", "requires_access_token"]);
      const grantResponse =
        parseRecordCandidate(record?.grantResponse ?? record?.grant_response) ?? null;
      const consumeResponse =
        parseRecordCandidate(
          record?.consumeResponse ??
            record?.consume_response ??
            record?.acknowledgeResponse ??
            record?.acknowledge_response,
        ) ?? null;

      const isConsumeOrAckStatus =
        statusText.includes("consume") || statusText.includes("acknowledge");
      const isConsumeOrAckEvent =
        isConsumeOrAckStatus &&
        typeof granted !== "boolean" &&
        requiresAccessToken !== true;
      const isAlreadyOwnedStatus =
        record?.alreadyOwned === true ||
        responseCode === 7 ||
        responseCode === "ITEM_ALREADY_OWNED" ||
        statusText.includes("already_owned") ||
        reason === "item_already_owned" ||
        rawError.toLowerCase().includes("already") ||
        (readStr(["message"]) ?? "").includes("이미") ||
        (readStr(["message"]) ?? "").includes("보유") ||
        rawError.includes("이미") ||
        rawError.includes("보유");
      const isExplicitListReason =
        reason === "startup_sync" ||
        reason === "query" ||
        reason === "resume_sync" ||
        reason === "item_already_owned";
      const isPurchasesListEvent =
        !isConsumeOrAckEvent &&
        !isConsumeOrAckStatus &&
        parsedOwned !== null &&
        (eventName === "auction-quiz-billing-purchases" ||
          (eventName === "auction-quiz-billing-event" &&
            !statusText &&
            typeof granted !== "boolean" &&
            requiresAccessToken !== true &&
            (isExplicitListReason ||
              (!explicitPurchaseToken && typeof record?.success === "boolean"))));
      const eventSku = readFirstProductId(sources);
      const eventPurchaseOptionId = readStr(["purchaseOptionId", "purchase_option_id"]);
      const eventOfferId = readStr(["offerId", "offer_id"]);
      const eventBasePlanId = readStr(["basePlanId", "base_plan_id"]);
      const eventOfferToken = readStr(["offerToken", "offer_token"]);

      const isPurchasedState = (value: unknown): boolean =>
        value === 1 || String(value ?? "").trim().toUpperCase() === "PURCHASED";
      const eventPurchaseState = sources
        .map((src) => src.purchaseState ?? src.purchase_state)
        .find((value) => value !== undefined && value !== null);

      const ownedMatchFallback =
        !isConsumeOrAckEvent && !isPurchasesListEvent && parsedOwned && parsedOwned.length > 0
          ? (() => {
              if (eventSku) {
                const bySku = parsedOwned.find((item) => item.sku === eventSku);
                if (bySku) return bySku;
              }
              if (
                parsedOwned.length === 1 &&
                (isAlreadyOwnedStatus ||
                  statusText.includes("purchased") ||
                  statusText.includes("success") ||
                  statusText.includes("complete") ||
                  record?.ok === true ||
                  record?.success === true ||
                  isPurchasedState(parsedOwned[0].purchaseState))
              ) {
                return parsedOwned[0];
              }
              return undefined;
            })()
          : undefined;

      const purchaseToken = explicitPurchaseToken ?? ownedMatchFallback?.purchaseToken;
      const orderId = readStr(["orderId", "order_id"]) ?? ownedMatchFallback?.orderId;
      const resolvedSku = eventSku ?? ownedMatchFallback?.sku;
      const rawProductType = (readStr(["productType", "product_type"]) ?? "").toLowerCase();
      const productType: "inapp" | "subscription" | undefined =
        rawProductType === "subscription" || rawProductType === "subs"
          ? "subscription"
          : rawProductType === "inapp"
            ? "inapp"
            : ownedMatchFallback?.productType;
      const isCancelled =
        statusText.includes("cancel") || record?.cancelled === true || record?.canceled === true;
      const isAlreadyOwned = !isPurchasesListEvent && isAlreadyOwnedStatus;
      const isSuccess =
        !rawError &&
        !isCancelled &&
        !isAlreadyOwned &&
        requiresAccessToken !== true &&
        (record?.ok === true ||
          record?.success === true ||
          granted === true ||
          Boolean(purchaseToken) ||
          isPurchasedState(eventPurchaseState) ||
          statusText.includes("success") ||
          statusText.includes("purchased") ||
          statusText.includes("complete"));

      billingDebugLog(`parsed:${eventName}`, {
        statusText,
        reason,
        responseCode,
        isConsumeOrAckEvent,
        isPurchasesListEvent,
        isAlreadyOwned,
        isCancelled,
        isSuccess,
        backendSynced,
        granted,
        consumed,
        acknowledged,
        requiresAccessToken,
        hasPurchaseToken: Boolean(purchaseToken),
        ownedCount: parsedOwned?.length ?? null,
      });

      if (isPurchasesListEvent && parsedOwned !== null) {
        const listSuccess =
          typeof record?.success === "boolean"
            ? record.success
            : record?.ok !== false && !rawError;
        const tokenSig = parsedOwned
          .map((item) => item.purchaseToken)
          .sort()
          .join(",");
        const sig = `${reason ?? ""}|${resolvedSku ?? ""}|${responseCode ?? ""}|${listSuccess}|${rawError}|${tokenSig}`;
        const now = Date.now();
        const prevDedup = lastOwnedEventDedupRef.current;
        if (!prevDedup || prevDedup.sig !== sig || now - prevDedup.at > 1200) {
          lastOwnedEventDedupRef.current = { sig, at: now };
          ownedSeqRef.current += 1;
          setLastOwnedPurchasesEvent({
            seq: ownedSeqRef.current,
            eventName,
            success: listSuccess,
            purchases: parsedOwned,
            error: rawError || undefined,
            reason,
            productId: resolvedSku,
            responseCode,
            raw: detail,
          });
        }
      }

      if (isConsumeOrAckStatus && !isPurchasesListEvent) {
        const consumeOk =
          !rawError &&
          requiresAccessToken !== true &&
          record?.ok !== false &&
          !statusText.includes("error") &&
          !statusText.includes("fail");
        const kind: "consume" | "acknowledge" =
          statusText.includes("acknowledge") || productType === "subscription"
            ? "acknowledge"
            : "consume";
        if (consumeOk && purchaseToken && kind === "consume") {
          setOwnedPurchases((prev) => prev.filter((item) => item.purchaseToken !== purchaseToken));
        }
        consumeSeqRef.current += 1;
        setLastConsumeEvent({
          seq: consumeSeqRef.current,
          eventName,
          kind,
          purchaseToken,
          sku: resolvedSku,
          ok: consumeOk,
          backendSynced,
          consumed,
          acknowledged,
          requiresAccessToken,
          consumeResponse,
          message: rawError || readStr(["message"]),
          raw: detail,
        });
      }

      const hasPurchaseSyncState =
        typeof backendSynced === "boolean" ||
        typeof granted === "boolean" ||
        requiresAccessToken === true;

      if (
        !isConsumeOrAckEvent &&
        !isPurchasesListEvent &&
        (purchaseToken ||
          isCancelled ||
          isAlreadyOwned ||
          hasPurchaseSyncState ||
          statusText.includes("purchase") ||
          statusText.includes("error"))
      ) {
        const tokenSig = (parsedOwned ?? [])
          .map((item) => item.purchaseToken)
          .sort()
          .join(",");
        const sig = `${statusText}|${reason ?? ""}|${resolvedSku ?? ""}|${purchaseToken ?? ""}|${isAlreadyOwned}|${isCancelled}|${responseCode ?? ""}|${String(backendSynced)}|${String(granted)}|${String(consumed)}|${String(acknowledged)}|${String(requiresAccessToken)}|${tokenSig}`;
        const now = Date.now();
        const prevDedup = lastPurchaseEventDedupRef.current;
        if (!prevDedup || prevDedup.sig !== sig || now - prevDedup.at > 1200) {
          lastPurchaseEventDedupRef.current = { sig, at: now };
          purchaseSeqRef.current += 1;
          setLastPurchaseEvent({
            seq: purchaseSeqRef.current,
            eventName,
            sku: resolvedSku,
            productType,
            purchaseToken,
            orderId,
            status: statusText || (isAlreadyOwned ? "already_owned" : undefined),
            reason,
            responseCode,
            purchaseOptionId: eventPurchaseOptionId ?? ownedMatchFallback?.purchaseOptionId,
            offerId: eventOfferId ?? ownedMatchFallback?.offerId,
            basePlanId: eventBasePlanId ?? ownedMatchFallback?.basePlanId,
            offerToken: eventOfferToken ?? ownedMatchFallback?.offerToken,
            purchases: parsedOwned ?? undefined,
            ok: isSuccess,
            cancelled: isCancelled,
            alreadyOwned: isAlreadyOwned,
            backendSynced,
            granted,
            consumed,
            acknowledged,
            requiresAccessToken,
            grantResponse,
            consumeResponse,
            message: rawError || readStr(["message"]),
            raw: detail,
          });
        }
      }

      if (isAlreadyOwned) {
        clearWaitTimeout();
        clearOwnedTimeout();
        setSyncing(false);
        setQueryingOwned(false);
        setPurchasingSku(null);
        setLastResult({
          eventName,
          at: formatNowTime(),
          tone: "warn",
          message:
            rawError ||
            readStr(["message"]) ||
            "이미 보유 중인 결제가 감지되어 보유 구매 목록을 동기화했습니다.",
          rawPayload: safeStringify(detail),
        });
        return;
      }

      if (isPurchasesListEvent) {
        clearWaitTimeout();
        clearOwnedTimeout();
        setSyncing(false);
        setQueryingOwned(false);
        const count = parsedOwned?.length ?? 0;
        const listSuccess =
          typeof record?.success === "boolean"
            ? record.success
            : record?.ok !== false && !rawError;
        const reasonLabel =
          reason === "startup_sync"
            ? " (앱 시작 동기화)"
            : reason === "item_already_owned"
              ? " (이미 보유 감지)"
              : reason === "resume_sync"
                ? " (앱 복귀 동기화)"
                : reason === "query"
                  ? " (스토어 조회)"
                  : "";
        setLastResult({
          eventName,
          at: formatNowTime(),
          tone: !listSuccess
            ? count > 0
              ? "warn"
              : "err"
            : reason === "item_already_owned" && count > 0
              ? "warn"
              : "info",
          message: rawError
            ? `보유 구매 목록 ${count}건을 수신했습니다${reasonLabel} (${rawError}).`
            : `보유 구매 목록 ${count}건을 수신했습니다${reasonLabel}.`,
          rawPayload: safeStringify(detail),
        });
        return;
      }

      if (rawError) {
        clearWaitTimeout();
        setSyncing(false);
        setPurchasingSku(null);
        setLastResult({
          eventName,
          at: formatNowTime(),
          tone: "err",
          message: rawError,
          rawPayload: safeStringify(detail),
        });
        return;
      }

      if (extracted !== null) {
        clearWaitTimeout();
        setSyncing(false);
        setProducts(extracted);
        setLastResult({
          eventName,
          at: formatNowTime(),
          tone: extracted.length > 0 ? "ok" : "warn",
          message:
            extracted.length > 0
              ? `상품 ${extracted.length}건을 수신했습니다.`
              : "이벤트를 수신했지만 등록된 상품 목록이 비어 있습니다.",
          rawPayload: safeStringify(detail),
        });
        return;
      }

      if (eventName !== "auction-quiz-billing-ready") {
        clearWaitTimeout();
        setSyncing(false);
        setPurchasingSku(null);
        const eventMessage =
          typeof record?.message === "string" && record.message.trim()
            ? record.message.trim()
            : purchaseToken
              ? "결제가 완료되었습니다. 서버 검증 및 횟수 지급을 진행합니다."
              : isCancelled
                ? "결제가 취소되었습니다."
                : "결제 이벤트를 수신했습니다. 아래 수신 원본 데이터(JSON)를 확인해 주세요.";
        const isCancelOrWarn = isCancelled || statusText.includes("pending");
        setLastResult({
          eventName,
          at: formatNowTime(),
          tone: isSuccess ? "ok" : isCancelOrWarn ? "warn" : "info",
          message: eventMessage,
          rawPayload: safeStringify(detail),
        });
      }
    };

    for (const eventName of BILLING_EVENT_NAMES) {
      window.addEventListener(eventName, handleBillingEvent);
    }

    return () => {
      clearWaitTimeout();
      clearOwnedTimeout();
      for (const eventName of BILLING_EVENT_NAMES) {
        window.removeEventListener(eventName, handleBillingEvent);
      }
    };
  }, [clearOwnedTimeout, clearWaitTimeout]);

  const queryProductDetails = useCallback(() => {
    clearWaitTimeout();
    const { available, ready } = refreshBillingStatus();

    if (!available) {
      setSyncing(false);
      setLastResult({
        eventName: "window.AuctionQuizBilling",
        at: formatNowTime(),
        tone: "warn",
        message: "일반 웹 브라우저에는 window.AuctionQuizBilling 브리지가 없습니다. 안드로이드 앱 WebView에서 호출해 주세요.",
      });
      return false;
    }

    const bridge = window.AuctionQuizBilling;
    if (!bridge || typeof bridge.queryProductDetails !== "function") {
      setSyncing(false);
      setLastResult({
        eventName: "queryProductDetails",
        at: formatNowTime(),
        tone: "err",
        message: "window.AuctionQuizBilling.queryProductDetails 메서드가 연결되어 있지 않습니다.",
      });
      return false;
    }

    setSyncing(true);
    setLastResult({
      eventName: "queryProductDetails()",
      at: formatNowTime(),
      tone: "info",
      message: ready
        ? "상품 목록 조회를 호출했습니다. 안드로이드 응답 이벤트를 기다리는 중..."
        : "결제 서비스 미준비 상태이지만 queryProductDetails()를 호출했습니다. 응답을 기다리는 중...",
    });

    try {
      billingDebugLog("bridge.queryProductDetails()");
      bridge.queryProductDetails();
    } catch (error) {
      clearWaitTimeout();
      setSyncing(false);
      const message = error instanceof Error ? error.message : "queryProductDetails 호출 중 오류가 발생했습니다.";
      billingDebugWarn("bridge.queryProductDetails error", { message });
      setLastResult({
        eventName: "queryProductDetails()",
        at: formatNowTime(),
        tone: "err",
        message,
      });
      return false;
    }

    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = null;
      setSyncing(false);
      const globalProducts = extractProductList(window.__AUCTION_QUIZ_PRODUCTS__);
      if (globalProducts) {
        setProducts(globalProducts);
        setLastResult({
          eventName: "window.__AUCTION_QUIZ_PRODUCTS__",
          at: formatNowTime(),
          tone: globalProducts.length > 0 ? "ok" : "warn",
          message: `전역 객체에서 상품 ${globalProducts.length}건을 확인했습니다.`,
          rawPayload: safeStringify(window.__AUCTION_QUIZ_PRODUCTS__),
        });
        return;
      }
      setLastResult({
        eventName: "queryProductDetails()",
        at: formatNowTime(),
        tone: "warn",
        message: "4초 내 상품 응답 이벤트가 감지되지 않았습니다. 앱 Logcat 또는 수신 이벤트명을 확인해 주세요.",
      });
    }, 4000);

    return true;
  }, [clearWaitTimeout, refreshBillingStatus]);

  const purchaseProduct = useCallback(
    (
      productId: string,
      options?: {
        offerToken?: string;
        purchaseOptionId?: string;
        accountId?: string;
        productType?: "inapp" | "subscription";
      },
    ) => {
      const cleanedSku = productId.trim();
      if (!cleanedSku) return false;

      const { available, ready } = refreshBillingStatus();
      if (!available) {
        setPurchasingSku(null);
        setLastResult({
          eventName: "window.AuctionQuizBilling",
          at: formatNowTime(),
          tone: "warn",
          message: "일반 웹 브라우저에는 결제 브리지가 없습니다. 안드로이드 앱에서 결제해 주세요.",
        });
        return false;
      }

      const bridge = window.AuctionQuizBilling;
      const hasPurchaseWithOption = typeof bridge?.purchaseWithOption === "function";
      const hasPurchase = typeof bridge?.purchase === "function";
      if (!bridge || (!hasPurchase && !hasPurchaseWithOption)) {
        setPurchasingSku(null);
        setLastResult({
          eventName: "purchase()",
          at: formatNowTime(),
          tone: "err",
          message: "안드로이드 결제 브리지의 purchase() 메서드가 연결되어 있지 않습니다.",
        });
        return false;
      }

      const offerToken = options?.offerToken?.trim() ?? "";
      const purchaseOptionId = options?.purchaseOptionId?.trim() ?? "";
      const accountId = options?.accountId?.trim() ?? "";

      setPurchasingSku(cleanedSku);
      setLastResult({
        eventName: `purchase("${cleanedSku}"${purchaseOptionId ? `, "${purchaseOptionId}"` : ""})`,
        at: formatNowTime(),
        tone: "info",
        message: ready
          ? "Google Play 결제창을 요청했습니다. 안드로이드 결제 결과를 기다리는 중..."
          : "결제 서비스 미준비 상태이지만 결제 요청을 전달했습니다.",
      });

      try {
        if (purchaseOptionId && hasPurchaseWithOption && bridge.purchaseWithOption) {
          billingDebugLog("bridge.purchaseWithOption", {
            productId: cleanedSku,
            productType: options?.productType ?? "inapp",
            purchaseOptionId,
            hasOfferToken: Boolean(offerToken),
          });
          bridge.purchaseWithOption(cleanedSku, purchaseOptionId, offerToken);
          return true;
        }

        if (hasPurchase && bridge.purchase) {
          if (purchaseOptionId) {
            try {
              billingDebugLog("bridge.purchase(option)", {
                productId: cleanedSku,
                productType: options?.productType ?? "inapp",
                purchaseOptionId,
                hasOfferToken: Boolean(offerToken),
                hasAccountId: Boolean(accountId),
              });
              bridge.purchase(cleanedSku, offerToken, accountId, purchaseOptionId);
              return true;
            } catch (arityError) {
              billingDebugWarn("bridge.purchase 4-arg fallback", {
                message: arityError instanceof Error ? arityError.message : String(arityError),
              });
            }
          }

          if (offerToken || accountId) {
            try {
              billingDebugLog("bridge.purchase(offer)", {
                productId: cleanedSku,
                productType: options?.productType ?? "inapp",
                hasOfferToken: Boolean(offerToken),
                hasAccountId: Boolean(accountId),
              });
              bridge.purchase(cleanedSku, offerToken, accountId);
              return true;
            } catch (arityError) {
              billingDebugWarn("bridge.purchase 3-arg fallback", {
                message: arityError instanceof Error ? arityError.message : String(arityError),
              });
            }
          }

          billingDebugLog("bridge.purchase(inapp)", {
            productId: cleanedSku,
            productType: options?.productType ?? "inapp",
          });
          bridge.purchase(cleanedSku);
          return true;
        }

        return false;
      } catch (error) {
        setPurchasingSku(null);
        const message =
          error instanceof Error ? error.message : "결제 요청 호출 중 오류가 발생했습니다.";
        billingDebugWarn("bridge.purchase error", { productId: cleanedSku, message });
        setLastResult({
          eventName: `purchase("${cleanedSku}")`,
          at: formatNowTime(),
          tone: "err",
          message,
        });
        return false;
      }
    },
    [refreshBillingStatus],
  );

  const consumePurchaseToken = useCallback(
    (purchaseToken: string, productId?: string, accessToken?: string) => {
      const token = purchaseToken.trim();
      if (!token) return false;
      const bridge = window.AuctionQuizBilling;
      if (!bridge || typeof bridge.consumePurchase !== "function") {
        billingDebugWarn("consumePurchase unavailable");
        return false;
      }
      const cleanProductId = productId?.trim();
      const cleanAccessToken = accessToken?.trim();
      if (cleanAccessToken) {
        syncBillingAccessToken(cleanAccessToken);
      }
      try {
        if (cleanAccessToken) {
          try {
            billingDebugLog("bridge.consumePurchase(token, productId, accessToken)", {
              productId: cleanProductId ?? null,
              hasAccessToken: true,
            });
            bridge.consumePurchase(token, cleanProductId ?? "", cleanAccessToken);
            return true;
          } catch {
            // Fall through to 2-arg / 1-arg overload for legacy bridge compatibility.
          }
        }
        if (cleanProductId) {
          try {
            billingDebugLog("bridge.consumePurchase(token, productId)", {
              productId: cleanProductId,
            });
            bridge.consumePurchase(token, cleanProductId);
            return true;
          } catch {
            // Fall through to 1-arg overload for legacy bridge compatibility.
          }
        }
        billingDebugLog("bridge.consumePurchase(token)");
        bridge.consumePurchase(token);
        return true;
      } catch (error) {
        billingDebugWarn("bridge.consumePurchase error", {
          message: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    },
    [],
  );

  const acknowledgePurchaseToken = useCallback(
    (
      purchaseToken: string,
      productId?: string,
      productType: "inapp" | "subscription" = "subscription",
      accessToken?: string,
    ) => {
      const token = purchaseToken.trim();
      if (!token) return false;
      const bridge = window.AuctionQuizBilling;
      if (!bridge || typeof bridge.acknowledgePurchase !== "function") {
        billingDebugWarn("acknowledgePurchase unavailable");
        return false;
      }
      const cleanProductId = productId?.trim();
      const cleanAccessToken = accessToken?.trim();
      if (cleanAccessToken) {
        syncBillingAccessToken(cleanAccessToken);
      }
      try {
        if (cleanAccessToken) {
          try {
            billingDebugLog("bridge.acknowledgePurchase(token, productId, productType, accessToken)", {
              productId: cleanProductId ?? null,
              productType,
              hasAccessToken: true,
            });
            bridge.acknowledgePurchase(token, cleanProductId ?? "", productType, cleanAccessToken);
            return true;
          } catch {
            // Fall through to fewer args.
          }
        }
        try {
          billingDebugLog("bridge.acknowledgePurchase(token, productId, productType)", {
            productId: cleanProductId ?? null,
            productType,
          });
          bridge.acknowledgePurchase(token, cleanProductId ?? "", productType);
          return true;
        } catch {
          // Fall through to 2-arg / 1-arg.
        }
        if (cleanProductId) {
          try {
            bridge.acknowledgePurchase(token, cleanProductId);
            return true;
          } catch {
            // Fall through to 1-arg.
          }
        }
        billingDebugLog("bridge.acknowledgePurchase(token)");
        bridge.acknowledgePurchase(token);
        return true;
      } catch (error) {
        billingDebugWarn("bridge.acknowledgePurchase error", {
          message: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    },
    [],
  );

  const finalizePurchaseToken = useCallback(
    (
      purchaseToken: string,
      productId?: string,
      productType?: "inapp" | "subscription",
      accessToken?: string,
    ) => {
      const token = purchaseToken.trim();
      if (!token) return false;
      const bridge = window.AuctionQuizBilling;
      if (!bridge || typeof bridge.finalizePurchase !== "function") {
        billingDebugWarn("finalizePurchase unavailable");
        return false;
      }
      const cleanProductId = productId?.trim();
      const cleanAccessToken = accessToken?.trim();
      if (cleanAccessToken) {
        syncBillingAccessToken(cleanAccessToken);
      }
      try {
        if (cleanAccessToken) {
          try {
            billingDebugLog("bridge.finalizePurchase(token, productId, productType, accessToken)", {
              productId: cleanProductId ?? null,
              productType: productType ?? null,
              hasAccessToken: true,
            });
            bridge.finalizePurchase(token, cleanProductId ?? "", productType ?? "inapp", cleanAccessToken);
            return true;
          } catch {
            // Fall through to 3-arg / 2-arg / 1-arg.
          }
        }
        try {
          billingDebugLog("bridge.finalizePurchase(token, productId, productType)", {
            productId: cleanProductId ?? null,
            productType: productType ?? null,
          });
          bridge.finalizePurchase(token, cleanProductId ?? "", productType ?? "inapp");
          return true;
        } catch {
          // Fall through to 2-arg / 1-arg.
        }
        if (cleanProductId) {
          try {
            bridge.finalizePurchase(token, cleanProductId);
            return true;
          } catch {
            // Fall through to 1-arg.
          }
        }
        billingDebugLog("bridge.finalizePurchase(token)");
        bridge.finalizePurchase(token);
        return true;
      } catch (error) {
        billingDebugWarn("bridge.finalizePurchase error", {
          message: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    },
    [],
  );

  const queryOwnedPurchases = useCallback(() => {
    clearOwnedTimeout();
    const bridge = window.AuctionQuizBilling;
    if (!bridge || typeof bridge.queryPurchases !== "function") {
      setQueryingOwned(false);
      billingDebugWarn("queryPurchases unavailable");
      return false;
    }
    setQueryingOwned(true);
    try {
      // Android queryPurchases() collects cached INAPP + SUBS purchases without gating on isBillingReady().
      billingDebugLog("bridge.queryPurchases()");
      bridge.queryPurchases();
      ownedTimeoutRef.current = window.setTimeout(() => {
        ownedTimeoutRef.current = null;
        setQueryingOwned(false);
      }, 5000);
      return true;
    } catch (error) {
      clearOwnedTimeout();
      setQueryingOwned(false);
      billingDebugWarn("bridge.queryPurchases error", {
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }, [clearOwnedTimeout]);

  const openPlayStoreSubscriptions = useCallback((productId?: string) => {
    const bridge = window.AuctionQuizBilling;
    if (bridge && typeof bridge.openPlayStoreSubscriptions === "function") {
      try {
        return Boolean(bridge.openPlayStoreSubscriptions(productId));
      } catch {}
    }
    if (bridge && typeof bridge.openPlayStoreDeepLink === "function") {
      try {
        return Boolean(bridge.openPlayStoreDeepLink("subscriptions", productId));
      } catch {}
    }
    try {
      const url = `https://play.google.com/store/account/subscriptions${
        productId ? `?sku=${encodeURIComponent(productId)}` : ""
      }`;
      window.open(url, "_blank");
      return true;
    } catch {
      return false;
    }
  }, []);

  const openPlayStoreOrderHistory = useCallback(() => {
    const bridge = window.AuctionQuizBilling;
    if (bridge && typeof bridge.openPlayStoreOrderHistory === "function") {
      try {
        return Boolean(bridge.openPlayStoreOrderHistory());
      } catch {}
    }
    if (bridge && typeof bridge.openPlayStoreDeepLink === "function") {
      try {
        return Boolean(bridge.openPlayStoreDeepLink("order_history"));
      } catch {}
    }
    try {
      window.open("https://play.google.com/store/account/orderhistory", "_blank");
      return true;
    } catch {
      return false;
    }
  }, []);

  const openPlayStorePaymentMethods = useCallback(() => {
    const bridge = window.AuctionQuizBilling;
    if (bridge && typeof bridge.openPlayStorePaymentMethods === "function") {
      try {
        return Boolean(bridge.openPlayStorePaymentMethods());
      } catch {}
    }
    if (bridge && typeof bridge.openPlayStoreDeepLink === "function") {
      try {
        return Boolean(bridge.openPlayStoreDeepLink("payment_methods"));
      } catch {}
    }
    try {
      window.open("https://play.google.com/store/account/paymentmethods", "_blank");
      return true;
    } catch {
      return false;
    }
  }, []);

  const openPlayStoreDeepLink = useCallback((target: string, productId?: string) => {
    const bridge = window.AuctionQuizBilling;
    if (bridge && typeof bridge.openPlayStoreDeepLink === "function") {
      try {
        return Boolean(bridge.openPlayStoreDeepLink(target, productId));
      } catch {}
    }
    return false;
  }, []);

  const getPlayStoreDeepLinkUrl = useCallback((target: string, productId?: string) => {
    const bridge = window.AuctionQuizBilling;
    if (bridge && typeof bridge.getPlayStoreDeepLinkUrl === "function") {
      try {
        return bridge.getPlayStoreDeepLinkUrl(target, productId);
      } catch {}
    }
    return undefined;
  }, []);

  const getCachedPurchases = useCallback((): OwnedPurchaseItem[] => {
    const parseArray = (arr: unknown[]): OwnedPurchaseItem[] =>
      arr
        .map((item): OwnedPurchaseItem | null => {
          if (!item || typeof item !== "object") return null;
          const obj = item as Record<string, unknown>;
          const tok = String(obj.purchaseToken ?? obj.purchase_token ?? obj.token ?? "").trim();
          if (!tok) return null;
          const rawType = String(obj.productType ?? obj.product_type ?? "").toLowerCase();
          const expRaw = obj.expiryTime ?? obj.expiry_time ?? obj.expiryTimeMillis;
          const expiryTime =
            typeof expRaw === "string" && expRaw.trim()
              ? expRaw.trim()
              : typeof expRaw === "number" && Number.isFinite(expRaw) && expRaw > 0
                ? new Date(expRaw).toISOString()
                : undefined;
          return {
            sku: String(obj.sku ?? obj.productId ?? obj.product_id ?? "").trim() || undefined,
            productType:
              rawType === "subscription" || rawType === "subs"
                ? "subscription"
                : rawType === "inapp"
                  ? "inapp"
                  : undefined,
            purchaseToken: tok,
            orderId: String(obj.orderId ?? obj.order_id ?? "").trim() || undefined,
            isAcknowledged:
              typeof obj.isAcknowledged === "boolean"
                ? obj.isAcknowledged
                : typeof obj.acknowledged === "boolean"
                  ? obj.acknowledged
                  : undefined,
            autoRenewing:
              typeof obj.autoRenewing === "boolean"
                ? obj.autoRenewing
                : typeof obj.isAutoRenewing === "boolean"
                  ? obj.isAutoRenewing
                  : typeof obj.autoRenewEnabled === "boolean"
                    ? obj.autoRenewEnabled
                    : undefined,
            expiryTime,
            purchaseOptionId:
              String(obj.purchaseOptionId ?? obj.purchase_option_id ?? "").trim() || undefined,
            offerId: String(obj.offerId ?? obj.offer_id ?? "").trim() || undefined,
            basePlanId: String(obj.basePlanId ?? obj.base_plan_id ?? "").trim() || undefined,
            offerToken: String(obj.offerToken ?? obj.offer_token ?? "").trim() || undefined,
            raw: obj,
          };
        })
        .filter((item): item is OwnedPurchaseItem => item !== null);

    const bridge = window.AuctionQuizBilling;
    if (bridge && typeof bridge.getCachedPurchases === "function") {
      try {
        const raw = bridge.getCachedPurchases();
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (Array.isArray(parsed)) {
          return parseArray(parsed);
        }
      } catch {}
    }
    const globalSync = window.__AUCTION_QUIZ_BILLING__?.lastPurchasesSync;
    if (globalSync && Array.isArray(globalSync.purchases)) {
      return parseArray(globalSync.purchases);
    }
    return [];
  }, []);

  const clearLastResult = useCallback(() => {
    setLastResult(null);
  }, []);

  const clearLastPurchaseEvent = useCallback(() => {
    setLastPurchaseEvent(null);
  }, []);

  return {
    bridgeAvailable,
    billingReady,
    products,
    ownedPurchases,
    syncing,
    queryingOwned,
    purchasingSku,
    lastResult,
    lastPurchaseEvent,
    lastOwnedPurchasesEvent,
    lastConsumeEvent,
    refreshBillingStatus,
    queryProductDetails,
    queryOwnedPurchases,
    purchaseProduct,
    consumePurchaseToken,
    acknowledgePurchaseToken,
    finalizePurchaseToken,
    openPlayStoreSubscriptions,
    openPlayStoreOrderHistory,
    openPlayStorePaymentMethods,
    openPlayStoreDeepLink,
    getPlayStoreDeepLinkUrl,
    getCachedPurchases,
    clearLastResult,
    clearLastPurchaseEvent,
  };
}
