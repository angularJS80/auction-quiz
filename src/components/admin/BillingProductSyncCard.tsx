import { useState } from "react";
import { CheckCircle2, ChevronDown, CreditCard, LoaderCircle, RefreshCw } from "lucide-react";
import { useAndroidBilling } from "../../hooks/useAndroidBilling";

type BillingProductSyncCardProps = {
  compact?: boolean;
};

export function BillingProductSyncCard({ compact = false }: BillingProductSyncCardProps) {
  const {
    bridgeAvailable,
    billingReady,
    products,
    syncing,
    lastResult,
    refreshBillingStatus,
    queryProductDetails,
  } = useAndroidBilling();
  const [rawOpen, setRawOpen] = useState(false);

  const badgeLabel = !bridgeAvailable ? "웹 브라우저" : billingReady ? "결제 준비됨" : "미준비";
  const badgeClass = bridgeAvailable && billingReady ? "is-current" : "is-old";

  return (
    <div className={`admin-intent-test-card admin-billing-sync-card${compact ? " is-compact" : ""}`}>
      <div className="admin-intent-test-head">
        <span className="admin-intent-test-title">
          <CreditCard size={14} aria-hidden="true" />
          <span>결제 상품 동기화</span>
        </span>
        <span className={`version-badge ${badgeClass}`}>{badgeLabel}</span>
      </div>

      {!compact && (
        <p className="admin-intent-test-desc">
          안드로이드 <code>window.AuctionQuizBilling.queryProductDetails()</code>를 호출해 Google Play에 등록된 상품 목록과 가격을 조회합니다.
        </p>
      )}

      <div className="admin-intent-actions">
        <button
          type="button"
          className="admin-intent-action-btn is-primary"
          disabled={syncing}
          onClick={() => queryProductDetails()}
        >
          {syncing ? (
            <LoaderCircle size={13} className="spin" aria-hidden="true" />
          ) : (
            <RefreshCw size={13} aria-hidden="true" />
          )}
          <span>{syncing ? "조회 중..." : "상품 동기화 호출"}</span>
        </button>

        <button
          type="button"
          className="admin-intent-action-btn"
          onClick={() => refreshBillingStatus()}
        >
          <CheckCircle2 size={13} aria-hidden="true" />
          <span>준비 상태 확인</span>
        </button>
      </div>

      {products.length > 0 && (
        <div className="admin-billing-products" role="list" aria-label="조회된 결제 상품 목록">
          {products.map((product) => (
            <div key={product.productId} className="admin-billing-product-item" role="listitem">
              <div className="admin-billing-product-copy">
                <strong>{product.title || product.name || product.productId}</strong>
                <span className="admin-billing-product-id">{product.productId}</span>
              </div>
              <div className="admin-billing-product-meta">
                {product.magnifierCount !== null && product.magnifierCount !== undefined && (
                  <span className="admin-billing-count-tag">돋보기 {product.magnifierCount}회</span>
                )}
                <strong className="admin-billing-product-price">
                  {product.formattedPrice || product.price || "-"}
                </strong>
              </div>
            </div>
          ))}
        </div>
      )}

      {lastResult && (
        <div className={`admin-intent-result is-${lastResult.tone}`} role="status">
          <div className="admin-intent-result-meta">
            <strong>{lastResult.eventName}</strong>
            <span>{lastResult.at}</span>
          </div>
          <p>{lastResult.message}</p>
          {lastResult.rawPayload && (
            <div className="admin-billing-raw-wrap">
              <button
                type="button"
                className={`admin-billing-raw-toggle${rawOpen ? " is-open" : ""}`}
                onClick={() => setRawOpen((current) => !current)}
                aria-expanded={rawOpen}
              >
                <span>수신 원본 JSON {rawOpen ? "접기" : "보기"}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </button>
              {rawOpen && <pre className="admin-billing-raw-pre">{lastResult.rawPayload}</pre>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
