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
  consumePurchase?: (purchaseToken: string) => void;
  acknowledgePurchase?: (purchaseToken: string) => void;
  queryPurchases?: () => void;
}

declare global {
  interface Window {
    AuctionQuizBilling?: AuctionQuizBillingBridge;
    __AUCTION_QUIZ_BILLING__?: unknown;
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
] as const;

export type OwnedPurchaseItem = {
  sku?: string;
  productType?: "inapp" | "subscription";
  purchaseToken: string;
  orderId?: string;
  isAcknowledged?: boolean;
  purchaseState?: number | string;
  raw: Record<string, unknown>;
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
      typeof item.title === "string" && item.title.trim()
        ? item.title.trim()
        : typeof item.name === "string" && item.name.trim()
          ? item.name.trim()
          : typeof item.label === "string" && item.label.trim()
            ? item.label.trim()
            : purchaseOptionId || offerId || basePlanId || `옵션 ${index + 1}`;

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

export function useAndroidBilling() {
  const [bridgeAvailable, setBridgeAvailable] = useState<boolean>(() => isBillingBridgeAvailable());
  const [billingReady, setBillingReady] = useState<boolean>(() => readBillingReady());
  const [products, setProducts] = useState<BillingProductDetail[]>([]);
  const [syncing, setSyncing] = useState(false);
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
    ok?: boolean;
    cancelled?: boolean;
    alreadyOwned?: boolean;
    message?: string;
    raw: unknown;
  } | null>(null);
  const [lastConsumeEvent, setLastConsumeEvent] = useState<{
    seq: number;
    eventName: string;
    kind: "consume" | "acknowledge";
    purchaseToken?: string;
    ok: boolean;
    message?: string;
    raw: unknown;
  } | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const purchaseSeqRef = useRef(0);
  const consumeSeqRef = useRef(0);

  const clearWaitTimeout = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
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

      const record = detail && typeof detail === "object" ? (detail as Record<string, unknown>) : null;
      const nestedPurchase =
        record?.purchase && typeof record.purchase === "object"
          ? (record.purchase as Record<string, unknown>)
          : record?.data && typeof record.data === "object" && !Array.isArray(record.data)
            ? (record.data as Record<string, unknown>)
            : null;
      const sources = [record, nestedPurchase].filter(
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
            items.push({
              sku: readFirstProductId([obj]),
              productType:
                rawType === "subscription" || rawType === "subs"
                  ? "subscription"
                  : rawType === "inapp"
                    ? "inapp"
                    : undefined,
              purchaseToken: tok,
              orderId:
                typeof obj.orderId === "string"
                  ? obj.orderId.trim()
                  : typeof obj.order_id === "string"
                    ? obj.order_id.trim()
                    : undefined,
              isAcknowledged:
                typeof obj.isAcknowledged === "boolean"
                  ? obj.isAcknowledged
                  : typeof obj.acknowledged === "boolean"
                    ? obj.acknowledged
                    : undefined,
              purchaseState:
                typeof obj.purchaseState === "number" || typeof obj.purchaseState === "string"
                  ? obj.purchaseState
                  : undefined,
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
      const rawError =
        typeof record?.error === "string" && record.error.trim()
          ? record.error.trim()
          : typeof record?.message === "string" && record.ok === false
            ? record.message.trim()
            : "";

      const statusText = (readStr(["status", "state", "type", "action", "result"]) ?? "").toLowerCase();
      const responseCode = record?.responseCode ?? record?.code;
      const isConsumeOrAckEvent =
        statusText.includes("consume") || statusText.includes("acknowledge");
      const singleOwnedFallback =
        !isConsumeOrAckEvent &&
        eventName !== "auction-quiz-billing-purchases" &&
        parsedOwned &&
        parsedOwned.length === 1 &&
        (statusText.includes("purchased") || statusText.includes("success") || statusText.includes("complete"))
          ? parsedOwned[0]
          : undefined;
      const purchaseToken =
        readStr(["purchaseToken", "purchase_token", "token"]) ??
        (typeof record?.purchase === "string" && record.purchase.trim()
          ? record.purchase.trim()
          : undefined) ??
        (typeof record?.data === "string" && record.data.trim()
          ? record.data.trim()
          : undefined) ??
        directStringToken ??
        singleOwnedFallback?.purchaseToken;
      const orderId = readStr(["orderId", "order_id"]) ?? singleOwnedFallback?.orderId;
      const eventSku = readFirstProductId(sources) ?? singleOwnedFallback?.sku;
      const rawProductType = (readStr(["productType", "product_type"]) ?? "").toLowerCase();
      const productType: "inapp" | "subscription" | undefined =
        rawProductType === "subscription" || rawProductType === "subs"
          ? "subscription"
          : rawProductType === "inapp"
            ? "inapp"
            : singleOwnedFallback?.productType;
      const isCancelled =
        statusText.includes("cancel") || record?.cancelled === true || record?.canceled === true;
      const isAlreadyOwned =
        responseCode === 7 ||
        responseCode === "ITEM_ALREADY_OWNED" ||
        statusText.includes("already_owned") ||
        rawError.toLowerCase().includes("already") ||
        (readStr(["message"]) ?? "").includes("이미") ||
        rawError.includes("이미");
      const isSuccess =
        !rawError &&
        !isCancelled &&
        !isAlreadyOwned &&
        (record?.ok === true ||
          Boolean(purchaseToken) ||
          statusText.includes("success") ||
          statusText.includes("purchased") ||
          statusText.includes("complete"));

      if (isConsumeOrAckEvent) {
        const consumeOk = !rawError && record?.ok !== false && !statusText.includes("error") && !statusText.includes("fail");
        const kind: "consume" | "acknowledge" = statusText.includes("acknowledge") ? "acknowledge" : "consume";
        if (consumeOk && purchaseToken) {
          setOwnedPurchases((prev) => prev.filter((item) => item.purchaseToken !== purchaseToken));
        }
        consumeSeqRef.current += 1;
        setLastConsumeEvent({
          seq: consumeSeqRef.current,
          eventName,
          kind,
          purchaseToken,
          ok: consumeOk,
          message: rawError || readStr(["message"]),
          raw: detail,
        });
      }

      if (
        !isConsumeOrAckEvent &&
        (purchaseToken ||
          isCancelled ||
          isAlreadyOwned ||
          statusText.includes("purchase") ||
          statusText.includes("error"))
      ) {
        purchaseSeqRef.current += 1;
        setLastPurchaseEvent({
          seq: purchaseSeqRef.current,
          eventName,
          sku: eventSku,
          productType,
          purchaseToken,
          orderId,
          status: statusText || undefined,
          ok: isSuccess,
          cancelled: isCancelled,
          alreadyOwned: isAlreadyOwned,
          message: rawError || readStr(["message"]),
          raw: detail,
        });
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
      for (const eventName of BILLING_EVENT_NAMES) {
        window.removeEventListener(eventName, handleBillingEvent);
      }
    };
  }, [clearWaitTimeout]);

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

  const consumePurchaseToken = useCallback((purchaseToken: string) => {
    const token = purchaseToken.trim();
    if (!token) return false;
    const bridge = window.AuctionQuizBilling;
    if (!bridge || typeof bridge.consumePurchase !== "function") {
      billingDebugWarn("consumePurchase unavailable");
      return false;
    }
    try {
      billingDebugLog("bridge.consumePurchase()");
      bridge.consumePurchase(token);
      return true;
    } catch (error) {
      billingDebugWarn("bridge.consumePurchase error", {
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }, []);

  const acknowledgePurchaseToken = useCallback((purchaseToken: string) => {
    const token = purchaseToken.trim();
    if (!token) return false;
    const bridge = window.AuctionQuizBilling;
    if (!bridge || typeof bridge.acknowledgePurchase !== "function") {
      billingDebugWarn("acknowledgePurchase unavailable");
      return false;
    }
    try {
      billingDebugLog("bridge.acknowledgePurchase()");
      bridge.acknowledgePurchase(token);
      return true;
    } catch (error) {
      billingDebugWarn("bridge.acknowledgePurchase error", {
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }, []);

  const queryOwnedPurchases = useCallback(() => {
    const bridge = window.AuctionQuizBilling;
    if (!bridge || typeof bridge.queryPurchases !== "function") {
      billingDebugWarn("queryPurchases unavailable");
      return false;
    }
    try {
      billingDebugLog("bridge.queryPurchases()");
      bridge.queryPurchases();
      return true;
    } catch (error) {
      billingDebugWarn("bridge.queryPurchases error", {
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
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
    purchasingSku,
    lastResult,
    lastPurchaseEvent,
    lastConsumeEvent,
    refreshBillingStatus,
    queryProductDetails,
    queryOwnedPurchases,
    purchaseProduct,
    consumePurchaseToken,
    acknowledgePurchaseToken,
    clearLastResult,
    clearLastPurchaseEvent,
  };
}
