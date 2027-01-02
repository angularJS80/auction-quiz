import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Clock,
  Infinity as InfinityIcon,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { useAndroidBilling } from "../hooks/useAndroidBilling";
import {
  resolveQuotaLogsWithCatalog,
  useIapQuota,
  type ParsedIapQuota,
} from "../hooks/useIapQuota";
import { formatSubscriptionStatusLabel } from "../utils/iapPurchase";
import { MagnifierStatusIcon } from "./MagnifierStatusIcon";

type DrawerProductUsageSectionProps = {
  accessToken?: string;
  drawerOpen: boolean;
  onOpenStore: (targetSku?: string) => void;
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

function resolveSkuForQuotaKey(quotaKey?: string): string {
  const normalized = (quotaKey || "").trim().toLowerCase();
  if (!normalized || normalized === "magnifier" || normalized === "glossary" || normalized === "default") {
    return "quiz_magnifier";
  }
  return normalized;
}

export function DrawerProductUsageSection({
  accessToken,
  drawerOpen,
  onOpenStore,
}: DrawerProductUsageSectionProps) {
  const {
    quota,
    detail,
    loading,
    detailLoading,
    error,
    refreshDetailed,
  } = useIapQuota(accessToken);

  const {
    bridgeAvailable,
    products: nativeProducts,
    queryProductDetails,
    openPlayStoreSubscriptions,
    refreshBillingStatus,
  } = useAndroidBilling();

  const [sectionOpen, setSectionOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);

  // Keep summary badge fresh whenever drawer opens.
  useEffect(() => {
    if (!drawerOpen) return;
    if (accessToken) {
      void refreshDetailed({ includeLogs: logsOpen });
    } else {
      void refreshDetailed({ includeLogs: false });
    }
  }, [accessToken, drawerOpen, logsOpen, refreshDetailed]);

  useEffect(() => {
    if (!drawerOpen || (!sectionOpen && !logsOpen)) return;
    const status = refreshBillingStatus();
    if (status.available && nativeProducts.length === 0) {
      queryProductDetails();
    }
  }, [drawerOpen, logsOpen, nativeProducts.length, queryProductDetails, refreshBillingStatus, sectionOpen]);

  const quotasToDisplay: ParsedIapQuota[] = useMemo(() => {
    if (detail?.quotas && detail.quotas.length > 0) return detail.quotas;
    if (quota) return [quota];
    return [];
  }, [detail?.quotas, quota]);

  const primaryQuota = quotasToDisplay[0] ?? quota;
  const isPrimaryAvailable = Boolean(
    primaryQuota?.unlimited || (primaryQuota?.remaining !== null && (primaryQuota?.remaining ?? 0) > 0),
  );

  const badgeInfo = useMemo(() => {
    if ((loading || detailLoading) && !primaryQuota) {
      return { label: "조회 중...", tone: "" as const };
    }
    if (primaryQuota?.isSubscribed) {
      return {
        label: primaryQuota.willCancelAtExpiry ? "해지 예정 · 무제한" : "구독 무제한",
        tone: "is-ready" as const,
      };
    }
    if (primaryQuota?.unlimited) {
      return { label: "무제한", tone: "is-ready" as const };
    }
    if (primaryQuota && primaryQuota.remaining !== null) {
      return {
        label: `${primaryQuota.remaining.toLocaleString("ko-KR")}회`,
        tone: primaryQuota.remaining > 0 ? ("is-ready" as const) : ("is-pending" as const),
      };
    }
    if (!accessToken) {
      return {
        label: "로그인 필요",
        tone: "" as const,
      };
    }
    return { label: "확인하기", tone: "" as const };
  }, [accessToken, detailLoading, loading, primaryQuota]);

  const subscriptionStatusLabel = useMemo(
    () =>
      primaryQuota
        ? formatSubscriptionStatusLabel(
            primaryQuota.subscriptionStatus,
            primaryQuota.willCancelAtExpiry,
          )
        : "",
    [primaryQuota],
  );
  const subscriptionExpiryText = useMemo(() => {
    const raw =
      primaryQuota?.unlimitedUntil ??
      primaryQuota?.subscription?.expiryTime ??
      primaryQuota?.subscription?.expiry_time;
    return raw ? formatShortDateTime(raw) : "";
  }, [primaryQuota]);

  const logs = useMemo(() => {
    const rawLogs = detail?.logs ?? [];
    if (rawLogs.length === 0) return rawLogs;
    return resolveQuotaLogsWithCatalog(
      rawLogs,
      detail?.products ?? [],
      detail?.rules ?? [],
      detail?.purchases ?? [],
      nativeProducts,
    );
  }, [detail?.logs, detail?.products, detail?.purchases, detail?.rules, nativeProducts]);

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
        <h3>보유 아이템</h3>
        <span className="drawer-collapse-right">
          <span className={`drawer-collapse-value drawer-usage-pill ${badgeInfo.tone}`}>
            {primaryQuota?.unlimited ? (
              <InfinityIcon size={11} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <MagnifierStatusIcon
                available={isPrimaryAvailable}
                size={12}
                className="drawer-usage-header-icon"
                aria-hidden="true"
              />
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
              isPrimaryAvailable ? " is-active" : ""
            }`}
          >
            {quotasToDisplay.length > 0 ? (
              quotasToDisplay.map((area, index) => {
                const isAvailable = Boolean(
                  area.unlimited || (area.remaining !== null && area.remaining > 0),
                );
                return (
                  <div
                    key={area.quotaKey || index}
                    className={`drawer-usage-area${index > 0 ? " is-bordered" : ""}`}
                  >
                    <div className="drawer-usage-area-head">
                      <div className="drawer-usage-area-title">
                        <MagnifierStatusIcon
                          available={isAvailable}
                          size={18}
                          className="drawer-usage-state-icon"
                          aria-label={isAvailable ? "이용 가능" : "소진됨"}
                        />
                        <span className="drawer-usage-area-name">
                          {resolveQuotaAreaLabel(area.quotaKey)}
                        </span>
                        <span className={`drawer-usage-count-badge${isAvailable ? " is-ok" : " is-bad"}`}>
                          {area.isSubscribed
                            ? "무제한 (차감 면제)"
                            : area.unlimited
                              ? "무제한"
                              : area.remaining !== null
                                ? `${area.remaining.toLocaleString("ko-KR")}회`
                                : "-"}
                        </span>
                        {accessToken && (
                          <button
                            type="button"
                            className="drawer-usage-inline-charge-btn"
                            onClick={() => onOpenStore(resolveSkuForQuotaKey(area.quotaKey))}
                            aria-label="충전"
                          >
                            충전
                          </button>
                        )}
                      </div>
                      {index === 0 && (
                        <button
                          type="button"
                          className="drawer-notif-settings-btn drawer-usage-refresh-btn"
                          disabled={detailLoading}
                          onClick={() => void refreshDetailed({ includeLogs: true })}
                          title="보유 아이템 새로고침"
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
                    {index === 0 && subscriptionStatusLabel && (
                      <div className="drawer-usage-product-meta">
                        <span className="drawer-usage-empty-hint">
                          {subscriptionStatusLabel}
                          {subscriptionExpiryText ? ` · 만료 ${subscriptionExpiryText}` : ""}
                          {area.isSubscribed ? " · 횟수 차감 면제" : ""}
                        </span>
                        {bridgeAvailable && (
                          <button
                            type="button"
                            className="drawer-usage-inline-charge-btn"
                            onClick={() =>
                              openPlayStoreSubscriptions(
                                primaryQuota?.subscription?.sku ||
                                  primaryQuota?.subscription?.productId ||
                                  "quiz_item_pass",
                              )
                            }
                          >
                            구독 관리
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="drawer-usage-area">
                <div className="drawer-usage-area-head">
                  <div className="drawer-usage-area-title">
                    <MagnifierStatusIcon
                      available={false}
                      size={18}
                      className="drawer-usage-state-icon"
                      aria-label="소진됨"
                    />
                    <span className="drawer-usage-area-name">용어 돋보기</span>
                    <span className="drawer-usage-count-badge is-bad">0회</span>
                    {accessToken && (
                      <button
                        type="button"
                        className="drawer-usage-inline-charge-btn"
                        onClick={() => onOpenStore("quiz_magnifier")}
                        aria-label="충전"
                      >
                        충전
                      </button>
                    )}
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
                    : "로그인 후 개인 보유 아이템 현황을 확인할 수 있습니다."}
                </p>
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
                              {entry.reason || "이용 기록"}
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
    </section>
  );
}
