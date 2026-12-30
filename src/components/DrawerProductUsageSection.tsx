import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Clock,
  CreditCard,
  Infinity as InfinityIcon,
  LoaderCircle,
  PackageCheck,
  RefreshCw,
  Search,
} from "lucide-react";
import type { PublicIapProduct, PublicIapRuleItem } from "../api";
import { useIapQuota, type ParsedIapQuota } from "../hooks/useIapQuota";
import { parseMagnifierCountFromProductId } from "../hooks/useAndroidBilling";
import { MagnifierPurchaseSheet } from "./MagnifierPurchaseSheet";

type DrawerProductUsageSectionProps = {
  accessToken?: string;
  drawerOpen: boolean;
};

type DisplayCatalogEntry = {
  id: string;
  title: string;
  subtitle?: string;
  limitLabel: string;
  priceLabel?: string;
  isUnlimited?: boolean;
};

function formatShortDateTime(raw: string | null | undefined): string {
  if (!raw) return "-";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${month}.${day} ${hour}:${minute}`;
}

function resolveQuotaAreaLabel(quotaKey: string): string {
  const normalized = quotaKey.trim().toLowerCase();
  if (!normalized || normalized === "default" || normalized === "magnifier" || normalized === "glossary") {
    return "용어 돋보기";
  }
  if (normalized === "ai" || normalized === "study") {
    return "학습 해설";
  }
  return quotaKey;
}

function formatRuleGrantLabel(rule: PublicIapRuleItem): string {
  if (rule.label && rule.label.trim()) return rule.label.trim();
  if (rule.grantType === "unlimited_forever") return "영구 무제한";
  if (rule.grantType === "unlimited_days") {
    const days = rule.unlimitedDays ?? 0;
    return days > 0 ? `무제한 ${days}일` : "기간 무제한";
  }
  const count = rule.limitCount ?? rule.grantCount;
  if (typeof count === "number" && count > 0) return `${count}회 이용`;
  if (rule.isUnlimited) return "무제한";
  return "이용권";
}

function readProductUsageLimitLabel(
  product: PublicIapProduct,
  rulesBySku: Map<string, PublicIapRuleItem>,
): string | null {
  if (typeof product.usageLimit === "number" && product.usageLimit > 0) {
    return `${product.usageLimit}회 이용`;
  }
  if (product.usageLimit && typeof product.usageLimit === "object") {
    const rec = product.usageLimit as Record<string, unknown>;
    if (typeof rec.label === "string" && rec.label.trim()) return rec.label.trim();
    const limitCount = typeof rec.limitCount === "number" ? rec.limitCount : typeof rec.count === "number" ? rec.count : null;
    if (limitCount && limitCount > 0) return `${limitCount}회 이용`;
    if (rec.isUnlimited === true) return "무제한";
  }
  if (product.grantRule && typeof product.grantRule === "object") {
    const rec = product.grantRule as Record<string, unknown>;
    if (typeof rec.label === "string" && rec.label.trim()) return rec.label.trim();
    if (rec.grantType === "unlimited_forever") return "영구 무제한";
    if (rec.grantType === "unlimited_days" && typeof rec.unlimitedDays === "number") {
      return `무제한 ${rec.unlimitedDays}일`;
    }
    const count = typeof rec.grantCount === "number" ? rec.grantCount : typeof rec.limitCount === "number" ? rec.limitCount : null;
    if (count && count > 0) return `${count}회 이용`;
  }
  const matchedRule = rulesBySku.get(product.sku);
  if (matchedRule) return formatRuleGrantLabel(matchedRule);
  return null;
}

function buildCatalogEntries(
  products: PublicIapProduct[],
  rules: PublicIapRuleItem[],
): DisplayCatalogEntry[] {
  const entries: DisplayCatalogEntry[] = [];
  const coveredKeys = new Set<string>();
  const rulesBySku = new Map<string, PublicIapRuleItem>();
  for (const rule of rules) {
    if (rule.sku) {
      rulesBySku.set(rule.sku, rule);
      rulesBySku.set(rule.sku.replace(/-/g, "_"), rule);
    }
  }

  for (const product of products) {
    const opts = Array.isArray(product.purchaseOptions)
      ? product.purchaseOptions.filter((opt) => {
          const state = String(opt.state ?? opt.status ?? "").trim().toUpperCase();
          return !state || state === "ACTIVE";
        })
      : [];

    if (opts.length > 0) {
      for (const opt of opts) {
        const optId = opt.purchaseOptionId || opt.purchase_option_id || opt.offerId || "";
        const normalizedKey = optId.replace(/-/g, "_");
        const matchedRule =
          (optId ? rulesBySku.get(optId) ?? rulesBySku.get(normalizedKey) : undefined) ??
          rulesBySku.get(product.sku);

        const countHint =
          matchedRule?.limitCount ??
          matchedRule?.grantCount ??
          parseMagnifierCountFromProductId(optId) ??
          parseMagnifierCountFromProductId(optId.replace(/-/g, "_"));

        const limitLabel = matchedRule
          ? formatRuleGrantLabel(matchedRule)
          : countHint
            ? `${countHint}회 이용`
            : "이용권";

        if (optId) {
          coveredKeys.add(optId);
          coveredKeys.add(normalizedKey);
        }

        entries.push({
          id: `${product.sku}:${optId || entries.length}`,
          title:
            opt.title ||
            opt.name ||
            opt.label ||
            (countHint ? `${product.title || "돋보기"} ${countHint}회` : product.title || product.sku),
          subtitle: optId || product.sku,
          limitLabel,
          priceLabel: opt.formattedPrice || opt.formatted_price || product.formattedPrice || undefined,
          isUnlimited: Boolean(matchedRule?.isUnlimited),
        });
      }
      coveredKeys.add(product.sku);
    } else {
      const limitLabel = readProductUsageLimitLabel(product, rulesBySku);
      const isSub = product.productType === "subscription";
      coveredKeys.add(product.sku);
      entries.push({
        id: product.sku,
        title: product.title || product.sku,
        subtitle: product.sku,
        limitLabel: limitLabel ?? (isSub ? "구독 무제한" : "이용권"),
        priceLabel:
          product.formattedPrice && product.formattedPrice !== "₩0"
            ? product.formattedPrice
            : undefined,
        isUnlimited: isSub || Boolean(rulesBySku.get(product.sku)?.isUnlimited),
      });
    }
  }

  for (const rule of rules) {
    const normalized = rule.sku.replace(/-/g, "_");
    if (coveredKeys.has(rule.sku) || coveredKeys.has(normalized)) continue;
    entries.push({
      id: `rule:${rule.sku}`,
      title: rule.title && rule.title !== rule.sku ? rule.title : rule.sku,
      subtitle: rule.sku,
      limitLabel: formatRuleGrantLabel(rule),
      priceLabel: rule.formattedPrice || undefined,
      isUnlimited: Boolean(rule.isUnlimited || rule.grantType?.startsWith("unlimited")),
    });
  }

  return entries;
}

export function DrawerProductUsageSection({
  accessToken,
  drawerOpen,
}: DrawerProductUsageSectionProps) {
  const {
    quota,
    detail,
    loading,
    detailLoading,
    error,
    refresh,
    refreshDetailed,
    grant,
  } = useIapQuota(accessToken);

  const [sectionOpen, setSectionOpen] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [storeOpen, setStoreOpen] = useState(false);

  // Keep summary badge fresh whenever drawer opens.
  useEffect(() => {
    if (!drawerOpen) return;
    if (accessToken) {
      void refreshDetailed({ includeLogs: logsOpen });
    } else {
      void refreshDetailed({ includeLogs: false });
    }
  }, [accessToken, drawerOpen, logsOpen, refreshDetailed]);

  const quotasToDisplay: ParsedIapQuota[] = useMemo(() => {
    if (detail?.quotas && detail.quotas.length > 0) return detail.quotas;
    if (quota) return [quota];
    return [];
  }, [detail?.quotas, quota]);

  const catalogEntries = useMemo(
    () => buildCatalogEntries(detail?.products ?? [], detail?.rules ?? []),
    [detail?.products, detail?.rules],
  );

  const primaryQuota = quotasToDisplay[0] ?? quota;
  const fallbackInitialLimit = detail?.initialLimitCount ?? primaryQuota?.initialLimitCount ?? null;

  const badgeInfo = useMemo(() => {
    if ((loading || detailLoading) && !primaryQuota && fallbackInitialLimit === null) {
      return { label: "조회 중...", tone: "" as const };
    }
    if (primaryQuota?.unlimited) {
      return { label: "무제한 이용 중", tone: "is-ready" as const };
    }
    if (primaryQuota && primaryQuota.remaining !== null) {
      return {
        label: `돋보기 ${primaryQuota.remaining.toLocaleString("ko-KR")}회`,
        tone: primaryQuota.remaining > 0 ? ("is-ready" as const) : ("is-pending" as const),
      };
    }
    if (!accessToken) {
      return {
        label: fallbackInitialLimit !== null ? `기본 ${fallbackInitialLimit}회` : "로그인 필요",
        tone: "" as const,
      };
    }
    return { label: "확인하기", tone: "" as const };
  }, [accessToken, detailLoading, fallbackInitialLimit, loading, primaryQuota]);

  const logs = detail?.logs ?? [];

  return (
    <section>
      <button
        type="button"
        className={`drawer-collapse-trigger${sectionOpen ? " is-open" : ""}`}
        aria-expanded={sectionOpen}
        onClick={() => {
          const next = !sectionOpen;
          setSectionOpen(next);
          if (next) {
            void refreshDetailed({ includeLogs: true });
          }
        }}
      >
        <h3>돋보기 이용현황 및 상품 구매</h3>
        <span className="drawer-collapse-right">
          <span className={`drawer-collapse-value drawer-usage-pill ${badgeInfo.tone}`}>
            {primaryQuota?.unlimited ? (
              <InfinityIcon size={11} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <Search size={10} strokeWidth={2.5} aria-hidden="true" />
            )}
            <span>{badgeInfo.label}</span>
          </span>
          <ChevronDown size={15} className="drawer-collapse-chevron" aria-hidden="true" />
        </span>
      </button>

      {sectionOpen && (
        <div className="drawer-collapse-body">
          <div
            className={`drawer-notif-box drawer-usage-box${
              primaryQuota?.unlimited || (primaryQuota?.remaining ?? 0) > 0 ? " is-active" : ""
            }`}
          >
            {quotasToDisplay.length > 0 ? (
              quotasToDisplay.map((area, index) => {
                const areaInitial = area.initialLimitCount ?? fallbackInitialLimit;
                const isActive = area.unlimited || (area.remaining ?? 0) > 0;
                return (
                  <div
                    key={area.quotaKey || index}
                    className={`drawer-usage-area${index > 0 ? " is-bordered" : ""}`}
                  >
                    <div className="drawer-usage-area-head">
                      <div className="drawer-usage-area-title">
                        <Search size={14} aria-hidden="true" />
                        <span>{resolveQuotaAreaLabel(area.quotaKey)}</span>
                        <span className={`drawer-fcm-status${isActive ? " is-ready" : " is-pending"}`}>
                          {area.unlimited
                            ? "무제한"
                            : (area.remaining ?? 0) > 0
                              ? "이용 가능"
                              : "소진됨"}
                        </span>
                      </div>
                      {index === 0 && (
                        <button
                          type="button"
                          className="drawer-notif-settings-btn drawer-usage-refresh-btn"
                          disabled={detailLoading}
                          onClick={() => void refreshDetailed({ includeLogs: true })}
                          title="상품 이용현황 새로고침"
                        >
                          {detailLoading ? (
                            <LoaderCircle size={11} className="spin" aria-hidden="true" />
                          ) : (
                            <RefreshCw size={11} aria-hidden="true" />
                          )}
                          <span>새로고침</span>
                        </button>
                      )}
                    </div>

                    <div className="drawer-usage-stats">
                      <div className="drawer-usage-stat">
                        <span>잔여 횟수</span>
                        <strong>
                          {area.unlimited
                            ? "무제한"
                            : area.remaining !== null
                              ? `${area.remaining.toLocaleString("ko-KR")}회`
                              : "-"}
                        </strong>
                      </div>
                      <div className="drawer-usage-stat">
                        <span>기본 무료</span>
                        <strong>
                          {areaInitial !== null ? `${areaInitial.toLocaleString("ko-KR")}회` : "-"}
                        </strong>
                      </div>
                      <div className="drawer-usage-stat">
                        <span>
                          {area.unlimited && area.unlimitedUntil
                            ? "만료 일시"
                            : area.usedCount !== null && area.usedCount !== undefined
                              ? "누적 사용"
                              : area.totalGranted !== null && area.totalGranted !== undefined
                                ? "누적 지급"
                                : "상태"}
                        </span>
                        <strong>
                          {area.unlimited && area.unlimitedUntil
                            ? formatShortDateTime(area.unlimitedUntil)
                            : area.usedCount !== null && area.usedCount !== undefined
                              ? `${area.usedCount.toLocaleString("ko-KR")}회`
                              : area.totalGranted !== null && area.totalGranted !== undefined
                                ? `+${area.totalGranted.toLocaleString("ko-KR")}회`
                                : area.unlimited
                                  ? "활성"
                                  : "정상"}
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="drawer-usage-area">
                <div className="drawer-usage-area-head">
                  <div className="drawer-usage-area-title">
                    <Search size={14} aria-hidden="true" />
                    <span>용어 돋보기</span>
                  </div>
                  <button
                    type="button"
                    className="drawer-notif-settings-btn drawer-usage-refresh-btn"
                    disabled={detailLoading}
                    onClick={() => void refreshDetailed({ includeLogs: logsOpen })}
                  >
                    {detailLoading ? (
                      <LoaderCircle size={11} className="spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw size={11} aria-hidden="true" />
                    )}
                    <span>새로고침</span>
                  </button>
                </div>
                <p className="drawer-usage-empty-hint">
                  {accessToken
                    ? "잔여 이용 횟수 정보를 불러오는 중입니다."
                    : `로그인 후 개인 이용현황을 조회할 수 있습니다.${
                        fallbackInitialLimit !== null
                          ? ` (신규 기본 ${fallbackInitialLimit}회 무료 제공)`
                          : ""
                      }`}
                </p>
              </div>
            )}

            {accessToken && (
              <div className="drawer-usage-cta-row">
                <button
                  type="button"
                  className="drawer-usage-store-btn"
                  onClick={() => setStoreOpen(true)}
                >
                  <CreditCard size={13} aria-hidden="true" />
                  <span>돋보기 충전 · 상품 구매</span>
                </button>
              </div>
            )}

            <button
              type="button"
              className={`drawer-admin-ad-types-toggle${productsOpen ? " is-open" : ""}`}
              aria-expanded={productsOpen}
              onClick={() => setProductsOpen((current) => !current)}
            >
              <span>상품별 제한 횟수 · 혜택 ({catalogEntries.length})</span>
              <ChevronDown size={14} className="drawer-collapse-chevron" aria-hidden="true" />
            </button>

            {productsOpen && (
              <div className="drawer-usage-subpanel" role="list" aria-label="구매 가능 상품 및 제한 횟수">
                {catalogEntries.length > 0 ? (
                  catalogEntries.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="drawer-usage-product-row drawer-usage-product-action-btn"
                      onClick={() => setStoreOpen(true)}
                    >
                      <div className="drawer-usage-product-copy">
                        <span className="drawer-usage-product-name">
                          <PackageCheck size={12} aria-hidden="true" />
                          <span>{item.title}</span>
                        </span>
                        {item.subtitle && (
                          <span className="drawer-usage-product-sku">{item.subtitle}</span>
                        )}
                      </div>
                      <div className="drawer-usage-product-meta">
                        <span className={`drawer-fcm-status${item.isUnlimited ? " is-ready" : " is-pending"}`}>
                          {item.limitLabel}
                        </span>
                        {item.priceLabel && (
                          <span className="drawer-usage-product-price">{item.priceLabel}</span>
                        )}
                      </div>
                    </button>
                  ))
                ) : (
                  <p className="drawer-usage-empty-sub">등록된 이용상품 정보가 없습니다.</p>
                )}
                {fallbackInitialLimit !== null && (
                  <p className="drawer-usage-footnote">
                    신규 계정은 최초 {fallbackInitialLimit.toLocaleString("ko-KR")}회 무료 돋보기 이용이 기본 제공됩니다.
                  </p>
                )}
              </div>
            )}

            {accessToken && (
              <>
                <button
                  type="button"
                  className={`drawer-admin-ad-types-toggle${logsOpen ? " is-open" : ""}`}
                  aria-expanded={logsOpen}
                  onClick={() => {
                    const next = !logsOpen;
                    setLogsOpen(next);
                    if (next) {
                      void refreshDetailed({ includeLogs: true });
                    }
                  }}
                >
                  <span>최근 이용 · 충전 내역 ({logs.length})</span>
                  <ChevronDown size={14} className="drawer-collapse-chevron" aria-hidden="true" />
                </button>

                {logsOpen && (
                  <div className="drawer-usage-subpanel" role="list" aria-label="최근 이용 및 충전 내역">
                    {detailLoading && logs.length === 0 ? (
                      <p className="drawer-usage-empty-sub">내역을 불러오는 중...</p>
                    ) : logs.length > 0 ? (
                      logs.map((entry) => (
                        <div key={entry.id} className="drawer-usage-log-row" role="listitem">
                          <div className="drawer-usage-log-left">
                            <span
                              className={`drawer-fcm-status${
                                entry.action === "grant" || entry.action === "initial"
                                  ? " is-ready"
                                  : entry.action === "consume"
                                    ? " is-pending"
                                    : ""
                              }`}
                            >
                              {entry.actionLabel}
                            </span>
                            <span className="drawer-usage-log-desc">
                              {entry.reason || entry.sku || "이용 기록"}
                            </span>
                          </div>
                          <div className="drawer-usage-log-right">
                            {entry.delta !== null && (
                              <strong className={entry.delta >= 0 ? "is-plus" : "is-minus"}>
                                {entry.delta >= 0 ? `+${entry.delta}회` : `${entry.delta}회`}
                              </strong>
                            )}
                            {entry.createdAt && (
                              <span className="drawer-usage-log-time">
                                <Clock size={10} aria-hidden="true" />
                                {formatShortDateTime(entry.createdAt)}
                              </span>
                            )}
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="drawer-usage-empty-sub">아직 이용·충전 내역이 없습니다.</p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {error && <p className="drawer-fcm-feedback is-err">{error}</p>}
        </div>
      )}

      <MagnifierPurchaseSheet
        open={storeOpen}
        onClose={() => {
          setStoreOpen(false);
          void refreshDetailed({ includeLogs: logsOpen });
        }}
        accessToken={accessToken}
        quota={quota}
        quotaLoading={loading}
        onRefreshQuota={refresh}
        onGrantQuota={async (payload) => {
          const result = await grant(payload);
          void refreshDetailed({ includeLogs: true });
          return result;
        }}
      />
    </section>
  );
}
