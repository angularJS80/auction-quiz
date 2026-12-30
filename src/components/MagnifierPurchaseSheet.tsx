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
} from "../api";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import {
  parseMagnifierCountFromProductId,
  useAndroidBilling,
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

function formatProductPrice(product: PublicIapProduct): string {
  if (typeof product.formattedPrice === "string" && product.formattedPrice.trim()) {
    return product.formattedPrice.trim();
  }
  if (typeof product.priceMicros === "number" && Number.isFinite(product.priceMicros)) {
    const amount = Math.round(product.priceMicros / 1_000_000);
    return product.currency === "KRW"
      ? `₩${amount.toLocaleString("ko-KR")}`
      : `${amount.toLocaleString("ko-KR")}${product.currency ? ` ${product.currency}` : ""}`;
  }
  return "-";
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
    purchasingSku,
    lastResult,
    lastPurchaseEvent,
    purchaseProduct,
    consumePurchaseToken,
    acknowledgePurchaseToken,
    refreshBillingStatus,
    clearLastPurchaseEvent,
  } = useAndroidBilling();

  const [products, setProducts] = useState<PublicIapProduct[]>([]);
  const [selectedSku, setSelectedSku] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rawOpen, setRawOpen] = useState(false);
  const [granting, setGranting] = useState(false);
  const [grantFeedback, setGrantFeedback] = useState<GrantFeedback | null>(null);
  const processedSeqRef = useRef<number>(0);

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
    refreshBillingStatus();
    void loadProducts();
    if (accessToken) {
      void onRefreshQuota();
    }
  }, [accessToken, loadProducts, onRefreshQuota, open, refreshBillingStatus]);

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

  // Automatically verify purchase with backend (/api/iap/quota/grant) and consume/acknowledge on Android.
  useEffect(() => {
    if (!lastPurchaseEvent) return;
    if (lastPurchaseEvent.seq === processedSeqRef.current) return;
    processedSeqRef.current = lastPurchaseEvent.seq;

    if (!lastPurchaseEvent.ok || !lastPurchaseEvent.purchaseToken) {
      return;
    }

    const token = lastPurchaseEvent.purchaseToken;
    const sku = lastPurchaseEvent.sku || selectedSku;
    if (!sku) {
      setGrantFeedback({
        tone: "err",
        title: "상품 ID 누락",
        message: "결제 이벤트에서 상품 ID를 확인하지 못했습니다.",
        rawPayload: safeStringify(lastPurchaseEvent.raw),
      });
      return;
    }

    if (!accessToken) {
      setGrantFeedback({
        tone: "warn",
        title: "로그인 필요",
        message: "결제 검증 및 횟수 지급을 위해 로그인이 필요합니다.",
        rawPayload: safeStringify(lastPurchaseEvent.raw),
      });
      return;
    }

    const matchedProduct = products.find((item) => item.sku === sku);
    const productType: "inapp" | "subscription" =
      lastPurchaseEvent.productType ??
      (matchedProduct?.productType === "subscription" ? "subscription" : "inapp");

    let cancelled = false;
    setGranting(true);
    setGrantFeedback({
      tone: "info",
      title: "POST /api/iap/quota/grant",
      message: "결제 영수증을 서버에서 검증하고 돋보기 횟수를 지급하는 중...",
    });

    void onGrantQuota({
      sku,
      productId: sku,
      productType,
      purchaseToken: token,
      ...(lastPurchaseEvent.orderId ? { orderId: lastPurchaseEvent.orderId } : {}),
    })
      .then((res) => {
        if (cancelled) return;
        const consumedOrAcked =
          productType === "subscription"
            ? acknowledgePurchaseToken(token)
            : consumePurchaseToken(token);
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
            : " (소모 처리 호출 완료)"
          : "";
        setGrantFeedback({
          tone: already ? "warn" : "ok",
          title: already ? "중복 결제 확인됨" : "지급 완료",
          message: `${msg}${consumeNote}`,
          rawPayload: safeStringify({ androidEvent: lastPurchaseEvent.raw, grantResponse: res }),
        });
        clearLastPurchaseEvent();
      })
      .catch((caught) => {
        if (cancelled) return;
        const message =
          caught instanceof Error ? caught.message : "결제 검증 및 횟수 지급에 실패했습니다.";
        setGrantFeedback({
          tone: "err",
          title: "서버 검증 실패",
          message,
          rawPayload: safeStringify({ androidEvent: lastPurchaseEvent.raw, error: message }),
        });
      })
      .finally(() => {
        if (!cancelled) setGranting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    accessToken,
    acknowledgePurchaseToken,
    clearLastPurchaseEvent,
    consumePurchaseToken,
    lastPurchaseEvent,
    onGrantQuota,
    products,
    selectedSku,
  ]);

  const selectedProduct = useMemo(
    () => products.find((item) => item.sku === selectedSku) ?? null,
    [products, selectedSku],
  );

  if (!open) return null;

  const badgeLabel = !bridgeAvailable ? "웹 브라우저" : billingReady ? "결제 가능" : "결제 대기";
  const badgeClass = bridgeAvailable && billingReady ? "is-current" : "is-old";
  const isBusy = purchasingSku !== null || granting;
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
                return (
                  <button
                    key={product.sku}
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
                      </div>
                      {product.description && (
                        <p className="magnifier-product-desc">{product.description}</p>
                      )}
                      <span className="admin-billing-product-id">{product.sku}</span>
                    </div>
                    <div className="magnifier-product-right">
                      <strong className="magnifier-product-price">
                        {formatProductPrice(product)}
                      </strong>
                      {isSelected && (
                        <CheckCircle2
                          size={16}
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
                    : `${formatProductPrice(selectedProduct)} 결제하기`}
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
