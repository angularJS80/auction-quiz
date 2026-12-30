import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  ChevronDown,
  CreditCard,
  LoaderCircle,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  getPublicIapProducts,
  type IapQuotaGrantRequest,
  type IapQuotaGrantResponse,
  type PublicIapProduct,
  type PublicIapPurchaseOption,
} from "../api";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import {
  parseMagnifierCountFromProductId,
  useAndroidBilling,
  type BillingPurchaseOption,
} from "../hooks/useAndroidBilling";
import type { ParsedIapQuota } from "../hooks/useIapQuota";

type MagnifierPurchaseSheetProps = {
  open: boolean;
  onClose: () => void;
  accessToken?: string;
  quota: ParsedIapQuota | null;
  quotaLoading?: boolean;
  noticeMessage?: string;
  onRefreshQuota: () => Promise<ParsedIapQuota | null>;
  onGrantQuota: (payload: IapQuotaGrantRequest) => Promise<IapQuotaGrantResponse>;
};

type GrantFeedback = {
  tone: "info" | "ok" | "warn" | "err";
  title: string;
  message: string;
  rawPayload?: string;
};

type DisplayOption = {
  id: string;
  purchaseOptionId?: string;
  label: string;
  formattedPrice: string;
  priceMicros?: number;
  currency?: string;
  offerToken?: string;
  countHint: number | null;
  unitPriceLabel: string | null;
  isDefault: boolean;
};

function isMagnifierProduct(product: PublicIapProduct): boolean {
  const status = String(product.status ?? "").trim().toLowerCase();
  if (status && status !== "active") return false;
  const sku = String(product.sku ?? "").toLowerCase();
  const title = String(product.title ?? "").toLowerCase();
  return (
    sku.includes("magnifier") ||
    sku.includes("돋보기") ||
    title.includes("돋보기") ||
    title.includes("magnifier")
  );
}

function formatPriceMicros(micros?: number, currency?: string): string {
  if (typeof micros !== "number" || !Number.isFinite(micros)) return "-";
  const amount = Math.round(micros / 1_000_000);
  return currency === "KRW"
    ? `₩${amount.toLocaleString("ko-KR")}`
    : `${amount.toLocaleString("ko-KR")}${currency ? ` ${currency}` : ""}`;
}

function formatProductPrice(product: PublicIapProduct): string {
  if (typeof product.formattedPrice === "string" && product.formattedPrice.trim()) {
    return product.formattedPrice.trim();
  }
  return formatPriceMicros(product.priceMicros, product.currency);
}

function parseOptionCountHint(label?: string, metaId?: string): number | null {
  const fromId = metaId ? parseMagnifierCountFromProductId(metaId) : null;
  if (fromId !== null) return fromId;
  const hyphenMatch = (metaId ?? "").trim().match(/-(\d+)$/);
  if (hyphenMatch) {
    const n = Number(hyphenMatch[1]);
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  const labelMatch = (label ?? "").match(/(\d+)\s*(?:회|개|장|건)/);
  if (labelMatch) {
    const n = Number(labelMatch[1]);
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  return null;
}

function formatUnitPrice(
  micros?: number,
  currency?: string,
  count?: number | null,
): string | null {
  if (!count || count <= 0 || typeof micros !== "number" || !Number.isFinite(micros)) {
    return null;
  }
  const perUse = Math.round(micros / 1_000_000 / count);
  if (perUse <= 0) return null;
  if (currency === "KRW" || !currency) {
    return `회당 ₩${perUse.toLocaleString("ko-KR")}`;
  }
  return `회당 ${perUse.toLocaleString("ko-KR")} ${currency}`;
}

function resolveOptionLabel(
  productTitle: string | undefined,
  explicitLabel: string | undefined,
  metaId: string | undefined,
  countHint: number | null,
  fallbackIndex: number,
): string {
  if (explicitLabel && explicitLabel !== metaId) return explicitLabel;
  if (countHint !== null) {
    const base = productTitle?.trim() || "돋보기";
    return `${base} ${countHint}회`;
  }
  return metaId || `옵션 ${fallbackIndex + 1}`;
}

function matchNativeOfferToken(
  nativeOpts: BillingPurchaseOption[],
  purchaseOptionId: string | undefined,
  priceMicros: number | undefined,
  formattedPrice: string,
): string | undefined {
  if (nativeOpts.length === 0) return undefined;
  if (purchaseOptionId) {
    const target = purchaseOptionId.toLowerCase();
    const byId = nativeOpts.find(
      (n) =>
        n.purchaseOptionId?.toLowerCase() === target ||
        n.offerId?.toLowerCase() === target ||
        n.basePlanId?.toLowerCase() === target,
    );
    if (byId?.offerToken) return byId.offerToken;
  }
  if (typeof priceMicros === "number" && Number.isFinite(priceMicros)) {
    const byMicros = nativeOpts.find((n) => n.priceAmountMicros === priceMicros);
    if (byMicros?.offerToken) return byMicros.offerToken;
  }
  if (formattedPrice && formattedPrice !== "-") {
    const byPrice = nativeOpts.find((n) => n.formattedPrice === formattedPrice);
    if (byPrice?.offerToken) return byPrice.offerToken;
  }
  return undefined;
}

function buildOptionsForProduct(
  product: PublicIapProduct,
  nativeOpts: BillingPurchaseOption[],
): DisplayOption[] {
  const backendList: PublicIapPurchaseOption[] = Array.isArray(product.purchaseOptions)
    ? product.purchaseOptions
    : Array.isArray(product.offers)
      ? product.offers
      : [];

  const activeBackend = backendList.filter((opt) => {
    const state = String(opt.state ?? opt.status ?? "").trim().toUpperCase();
    if (state && state !== "ACTIVE") return false;
    const avail = String(opt.availability ?? "").trim().toUpperCase();
    if (avail && avail !== "AVAILABLE") return false;
    return true;
  });

  if (activeBackend.length > 0) {
    const mapped: DisplayOption[] = activeBackend.map((opt, idx) => {
      const metaId =
        opt.purchaseOptionId || opt.purchase_option_id || opt.offerId || opt.offer_id || opt.basePlanId;
      const priceMicros =
        typeof opt.priceMicros === "number" && Number.isFinite(opt.priceMicros)
          ? opt.priceMicros
          : typeof opt.priceAmountMicros === "number" && Number.isFinite(opt.priceAmountMicros)
            ? opt.priceAmountMicros
            : undefined;
      const currency = opt.currency || opt.priceCurrencyCode;
      const formattedPrice =
        (typeof opt.formattedPrice === "string" && opt.formattedPrice.trim()) ||
        (typeof opt.formatted_price === "string" && opt.formatted_price.trim()) ||
        formatPriceMicros(priceMicros, currency);
      const explicitLabel = opt.title || opt.name || opt.label;
      const countHint = parseOptionCountHint(explicitLabel, metaId);
      const label = resolveOptionLabel(product.title, explicitLabel, metaId, countHint, idx);
      const offerToken =
        opt.offerToken ||
        opt.offer_token ||
        matchNativeOfferToken(nativeOpts, metaId, priceMicros, formattedPrice);

      return {
        id: metaId || offerToken || `be-opt-${idx}`,
        purchaseOptionId: metaId,
        label,
        formattedPrice,
        priceMicros,
        currency,
        offerToken,
        countHint,
        unitPriceLabel: formatUnitPrice(priceMicros, currency, countHint),
        isDefault: Boolean(product.defaultPurchaseOptionId && metaId === product.defaultPurchaseOptionId),
      };
    });

    return mapped.sort((a, b) => (a.priceMicros ?? Number.MAX_SAFE_INTEGER) - (b.priceMicros ?? Number.MAX_SAFE_INTEGER));
  }

  if (nativeOpts.length > 0) {
    return nativeOpts.map((opt, idx) => {
      const metaId = opt.purchaseOptionId || opt.offerId || opt.basePlanId;
      const countHint = parseOptionCountHint(opt.label, metaId);
      return {
        id: opt.id,
        purchaseOptionId: metaId,
        label: resolveOptionLabel(product.title, opt.label, metaId, countHint, idx),
        formattedPrice:
          opt.formattedPrice || formatPriceMicros(opt.priceAmountMicros, opt.priceCurrencyCode),
        priceMicros: opt.priceAmountMicros,
        currency: opt.priceCurrencyCode,
        offerToken: opt.offerToken,
        countHint,
        unitPriceLabel: formatUnitPrice(opt.priceAmountMicros, opt.priceCurrencyCode, countHint),
        isDefault: idx === 0,
      };
    });
  }

  return [];
}

function formatQuotaLabel(quota: ParsedIapQuota | null, loading?: boolean): string {
  if (loading && !quota) return "조회 중...";
  if (!quota) return "-";
  if (quota.unlimited) return "무제한";
  if (quota.remaining !== null) return `${quota.remaining.toLocaleString("ko-KR")}회`;
  return "-";
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function MagnifierPurchaseSheet({
  open,
  onClose,
  accessToken,
  quota,
  quotaLoading = false,
  noticeMessage = "",
  onRefreshQuota,
  onGrantQuota,
}: MagnifierPurchaseSheetProps) {
  const {
    bridgeAvailable,
    billingReady,
    products: nativeProducts,
    ownedPurchases,
    purchasingSku,
    lastResult,
    lastPurchaseEvent,
    queryProductDetails,
    queryOwnedPurchases,
    purchaseProduct,
    consumePurchaseToken,
    acknowledgePurchaseToken,
    refreshBillingStatus,
    clearLastPurchaseEvent,
  } = useAndroidBilling();

  const [products, setProducts] = useState<PublicIapProduct[]>([]);
  const [selectedSku, setSelectedSku] = useState("");
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rawOpen, setRawOpen] = useState(false);
  const [granting, setGranting] = useState(false);
  const [grantFeedback, setGrantFeedback] = useState<GrantFeedback | null>(null);
  const processedSeqRef = useRef<number>(0);
  const consumedTokensRef = useRef<Set<string>>(new Set());
  const productsRef = useRef<PublicIapProduct[]>(products);
  productsRef.current = products;
  const selectedSkuRef = useRef<string>(selectedSku);
  selectedSkuRef.current = selectedSku;
  const accessTokenRef = useRef<string | undefined>(accessToken);
  accessTokenRef.current = accessToken;
  const onGrantQuotaRef = useRef(onGrantQuota);
  onGrantQuotaRef.current = onGrantQuota;

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await getPublicIapProducts();
      const all = Array.isArray(res.products) ? res.products : [];
      const filtered = all.filter(isMagnifierProduct);
      setProducts(filtered);
      setSelectedSku((prev) =>
        filtered.some((item) => item.sku === prev) ? prev : (filtered[0]?.sku ?? ""),
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "돋보기 상품 목록을 불러오지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const { available } = refreshBillingStatus();
    void loadProducts();
    if (available) {
      queryProductDetails();
      queryOwnedPurchases();
    }
    if (accessToken) {
      void onRefreshQuota();
    }
  }, [
    accessToken,
    loadProducts,
    onRefreshQuota,
    open,
    queryOwnedPurchases,
    queryProductDetails,
    refreshBillingStatus,
  ]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  useBackAction(120, open, () => {
    onClose();
    return true;
  });

  const optionsBySku = useMemo(() => {
    const map: Record<string, DisplayOption[]> = {};
    for (const product of products) {
      const nativeMatch = nativeProducts.find((item) => item.productId === product.sku);
      map[product.sku] = buildOptionsForProduct(product, nativeMatch?.purchaseOptions ?? []);
    }
    return map;
  }, [nativeProducts, products]);

  const selectedProduct = useMemo(
    () => products.find((item) => item.sku === selectedSku) ?? null,
    [products, selectedSku],
  );

  const selectedProductOptions = useMemo(
    () => (selectedProduct ? (optionsBySku[selectedProduct.sku] ?? []) : []),
    [optionsBySku, selectedProduct],
  );

  useEffect(() => {
    if (selectedProductOptions.length === 0) {
      setSelectedOptionId("");
      return;
    }
    setSelectedOptionId((prev) => {
      if (selectedProductOptions.some((opt) => opt.id === prev)) return prev;
      const defaultOpt = selectedProductOptions.find((opt) => opt.isDefault);
      return (defaultOpt ?? selectedProductOptions[0]).id;
    });
  }, [selectedProductOptions]);

  const selectedOption = useMemo(
    () => selectedProductOptions.find((opt) => opt.id === selectedOptionId) ?? null,
    [selectedOptionId, selectedProductOptions],
  );

  const processTokenGrantAndConsume = useCallback(
    async (input: {
      sku: string;
      productType: "inapp" | "subscription";
      purchaseToken: string;
      orderId?: string;
      rawEvent: unknown;
      forceConsumeOnly?: boolean;
    }) => {
      const { sku, productType, purchaseToken: token, orderId, rawEvent, forceConsumeOnly } = input;
      const runConsumeOrAck = () => {
        if (productType === "subscription") {
          return acknowledgePurchaseToken(token);
        }
        const ok = consumePurchaseToken(token);
        if (ok) {
          consumedTokensRef.current.add(token);
        }
        return ok;
      };

      if (forceConsumeOnly) {
        const consumed = runConsumeOrAck();
        setGrantFeedback({
          tone: consumed ? "ok" : "warn",
          title: consumed ? "소모 처리 요청됨" : "소모 처리 불가",
          message: consumed
            ? "안드로이드에 소모 처리를 요청했습니다. 잠시 후 다시 결제할 수 있습니다."
            : "안드로이드 consumePurchase 브리지가 연결되어 있지 않습니다.",
          rawPayload: safeStringify(rawEvent),
        });
        return;
      }

      const currentToken = accessTokenRef.current;
      if (!currentToken) {
        setGrantFeedback({
          tone: "warn",
          title: "로그인 필요",
          message: "결제 검증 및 횟수 지급을 위해 로그인이 필요합니다.",
          rawPayload: safeStringify(rawEvent),
        });
        return;
      }

      setGranting(true);
      setGrantFeedback({
        tone: "info",
        title: "POST /api/iap/quota/grant",
        message: "결제 영수증을 서버에서 검증하고 돋보기 횟수를 지급하는 중...",
      });

      try {
        const res = await onGrantQuotaRef.current({
          sku,
          productId: sku,
          productType,
          purchaseToken: token,
          ...(orderId ? { orderId } : {}),
        });
        const consumedOrAcked = runConsumeOrAck();
        const already = Boolean(res.alreadyProcessed);
        const msg =
          typeof res.message === "string" && res.message.trim()
            ? res.message.trim()
            : already
              ? "이미 지급 처리된 결제입니다."
              : "돋보기 횟수 지급이 완료되었습니다.";
        const consumeNote = consumedOrAcked
          ? productType === "subscription"
            ? " (구독 승인 호출 완료)"
            : " (소모 처리 완료 — 재구매 가능)"
          : "";
        setGrantFeedback({
          tone: already ? "warn" : "ok",
          title: already ? "중복 결제 확인됨" : "지급 완료",
          message: `${msg}${consumeNote}`,
          rawPayload: safeStringify({ androidEvent: rawEvent, grantResponse: res }),
        });
        clearLastPurchaseEvent();
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "결제 검증 및 횟수 지급에 실패했습니다.";
        setGrantFeedback({
          tone: "err",
          title: "서버 검증 실패",
          message,
          rawPayload: safeStringify({ androidEvent: rawEvent, error: message }),
        });
      } finally {
        setGranting(false);
      }
    },
    [acknowledgePurchaseToken, clearLastPurchaseEvent, consumePurchaseToken],
  );

  // Automatically verify purchase with backend (/api/iap/quota/grant) and consume/acknowledge on Android.
  // Refs prevent unrelated re-renders (e.g. products reload) from cancelling consumePurchase().
  useEffect(() => {
    if (!lastPurchaseEvent) return;
    if (lastPurchaseEvent.seq === processedSeqRef.current) return;
    processedSeqRef.current = lastPurchaseEvent.seq;

    if (lastPurchaseEvent.alreadyOwned) {
      queryOwnedPurchases();
      setGrantFeedback({
        tone: "warn",
        title: "미소비 일회성 결제 감지",
        message:
          "이전 결제가 소모(consume)되지 않아 재구매가 막혀 있습니다. 보유 내역을 조회했으니 아래 복구 버튼으로 지급·소모 처리해 주세요.",
        rawPayload: safeStringify(lastPurchaseEvent.raw),
      });
      return;
    }

    if (!lastPurchaseEvent.ok || !lastPurchaseEvent.purchaseToken) {
      return;
    }

    const token = lastPurchaseEvent.purchaseToken;
    const sku = lastPurchaseEvent.sku || selectedSkuRef.current;
    if (!sku) {
      setGrantFeedback({
        tone: "err",
        title: "상품 ID 누락",
        message: "결제 이벤트에서 상품 ID를 확인하지 못했습니다.",
        rawPayload: safeStringify(lastPurchaseEvent.raw),
      });
      return;
    }

    const matchedProduct = productsRef.current.find((item) => item.sku === sku);
    const productType: "inapp" | "subscription" =
      lastPurchaseEvent.productType ??
      (matchedProduct?.productType === "subscription" ? "subscription" : "inapp");

    void processTokenGrantAndConsume({
      sku,
      productType,
      purchaseToken: token,
      orderId: lastPurchaseEvent.orderId,
      rawEvent: lastPurchaseEvent.raw,
    });
  }, [lastPurchaseEvent, processTokenGrantAndConsume, queryOwnedPurchases]);

  const stuckMagnifierPurchases = useMemo(() => {
    return ownedPurchases.filter((item) => {
      if (consumedTokensRef.current.has(item.purchaseToken)) return false;
      if (item.productType === "subscription") return false;
      const skuLower = (item.sku ?? "").toLowerCase();
      if (!skuLower) return true;
      return (
        skuLower.includes("magnifier") ||
        skuLower.includes("돋보기") ||
        products.some((p) => p.sku.toLowerCase() === skuLower && p.productType !== "subscription")
      );
    });
  }, [ownedPurchases, products]);

  if (!open) return null;

  const badgeLabel = !bridgeAvailable ? "웹 브라우저" : billingReady ? "결제 가능" : "결제 대기";
  const badgeClass = bridgeAvailable && billingReady ? "is-current" : "is-old";
  const isBusy = purchasingSku !== null || granting;
  const activePriceLabel = selectedOption
    ? selectedOption.formattedPrice
    : selectedProduct
      ? formatProductPrice(selectedProduct)
      : "-";
  const activeFeedback: GrantFeedback | null = grantFeedback
    ? grantFeedback
    : lastResult
      ? {
          tone: lastResult.tone,
          title: `${lastResult.eventName} · ${lastResult.at}`,
          message: lastResult.message,
          rawPayload: lastResult.rawPayload,
        }
      : null;

  return createPortal(
    <div
      className="glossary-sheet-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="glossary-sheet magnifier-store-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="돋보기 상품 구매"
      >
        <div className="glossary-sheet-header">
          <div className="glossary-sheet-title-wrap">
            <div className="glossary-sheet-heading">
              <div className="glossary-sheet-title-row magnifier-store-title-row">
                <Search size={16} aria-hidden="true" />
                <h3>돋보기 상품 구매</h3>
                <span className={`version-badge ${badgeClass}`}>{badgeLabel}</span>
              </div>
              <div className="glossary-sheet-meta">
                <span>잔여 횟수: <strong>{formatQuotaLabel(quota, quotaLoading)}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Google Play 인앱 결제</span>
              </div>
            </div>
          </div>
          <div className="magnifier-store-header-actions">
            <button
              type="button"
              className="glossary-icon-btn"
              onClick={() => {
                void loadProducts();
                if (bridgeAvailable) queryProductDetails();
                if (accessToken) void onRefreshQuota();
              }}
              disabled={loading || quotaLoading}
              aria-label="상품 새로고침"
              title="상품 새로고침"
            >
              {loading || quotaLoading ? (
                <LoaderCircle size={15} className="spin" />
              ) : (
                <RefreshCw size={15} />
              )}
            </button>
            <button
              type="button"
              className="icon-close-btn"
              onClick={onClose}
              aria-label="닫기"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="glossary-sheet-body">
          {noticeMessage && (
            <div className="magnifier-store-notice" role="status">
              {noticeMessage}
            </div>
          )}

          {loading && products.length === 0 ? (
            <div className="glossary-loading-box">
              <LoaderCircle className="spin" size={20} aria-hidden="true" />
              <div className="glossary-loading-copy">
                <strong>돋보기 상품을 불러오는 중...</strong>
                <span>백엔드에 동기화된 상품 정보를 확인합니다.</span>
              </div>
            </div>
          ) : error && products.length === 0 ? (
            <div className="glossary-error-box" role="alert">
              <p>{error}</p>
              <button
                type="button"
                className="glossary-retry-btn"
                onClick={() => void loadProducts()}
              >
                다시 시도
              </button>
            </div>
          ) : products.length === 0 ? (
            <div className="glossary-error-box" role="status">
              <p>현재 판매 중인 돋보기 상품이 없습니다.</p>
            </div>
          ) : (
            <div className="magnifier-product-list" role="radiogroup" aria-label="돋보기 상품 선택">
              {products.map((product) => {
                const isSelected = product.sku === selectedProduct?.sku;
                const count = parseMagnifierCountFromProductId(product.sku);
                const opts = optionsBySku[product.sku] ?? [];
                const showOptions = opts.length > 1;
                return (
                  <div key={product.sku} className="magnifier-product-group">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={`magnifier-product-card${isSelected ? " is-selected" : ""}`}
                      onClick={() => setSelectedSku(product.sku)}
                    >
                      <div className="magnifier-product-main">
                        <div className="magnifier-product-head">
                          <strong>{product.title || product.sku}</strong>
                          {count !== null && (
                            <span className="admin-billing-count-tag">{count}회</span>
                          )}
                          {showOptions && (
                            <span className="admin-billing-state-tag">옵션 {opts.length}개</span>
                          )}
                        </div>
                        {product.description && (
                          <p className="magnifier-product-desc">{product.description}</p>
                        )}
                        <span className="admin-billing-product-id">{product.sku}</span>
                      </div>
                      <div className="magnifier-product-right">
                        <strong className="magnifier-product-price">
                          {showOptions ? `${opts[0].formattedPrice}~` : formatProductPrice(product)}
                        </strong>
                        {isSelected && !showOptions && (
                          <CheckCircle2
                            size={16}
                            className="magnifier-product-check"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </button>

                    {isSelected && showOptions && (
                      <div
                        className="magnifier-option-list"
                        role="radiogroup"
                        aria-label="구매 옵션 선택"
                      >
                        {opts.map((opt) => {
                          const optSelected = opt.id === selectedOption?.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="radio"
                              aria-checked={optSelected}
                              className={`magnifier-option-card${optSelected ? " is-selected" : ""}`}
                              onClick={() => setSelectedOptionId(opt.id)}
                            >
                              <div className="magnifier-option-copy">
                                <div className="magnifier-product-head">
                                  <strong>{opt.label}</strong>
                                  {opt.isDefault && (
                                    <span className="admin-billing-state-tag">기본</span>
                                  )}
                                </div>
                                <span className="admin-billing-product-id">
                                  {opt.unitPriceLabel
                                    ? `${opt.unitPriceLabel}${opt.purchaseOptionId ? ` · ${opt.purchaseOptionId}` : ""}`
                                    : (opt.purchaseOptionId ?? "")}
                                </span>
                              </div>
                              <div className="magnifier-option-right">
                                <strong>{opt.formattedPrice}</strong>
                                {optSelected && (
                                  <CheckCircle2
                                    size={15}
                                    className="magnifier-product-check"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {stuckMagnifierPurchases.length > 0 && (
            <div className="magnifier-stuck-box" role="status">
              <div className="magnifier-stuck-head">
                <strong>미소비 결제 {stuckMagnifierPurchases.length}건 감지됨</strong>
                <span>소모(consume) 처리 후 다시 결제할 수 있습니다.</span>
              </div>
              {stuckMagnifierPurchases.map((item) => {
                const targetSku = item.sku || selectedProduct?.sku || "quiz_magnifier";
                return (
                  <div key={item.purchaseToken} className="magnifier-stuck-item">
                    <span className="admin-billing-product-id">
                      {targetSku}
                      {item.orderId ? ` · ${item.orderId}` : ""}
                    </span>
                    <div className="admin-intent-actions">
                      <button
                        type="button"
                        className="admin-intent-action-btn is-primary"
                        disabled={granting}
                        onClick={() =>
                          void processTokenGrantAndConsume({
                            sku: targetSku,
                            productType: "inapp",
                            purchaseToken: item.purchaseToken,
                            orderId: item.orderId,
                            rawEvent: item.raw,
                          })
                        }
                      >
                        지급 + 소모 처리
                      </button>
                      <button
                        type="button"
                        className="admin-intent-action-btn"
                        disabled={granting}
                        onClick={() =>
                          void processTokenGrantAndConsume({
                            sku: targetSku,
                            productType: "inapp",
                            purchaseToken: item.purchaseToken,
                            orderId: item.orderId,
                            rawEvent: item.raw,
                            forceConsumeOnly: true,
                          })
                        }
                      >
                        소모만 처리
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {selectedProduct && (
            <button
              type="button"
              className="magnifier-buy-btn"
              disabled={isBusy || loading}
              onClick={() => {
                setGrantFeedback(null);
                purchaseProduct(selectedProduct.sku, {
                  productType:
                    selectedProduct.productType === "subscription" ? "subscription" : "inapp",
                  ...(selectedOption?.offerToken ? { offerToken: selectedOption.offerToken } : {}),
                });
              }}
            >
              {isBusy ? (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              ) : (
                <CreditCard size={16} aria-hidden="true" />
              )}
              <span>
                {granting
                  ? "지급 처리 중..."
                  : purchasingSku !== null
                    ? "결제 요청 중..."
                    : selectedOption && selectedProductOptions.length > 1
                      ? `${selectedOption.label} · ${activePriceLabel} 결제하기`
                      : `${activePriceLabel} 결제하기`}
              </span>
            </button>
          )}

          {activeFeedback && (
            <div className={`admin-intent-result is-${activeFeedback.tone}`} role="status">
              <div className="admin-intent-result-meta">
                <strong>{activeFeedback.title}</strong>
              </div>
              <p>{activeFeedback.message}</p>
              {activeFeedback.rawPayload && (
                <div className="admin-billing-raw-wrap">
                  <button
                    type="button"
                    className={`admin-billing-raw-toggle${rawOpen ? " is-open" : ""}`}
                    onClick={() => setRawOpen((current) => !current)}
                    aria-expanded={rawOpen}
                  >
                    <span>응답 원본 JSON {rawOpen ? "접기" : "보기"}</span>
                    <ChevronDown size={12} aria-hidden="true" />
                  </button>
                  {rawOpen && <pre className="admin-billing-raw-pre">{activeFeedback.rawPayload}</pre>}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
