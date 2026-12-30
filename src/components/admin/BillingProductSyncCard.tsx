import { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  CreditCard,
  Database,
  LoaderCircle,
  RefreshCw,
  RotateCw,
} from "lucide-react";
import {
  getAdminIapProducts,
  getAdminIapStatus,
  reloadAdminIapCache,
  syncAdminIapProducts,
  type AdminIapProductRecord,
  type AdminIapStatusResponse,
} from "../../api";
import { parseMagnifierCountFromProductId } from "../../hooks/useAndroidBilling";

type BillingProductSyncCardProps = {
  accessToken?: string;
  compact?: boolean;
};

type ApiActionResult = {
  endpoint: string;
  at: string;
  tone: "info" | "ok" | "warn" | "err";
  message: string;
  rawPayload?: string;
};

type NormalizedIapProduct = {
  productId: string;
  title: string;
  formattedPrice: string;
  productType?: string;
  active: boolean | null;
  magnifierCount: number | null;
  raw: AdminIapProductRecord;
};

function formatNowTime(): string {
  return new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatTimestamp(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readFirstNumber(sources: Array<Record<string, unknown> | null>, keys: string[]): number | null {
  for (const source of sources) {
    if (!source) continue;
    for (const key of keys) {
      const value = source[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
  }
  return null;
}

function readFirstString(sources: Array<Record<string, unknown> | null>, keys: string[]): string | null {
  for (const source of sources) {
    if (!source) continue;
    for (const key of keys) {
      const value = source[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return null;
}

function readFirstBoolean(sources: Array<Record<string, unknown> | null>, keys: string[]): boolean | null {
  for (const source of sources) {
    if (!source) continue;
    for (const key of keys) {
      const value = source[key];
      if (typeof value === "boolean") return value;
    }
  }
  return null;
}

function extractEnvSummary(status: AdminIapStatusResponse | null): { label: string; ok: boolean | null } {
  if (!status) return { label: "-", ok: null };
  const envObj = asRecord(status.env) ?? asRecord(status.config) ?? asRecord(status.googlePlay);
  const direct = readFirstBoolean([status, envObj], [
    "configured",
    "ready",
    "isConfigured",
    "envConfigured",
    "enabled",
    "hasCredentials",
    "playConfigured",
  ]);
  if (direct !== null) {
    return { label: direct ? "연동됨" : "미설정", ok: direct };
  }
  if (envObj) {
    const boolEntries = Object.entries(envObj).filter(([, value]) => typeof value === "boolean");
    if (boolEntries.length > 0) {
      const okCount = boolEntries.filter(([, value]) => value === true).length;
      const allOk = okCount === boolEntries.length;
      return { label: `${okCount}/${boolEntries.length}`, ok: allOk };
    }
  }
  return { label: "응답 확인", ok: null };
}

function extractStatusMetrics(status: AdminIapStatusResponse | null) {
  const dbObj = asRecord(status?.db) ?? asRecord(status?.database);
  const memObj = asRecord(status?.memory) ?? asRecord(status?.memoryCache) ?? asRecord(status?.cache);
  const syncObj = asRecord(status?.sync) ?? asRecord(status?.lastSync);

  const dbCount = readFirstNumber(
    [status, dbObj],
    ["dbCount", "db_count", "dbProductCount", "productCount", "productsCount", "totalCount", "count"],
  );
  const memoryCount = readFirstNumber(
    [status, memObj],
    ["memoryCount", "memory_count", "cacheCount", "cachedCount", "itemCount", "productCount", "count", "size"],
  );
  const memoryLoaded = readFirstBoolean(
    [status, memObj],
    ["memoryLoaded", "cacheLoaded", "loaded", "warm", "isLoaded", "hasCache"],
  );
  const lastSyncedAt = readFirstString(
    [status, syncObj, dbObj, memObj],
    ["lastSyncedAt", "last_synced_at", "syncedAt", "synced_at", "lastSyncAt", "updatedAt", "updated_at"],
  );
  const env = extractEnvSummary(status);

  return {
    env,
    dbCount,
    memoryCount,
    memoryLoaded,
    lastSyncedAt,
  };
}

function extractProducts(payload: unknown): NormalizedIapProduct[] {
  const record = asRecord(payload);
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(record?.products)
      ? record.products
      : Array.isArray(record?.items)
        ? record.items
        : Array.isArray(record?.data)
          ? record.data
          : [];

  return list
    .map((entry): NormalizedIapProduct | null => {
      const item = asRecord(entry) as AdminIapProductRecord | null;
      if (!item) return null;
      const productId = String(
        item.productId ?? item.product_id ?? item.id ?? item.sku ?? "",
      ).trim();
      if (!productId) return null;

      const title = String(item.title ?? item.name ?? productId).trim() || productId;
      const rawPrice = item.formattedPrice ?? item.formatted_price ?? item.price;
      const formattedPrice =
        typeof rawPrice === "string" && rawPrice.trim()
          ? rawPrice.trim()
          : typeof rawPrice === "number" && Number.isFinite(rawPrice)
            ? `${rawPrice.toLocaleString("ko-KR")}${item.priceCurrencyCode || item.price_currency_code ? ` ${item.priceCurrencyCode || item.price_currency_code}` : ""}`
            : "-";

      let active: boolean | null = null;
      if (typeof item.active === "boolean") active = item.active;
      else if (typeof item.isActive === "boolean") active = item.isActive;
      else if (typeof item.is_active === "boolean") active = item.is_active;
      else if (typeof item.status === "string") {
        const lower = item.status.toLowerCase();
        if (lower === "active") active = true;
        else if (lower === "inactive" || lower === "disabled") active = false;
      }

      const productType =
        typeof item.productType === "string"
          ? item.productType
          : typeof item.product_type === "string"
            ? item.product_type
            : undefined;

      return {
        productId,
        title,
        formattedPrice,
        productType,
        active,
        magnifierCount: parseMagnifierCountFromProductId(productId),
        raw: item,
      };
    })
    .filter((item): item is NormalizedIapProduct => item !== null);
}

export function BillingProductSyncCard({ accessToken, compact = false }: BillingProductSyncCardProps) {
  const [status, setStatus] = useState<AdminIapStatusResponse | null>(null);
  const [products, setProducts] = useState<NormalizedIapProduct[]>([]);
  const [source, setSource] = useState<"memory" | "db">("memory");
  const [includeInactive, setIncludeInactive] = useState(true);
  const [includeRaw, setIncludeRaw] = useState(false);
  const [loadingAction, setLoadingAction] = useState<null | "refresh" | "sync" | "reload">(null);
  const [lastResult, setLastResult] = useState<ApiActionResult | null>(null);
  const [rawOpen, setRawOpen] = useState(false);

  const fetchStatusAndProducts = useCallback(
    async (
      nextSource: "memory" | "db",
      nextIncludeInactive: boolean,
      nextIncludeRaw: boolean,
      silentIfNoToken = false,
    ) => {
      if (!accessToken) {
        if (!silentIfNoToken) {
          setLastResult({
            endpoint: "GET /api/admin/iap/status",
            at: formatNowTime(),
            tone: "err",
            message: "관리자 인증 토큰이 없습니다.",
          });
        }
        return;
      }

      setLoadingAction("refresh");
      try {
        const [statusRes, productsRes] = await Promise.all([
          getAdminIapStatus(accessToken),
          getAdminIapProducts(accessToken, {
            source: nextSource,
            includeInactive: nextIncludeInactive,
            includeRaw: nextIncludeRaw,
          }),
        ]);
        const normalized = extractProducts(productsRes);
        setStatus(statusRes);
        setProducts(normalized);
        setLastResult({
          endpoint: `GET /api/admin/iap/products?source=${nextSource}${nextIncludeInactive ? "&includeInactive=true" : ""}${nextIncludeRaw ? "&includeRaw=true" : ""}`,
          at: formatNowTime(),
          tone: normalized.length > 0 ? "ok" : "warn",
          message:
            normalized.length > 0
              ? `상태와 상품 ${normalized.length}건을 조회했습니다 (${nextSource}).`
              : `상태를 조회했습니다. 현재 ${nextSource}에 등록된 상품이 없습니다.`,
          rawPayload: safeStringify({ status: statusRes, products: productsRes }),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "IAP 상태·상품 조회에 실패했습니다.";
        setLastResult({
          endpoint: "GET /api/admin/iap/status · /products",
          at: formatNowTime(),
          tone: "err",
          message,
        });
      } finally {
        setLoadingAction(null);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    if (!accessToken) return;
    void fetchStatusAndProducts(source, includeInactive, includeRaw, true);
  }, [accessToken, fetchStatusAndProducts, includeInactive, includeRaw, source]);

  const handleSync = useCallback(async () => {
    if (!accessToken) {
      setLastResult({
        endpoint: "POST /api/admin/iap/sync",
        at: formatNowTime(),
        tone: "err",
        message: "관리자 인증 토큰이 없습니다.",
      });
      return;
    }

    setLoadingAction("sync");
    try {
      const syncRes = await syncAdminIapProducts(accessToken);
      const [statusRes, productsRes] = await Promise.all([
        getAdminIapStatus(accessToken).catch(() => null),
        getAdminIapProducts(accessToken, {
          source,
          includeInactive,
          includeRaw,
        }).catch(() => null),
      ]);
      if (statusRes) setStatus(statusRes);
      if (productsRes) setProducts(extractProducts(productsRes));
      const baseMsg =
        typeof syncRes.message === "string" && syncRes.message.trim()
          ? syncRes.message.trim()
          : "Google Play 상품 동기화를 완료했습니다.";
      setLastResult({
        endpoint: "POST /api/admin/iap/sync",
        at: formatNowTime(),
        tone: "ok",
        message: baseMsg,
        rawPayload: safeStringify({ sync: syncRes, status: statusRes, products: productsRes }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Google Play 상품 동기화에 실패했습니다.";
      setLastResult({
        endpoint: "POST /api/admin/iap/sync",
        at: formatNowTime(),
        tone: "err",
        message,
      });
    } finally {
      setLoadingAction(null);
    }
  }, [accessToken, includeInactive, includeRaw, source]);

  const handleReloadCache = useCallback(async () => {
    if (!accessToken) {
      setLastResult({
        endpoint: "POST /api/admin/iap/cache/reload",
        at: formatNowTime(),
        tone: "err",
        message: "관리자 인증 토큰이 없습니다.",
      });
      return;
    }

    setLoadingAction("reload");
    try {
      const reloadRes = await reloadAdminIapCache(accessToken);
      const [statusRes, productsRes] = await Promise.all([
        getAdminIapStatus(accessToken).catch(() => null),
        getAdminIapProducts(accessToken, {
          source,
          includeInactive,
          includeRaw,
        }).catch(() => null),
      ]);
      if (statusRes) setStatus(statusRes);
      if (productsRes) setProducts(extractProducts(productsRes));
      const baseMsg =
        typeof reloadRes.message === "string" && reloadRes.message.trim()
          ? reloadRes.message.trim()
          : "DB → 메모리 캐시 재로드를 완료했습니다.";
      setLastResult({
        endpoint: "POST /api/admin/iap/cache/reload",
        at: formatNowTime(),
        tone: "ok",
        message: baseMsg,
        rawPayload: safeStringify({ reload: reloadRes, status: statusRes, products: productsRes }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "메모리 캐시 재로드에 실패했습니다.";
      setLastResult({
        endpoint: "POST /api/admin/iap/cache/reload",
        at: formatNowTime(),
        tone: "err",
        message,
      });
    } finally {
      setLoadingAction(null);
    }
  }, [accessToken, includeInactive, includeRaw, source]);

  const metrics = extractStatusMetrics(status);
  const busy = loadingAction !== null;
  const badgeLabel = !accessToken
    ? "토큰 없음"
    : metrics.env.ok === true
      ? "연동됨"
      : metrics.env.ok === false
        ? "미설정"
        : status
          ? "조회됨"
          : "대기";
  const badgeClass = metrics.env.ok === true ? "is-current" : "is-old";

  return (
    <div className={`admin-intent-test-card admin-billing-sync-card${compact ? " is-compact" : ""}`}>
      <div className="admin-intent-test-head">
        <span className="admin-intent-test-title">
          <CreditCard size={14} aria-hidden="true" />
          <span>결제 상품 동기화 (백엔드)</span>
        </span>
        <span className={`version-badge ${badgeClass}`}>{badgeLabel}</span>
      </div>

      {!compact && (
        <p className="admin-intent-test-desc">
          백엔드 <code>/api/admin/iap/*</code> API로 Google Play 콘솔 상품 목록을 DB·KV·메모리에 동기화하고 상태를 조회합니다.
        </p>
      )}

      <div className="admin-billing-status-grid" aria-label="IAP 연동 상태 요약">
        <div className="admin-billing-stat">
          <span>환경변수</span>
          <strong>{metrics.env.label}</strong>
        </div>
        <div className="admin-billing-stat">
          <span>DB 상품</span>
          <strong>{metrics.dbCount !== null ? `${metrics.dbCount.toLocaleString("ko-KR")}건` : "-"}</strong>
        </div>
        <div className="admin-billing-stat">
          <span>메모리 캐시</span>
          <strong>
            {metrics.memoryCount !== null
              ? `${metrics.memoryCount.toLocaleString("ko-KR")}건`
              : metrics.memoryLoaded === true
                ? "로드됨"
                : metrics.memoryLoaded === false
                  ? "비어 있음"
                  : "-"}
          </strong>
        </div>
        <div className="admin-billing-stat">
          <span>마지막 동기화</span>
          <strong>{formatTimestamp(metrics.lastSyncedAt)}</strong>
        </div>
      </div>

      <div className="admin-intent-actions">
        <button
          type="button"
          className="admin-intent-action-btn is-primary"
          disabled={busy || !accessToken}
          onClick={() => void handleSync()}
        >
          {loadingAction === "sync" ? (
            <LoaderCircle size={13} className="spin" aria-hidden="true" />
          ) : (
            <RefreshCw size={13} aria-hidden="true" />
          )}
          <span>{loadingAction === "sync" ? "동기화 중..." : "Play 상품 동기화"}</span>
        </button>

        <button
          type="button"
          className="admin-intent-action-btn"
          disabled={busy || !accessToken}
          onClick={() => void handleReloadCache()}
        >
          {loadingAction === "reload" ? (
            <LoaderCircle size={13} className="spin" aria-hidden="true" />
          ) : (
            <Database size={13} aria-hidden="true" />
          )}
          <span>{loadingAction === "reload" ? "재로드 중..." : "캐시 재로드"}</span>
        </button>

        <button
          type="button"
          className="admin-intent-action-btn"
          disabled={busy || !accessToken}
          onClick={() => void fetchStatusAndProducts(source, includeInactive, includeRaw)}
        >
          {loadingAction === "refresh" ? (
            <LoaderCircle size={13} className="spin" aria-hidden="true" />
          ) : (
            <RotateCw size={13} aria-hidden="true" />
          )}
          <span>조회</span>
        </button>
      </div>

      <div className="admin-billing-filter-row">
        <div className="admin-billing-source-tabs" role="group" aria-label="조회 소스">
          <button
            type="button"
            className={`admin-intent-preset-btn${source === "memory" ? " is-active" : ""}`}
            onClick={() => setSource("memory")}
          >
            memory
          </button>
          <button
            type="button"
            className={`admin-intent-preset-btn${source === "db" ? " is-active" : ""}`}
            onClick={() => setSource("db")}
          >
            db
          </button>
        </div>

        <label className="admin-billing-check">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(event) => setIncludeInactive(event.target.checked)}
          />
          <span>비활성 포함</span>
        </label>

        {!compact && (
          <label className="admin-billing-check">
            <input
              type="checkbox"
              checked={includeRaw}
              onChange={(event) => setIncludeRaw(event.target.checked)}
            />
            <span>원본 포함</span>
          </label>
        )}
      </div>

      {products.length > 0 && (
        <div className="admin-billing-products" role="list" aria-label="조회된 결제 상품 목록">
          {products.map((product) => (
            <div
              key={product.productId}
              className={`admin-billing-product-item${product.active === false ? " is-inactive" : ""}`}
              role="listitem"
            >
              <div className="admin-billing-product-copy">
                <div className="admin-billing-product-title-row">
                  <strong>{product.title}</strong>
                  {product.active === false && (
                    <span className="admin-billing-state-tag is-off">비활성</span>
                  )}
                  {product.productType && (
                    <span className="admin-billing-state-tag">{product.productType}</span>
                  )}
                </div>
                <span className="admin-billing-product-id">{product.productId}</span>
              </div>
              <div className="admin-billing-product-meta">
                {product.magnifierCount !== null && (
                  <span className="admin-billing-count-tag">돋보기 {product.magnifierCount}회</span>
                )}
                <strong className="admin-billing-product-price">{product.formattedPrice}</strong>
              </div>
            </div>
          ))}
        </div>
      )}

      {lastResult && (
        <div className={`admin-intent-result is-${lastResult.tone}`} role="status">
          <div className="admin-intent-result-meta">
            <strong>{lastResult.endpoint}</strong>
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
                <span>응답 원본 JSON {rawOpen ? "접기" : "보기"}</span>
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
