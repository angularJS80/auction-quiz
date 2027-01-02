import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  LoaderCircle,
  ReceiptText,
  RefreshCw,
  X,
} from "lucide-react";
import {
  acknowledgeIapPurchase,
  ApiError,
  consumeIapPurchase,
  getIapPurchases,
  getPublicIapProducts,
  getIapSubscriptions,
  refundIapPurchase,
  syncIapSubscriptions,
  verifyUnconsumedIapPurchases,
  type IapQuotaGrantRequest,
  type IapQuotaGrantResponse,
  type IapUnconsumedPurchaseItem,
  type IapUnconsumedSummary,
  type PublicIapProduct,
} from "../api";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { syncBillingAccessToken, useAndroidBilling } from "../hooks/useAndroidBilling";
import { fetchAndBroadcastQuota } from "../hooks/useIapQuota";
import {
  extractUnconsumedItems,
  extractVerifiedReceipt,
  formatSubscriptionStatusLabel,
  getPlayFinalizeState,
  isExplicitlyUnacknowledged,
  isRtdnSourced,
  isSameIapKey,
  isStateAcknowledged,
  isStateCanceled,
  isStateConsumed,
  mergeCatalogWithNativeProducts,
  safeStringify,
  toOwnedVerifyData,
  type OwnedVerifyData,
} from "../utils/iapPurchase";

type PurchaseHistorySheetProps = {
  open: boolean;
  onClose: () => void;
  accessToken?: string;
  onGrantQuota: (payload: IapQuotaGrantRequest) => Promise<IapQuotaGrantResponse>;
  onPendingCountChange?: (count: number) => void;
};

type VerifyState = {
  loading: boolean;
  data?: OwnedVerifyData;
  error?: string;
};

type FeedbackState = {
  tone: "info" | "ok" | "warn" | "err";
  title: string;
  message: string;
  rawPayload?: string;
};

const SHOW_PURCHASE_HISTORY_DEBUG_JSON = false;

function sanitizeHistoryErrorText(raw: string | null | undefined, fallback: string): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return fallback;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return fallback;
  return trimmed;
}

type PurchaseRow = {
  key: string;
  purchaseToken?: string;
  sku?: string;
  productType?: "inapp" | "subscription";
  orderId?: string;
  isAcknowledged?: boolean;
  isExplicitUnacked?: boolean;
  acknowledgementStatus?: string | null;
  isConsumed?: boolean;
  isCanceled?: boolean;
  needsRetry?: boolean;
  playFinalizeStatus?: string | null;
  playFinalizeError?: string | null;
  retryCount?: number;
  ledgerStatus?: string | null;
  timestamp?: string | null;
  source: "android" | "server" | "both";
  serverItem?: IapUnconsumedPurchaseItem;
  raw: unknown;
};

function formatDateTime(raw: string | null | undefined): string {
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PurchaseHistorySheet({
  open,
  onClose,
  accessToken,
  onGrantQuota,
  onPendingCountChange,
}: PurchaseHistorySheetProps) {
  const {
    bridgeAvailable,
    products: nativeProducts,
    ownedPurchases,
    queryingOwned,
    lastOwnedPurchasesEvent,
    lastConsumeEvent,
    queryProductDetails,
    queryOwnedPurchases,
    consumePurchaseToken,
    acknowledgePurchaseToken,
    openPlayStoreSubscriptions,
    openPlayStoreOrderHistory,
    openPlayStorePaymentMethods,
    getCachedPurchases,
    refreshBillingStatus,
  } = useAndroidBilling();

  const [tab, setTab] = useState<"pending" | "all">("all");
  const [products, setProducts] = useState<PublicIapProduct[]>([]);
  const mergedProducts = useMemo(
    () => mergeCatalogWithNativeProducts(products, nativeProducts),
    [nativeProducts, products],
  );
  const [serverItems, setServerItems] = useState<IapUnconsumedPurchaseItem[]>([]);
  const [serverSummary, setServerSummary] = useState<IapUnconsumedSummary | null>(null);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [verifyMap, setVerifyMap] = useState<Record<string, VerifyState>>({});
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [rawOpen, setRawOpen] = useState(false);
  const [confirmedVersion, setConfirmedVersion] = useState(0);

  const consumedTokensRef = useRef<Set<string>>(new Set());
  const ackedTokensRef = useRef<Set<string>>(new Set());
  const verifiedStartedRef = useRef<Set<string>>(new Set());
  const processedOwnedSeqRef = useRef<number>(0);
  const manualCacheQueryRef = useRef<boolean>(false);
  const processedConsumeSeqRef = useRef<number>(0);
  const batchRunningRef = useRef<boolean>(false);
  const lastSubSyncSigRef = useRef<string>("");

  useBackAction(120, open, () => {
    onClose();
    return true;
  });

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  const loadHistory = useCallback(
    async (_includeConsumed = true, options?: { offset?: number; append?: boolean }) => {
      if (!accessToken) {
        setServerItems([]);
        setServerTotal(null);
        setError("결제 내역을 조회하려면 로그인이 필요합니다.");
        return;
      }
      const offset = options?.offset ?? 0;
      const append = options?.append ?? false;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError("");
      }
      try {
        const res = await getIapPurchases(accessToken, {
          status: "all",
          productType: "all",
          includeToken: true,
          limit: 100,
          offset,
        });
        const items = extractUnconsumedItems(res);
        setServerItems((prev) => (append ? [...prev, ...items] : items));
        setServerSummary(res.summary ?? null);
        const total =
          typeof res.total === "number"
            ? res.total
            : typeof res.summary?.total === "number"
              ? res.summary.total
              : null;
        setServerTotal(total);
        setHistoryLoaded(true);
        setVerifyMap((prev) => {
          const next = append ? { ...prev } : {};
          for (const item of items) {
            const token = typeof item.purchaseToken === "string" ? item.purchaseToken.trim() : "";
            if (!token) continue;
            const ledgerStatus = String(item.status ?? item.ledgerStatus ?? "").trim().toLowerCase();
            const isGranted =
              typeof item.alreadyGranted === "boolean"
                ? item.alreadyGranted
                : typeof item.alreadyProcessed === "boolean"
                  ? item.alreadyProcessed
                  : ledgerStatus === "completed";
            next[token] = {
              loading: false,
              data: toOwnedVerifyData({
                ...item,
                alreadyGranted: isGranted,
              }),
            };
          }
          return next;
        });
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "결제 내역을 불러오지 못했습니다.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    if (!open) {
      verifiedStartedRef.current.clear();
      setHistoryLoaded(false);
      setVerifyMap({});
      setFeedback(null);
      setRawOpen(false);
      return;
    }
    setTab("all");
    if (accessToken) {
      syncBillingAccessToken(accessToken);
    }
    const status = refreshBillingStatus();
    if (status.available && nativeProducts.length === 0) {
      queryProductDetails();
    }
    void getPublicIapProducts()
      .then((res) => {
        setProducts(Array.isArray(res.products) ? res.products : []);
      })
      .catch(() => {
        // Non-fatal: generic fallback labels remain visible.
      });
    void loadHistory(true, { offset: 0, append: false });
  }, [accessToken, loadHistory, nativeProducts.length, open, queryProductDetails, refreshBillingStatus]);

  // Startup purchases sync (startup_sync)
  useEffect(() => {
    if (!open || !accessToken) return;
    const snapshot = window.__AUCTION_QUIZ_BILLING__?.lastPurchasesSync;
    const cached = getCachedPurchases();
    const startupPurchases =
      snapshot?.success && Array.isArray(snapshot.purchases)
        ? snapshot.purchases
        : cached;
    if (startupPurchases.length > 0) {
      void verifyUnconsumedIapPurchases(accessToken, {
        purchases: startupPurchases
          .map((item) => {
            const obj = item as Record<string, unknown>;
            const token = String(obj.purchaseToken ?? obj.token ?? "").trim();
            return {
              purchaseToken: token,
              sku: String(obj.sku ?? obj.productId ?? "").trim() || undefined,
              productType: String(obj.productType ?? "auto").toLowerCase() as "inapp" | "subscription" | "auto",
            };
          })
          .filter((p) => Boolean(p.purchaseToken)),
        productType: "auto",
        includeConsumed: true,
        includeRule: true,
      })
        .then(() => {
          void loadHistory(true, { offset: 0, append: false });
        })
        .catch(() => {});
    }

    const handleStartupEvent = (event: Event) => {
      const detail = (
        event as CustomEvent<{ success: boolean; purchases: unknown[]; reason: string }>
      ).detail;
      if (detail?.success && Array.isArray(detail.purchases) && accessToken) {
        void verifyUnconsumedIapPurchases(accessToken, {
          purchases: detail.purchases
            .map((item) => {
              const obj = item as Record<string, unknown>;
              const token = String(obj.purchaseToken ?? obj.token ?? "").trim();
              return {
                purchaseToken: token,
                sku: String(obj.sku ?? obj.productId ?? "").trim() || undefined,
                productType: String(obj.productType ?? "auto").toLowerCase() as "inapp" | "subscription" | "auto",
              };
            })
            .filter((p) => Boolean(p.purchaseToken)),
          productType: "auto",
          includeConsumed: true,
          includeRule: true,
        })
          .then(() => {
            void loadHistory(true, { offset: 0, append: false });
          })
          .catch(() => {});
      }
    };
    window.addEventListener("auction-quiz-billing-purchases", handleStartupEvent);
    return () => {
      window.removeEventListener("auction-quiz-billing-purchases", handleStartupEvent);
    };
  }, [accessToken, getCachedPurchases, loadHistory, open]);

  // Subscription state reconciliation sync with backend (/api/iap/subscriptions/sync)
  useEffect(() => {
    if (!open || !accessToken || !bridgeAvailable) return;
    const hasAuthoritativeDeviceList =
      ownedPurchases.length > 0 ||
      Boolean(lastOwnedPurchasesEvent?.success) ||
      Boolean(window.__AUCTION_QUIZ_BILLING__?.lastPurchasesSync?.success);
    if (!hasAuthoritativeDeviceList) return;

    const subPurchases = ownedPurchases.filter(
      (item) =>
        item.productType === "subscription" ||
        item.raw?.productType === "subscription" ||
        typeof item.autoRenewing === "boolean" ||
        isSameIapKey(item.sku, "quiz_item_pass"),
    );
    const sig = subPurchases
      .map((p) => `${p.purchaseToken}:${p.orderId ?? ""}:${String(p.autoRenewing)}:${p.expiryTime ?? ""}`)
      .sort()
      .join("|");
    if (lastSubSyncSigRef.current === `${accessToken.slice(-12)}:${sig}`) return;

    let cancelled = false;
    void getIapSubscriptions(accessToken)
      .then(async (res) => {
        if (cancelled) return;
        const backendSubs = res.subscriptions ?? (res.subscription ? [res.subscription] : []);
        const activeBackend = backendSubs.filter((s) => {
          const st = String(s.subscriptionStatus ?? s.status ?? "").trim().toLowerCase();
          return s.purchaseToken && st !== "expired" && st !== "none" && st !== "on_hold" && st !== "paused";
        });
        const backendByToken = new Map(
          activeBackend.filter((s) => s.purchaseToken).map((s) => [s.purchaseToken!, s]),
        );

        let needsSync =
          subPurchases.length === 0
            ? Boolean(res.isSubscribed) || activeBackend.length > 0
            : subPurchases.length !== activeBackend.length;

        if (!needsSync && subPurchases.length > 0) {
          for (const p of subPurchases) {
            const back = backendByToken.get(p.purchaseToken);
            if (!back) {
              needsSync = true;
              break;
            }
            if (p.orderId && back.orderId && p.orderId !== back.orderId) {
              needsSync = true;
              break;
            }
            const backRenew =
              typeof back.autoRenewEnabled === "boolean"
                ? back.autoRenewEnabled
                : typeof back.autoRenewing === "boolean"
                  ? back.autoRenewing
                  : undefined;
            if (
              typeof p.autoRenewing === "boolean" &&
              typeof backRenew === "boolean" &&
              p.autoRenewing !== backRenew
            ) {
              needsSync = true;
              break;
            }
          }
        }

        lastSubSyncSigRef.current = `${accessToken.slice(-12)}:${sig}`;
        if (needsSync) {
          await syncIapSubscriptions(
            accessToken,
            subPurchases.length > 0
              ? {
                  purchases: subPurchases.map((p) => ({
                    purchaseToken: p.purchaseToken,
                    ...(p.sku ? { sku: p.sku } : {}),
                    ...(p.orderId ? { orderId: p.orderId } : {}),
                    productType: "subscription",
                  })),
                  reconcileMissing: true,
                  autoAcknowledge: true,
                  source: "app_launch_sync",
                  reason: "web_state_change_detected",
                }
              : {
                  purchases: [],
                  reconcileMissing: true,
                  source: "app_launch_sync",
                  reason: "no_active_subs_on_device",
                },
          );
          if (!cancelled) {
            void fetchAndBroadcastQuota(accessToken);
            void loadHistory(true, { offset: 0, append: false });
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [accessToken, bridgeAvailable, lastOwnedPurchasesEvent?.seq, lastOwnedPurchasesEvent?.success, loadHistory, open, ownedPurchases]);

  const handleRefund = useCallback(
    async (input: {
      rowKey: string;
      purchaseToken?: string;
      orderId?: string;
      sku?: string;
      productType?: "inapp" | "subscription" | "auto";
    }) => {
      const { rowKey, purchaseToken, orderId, sku, productType } = input;
      setRawOpen(false);
      if (!accessToken) {
        setFeedback({
          tone: "warn",
          title: "로그인 필요",
          message: "환불 요청을 위해 로그인이 필요합니다.",
        });
        return;
      }
      setBusyKey(rowKey);
      setFeedback({
        tone: "info",
        title: "환불 요청 처리 중...",
        message: "Google Play 및 서버에서 환불 가능 여부를 재검증하고 처리를 진행하고 있습니다.",
      });
      try {
        const res = await refundIapPurchase(accessToken, {
          ...(purchaseToken ? { purchaseToken } : {}),
          ...(orderId ? { orderId } : {}),
          ...(sku ? { sku } : {}),
          productType: productType ?? "auto",
        });
        setFeedback({
          tone: res.ok !== false ? "ok" : "warn",
          title: "환불 요청 완료",
          message: res.message || "환불 및 권한 회수 처리가 정상적으로 완료되었습니다.",
          rawPayload: safeStringify(res),
        });
        if (bridgeAvailable) queryOwnedPurchases();
        void fetchAndBroadcastQuota(accessToken);
        await loadHistory(tab === "all");
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "환불 요청 처리에 실패했습니다.";
        const errPayload = caught instanceof ApiError ? caught.payload : undefined;
        setFeedback({
          tone: "err",
          title: "환불 요청 실패",
          message,
          rawPayload: errPayload !== undefined ? safeStringify(errPayload) : undefined,
        });
      } finally {
        setBusyKey(null);
      }
    },
    [accessToken, bridgeAvailable, loadHistory, queryOwnedPurchases, tab],
  );

  const serverTokenSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of serverItems) {
      const token =
        typeof item.purchaseToken === "string"
          ? item.purchaseToken.trim()
          : typeof item.purchaseDetails?.purchaseToken === "string"
            ? item.purchaseDetails.purchaseToken.trim()
            : "";
      if (token) set.add(token);
    }
    return set;
  }, [serverItems]);

  // React to direct Play Store queries ({ success, purchases, error, reason: 'query' }).
  // Backend is the primary source; store query only syncs tokens missing from the backend.
  useEffect(() => {
    if (!open || !lastOwnedPurchasesEvent) return;
    if (lastOwnedPurchasesEvent.seq === processedOwnedSeqRef.current) return;
    processedOwnedSeqRef.current = lastOwnedPurchasesEvent.seq;

    if (lastOwnedPurchasesEvent.reason === "query") {
      const missingCount = lastOwnedPurchasesEvent.purchases.filter(
        (item) => item.purchaseToken && !serverTokenSet.has(item.purchaseToken),
      ).length;
      for (const item of lastOwnedPurchasesEvent.purchases) {
        if (item.purchaseToken && !serverTokenSet.has(item.purchaseToken)) {
          verifiedStartedRef.current.delete(item.purchaseToken);
        }
      }
      if (manualCacheQueryRef.current) {
        manualCacheQueryRef.current = false;
        const count = lastOwnedPurchasesEvent.purchases.length;
        setFeedback({
          tone: !lastOwnedPurchasesEvent.success
            ? count > 0
              ? "warn"
              : "err"
            : missingCount > 0
              ? "ok"
              : "info",
          title: lastOwnedPurchasesEvent.success
            ? "스토어 조회 완료"
            : "스토어 조회 알림",
          message: lastOwnedPurchasesEvent.error
            ? `스토어 보유 내역 ${count}건을 확인했습니다 (${lastOwnedPurchasesEvent.error}).`
            : count === 0
              ? "현재 플레이스토어에 보유 중인 구매 내역이 없습니다."
              : missingCount > 0
                ? `스토어 내역 ${count}건 중 백엔드에 없는 ${missingCount}건을 동기화합니다.`
                : `스토어 내역 ${count}건을 확인했습니다. 백엔드에 없는 신규 내역은 없습니다.`,
          rawPayload: safeStringify(lastOwnedPurchasesEvent.raw),
        });
      }
    }
  }, [lastOwnedPurchasesEvent, open, serverTokenSet]);

  // Sync only Android store purchases that are missing from backend serverItems (max 20 per call).
  useEffect(() => {
    if (!open || !accessToken || !historyLoaded || ownedPurchases.length === 0) return;
    const pending = ownedPurchases.filter(
      (item) =>
        !serverTokenSet.has(item.purchaseToken) &&
        !consumedTokensRef.current.has(item.purchaseToken) &&
        !verifiedStartedRef.current.has(item.purchaseToken),
    );
    if (pending.length === 0) return;

    for (const item of pending) {
      verifiedStartedRef.current.add(item.purchaseToken);
    }
    setVerifyMap((prev) => {
      const next = { ...prev };
      for (const item of pending) {
        next[item.purchaseToken] = { loading: true };
      }
      return next;
    });

    const chunks: typeof pending[] = [];
    for (let i = 0; i < pending.length; i += 20) {
      chunks.push(pending.slice(i, i + 20));
    }

    for (const chunk of chunks) {
      void verifyUnconsumedIapPurchases(accessToken, {
        purchases: chunk.map((item) => ({
          purchaseToken: item.purchaseToken,
          ...(item.sku ? { sku: item.sku } : {}),
          ...(item.productType ? { productType: item.productType } : {}),
        })),
        productType: "auto",
        includeConsumed: true,
        includeRule: true,
      })
        .then((res) => {
          const items = extractUnconsumedItems(res);
          const byToken = new Map<string, IapUnconsumedPurchaseItem>();
          for (const row of items) {
            const token = typeof row.purchaseToken === "string" ? row.purchaseToken.trim() : "";
            if (token) byToken.set(token, row);
          }
          setVerifyMap((prev) => {
            const next = { ...prev };
            for (const orig of chunk) {
              const matched = byToken.get(orig.purchaseToken);
              if (!matched) {
                next[orig.purchaseToken] = {
                  loading: false,
                  error: "서버 일괄 검증 결과에서 해당 결제를 찾지 못했습니다.",
                };
              } else if (matched.error && matched.ok === false) {
                next[orig.purchaseToken] = {
                  loading: false,
                  data: toOwnedVerifyData(matched),
                  error: matched.error,
                };
              } else {
                next[orig.purchaseToken] = {
                  loading: false,
                  data: toOwnedVerifyData(matched),
                };
              }
            }
            return next;
          });
        })
        .catch((caught) => {
          const errMsg = caught instanceof Error ? caught.message : "결제 상태 검증 실패";
          setVerifyMap((prev) => {
            const next = { ...prev };
            for (const orig of chunk) {
              next[orig.purchaseToken] = { loading: false, error: errMsg };
            }
            return next;
          });
        });
    }
  }, [accessToken, historyLoaded, lastOwnedPurchasesEvent?.seq, open, ownedPurchases, serverTokenSet, tab]);

  useEffect(() => {
    if (!lastConsumeEvent) return;
    if (lastConsumeEvent.seq === processedConsumeSeqRef.current) return;
    processedConsumeSeqRef.current = lastConsumeEvent.seq;
    if (!open) return;

    const token = lastConsumeEvent.purchaseToken?.trim();
    if (lastConsumeEvent.ok) {
      if (token) {
        consumedTokensRef.current.add(token);
      }
      setConfirmedVersion((v) => v + 1);
      setRawOpen(false);
      if (!batchRunningRef.current) {
        setFeedback({
          tone: "ok",
          title: lastConsumeEvent.kind === "acknowledge" ? "구독 승인완료" : "지급완료",
          message:
            lastConsumeEvent.message ||
            (lastConsumeEvent.kind === "acknowledge"
              ? "Google Play 구독 승인이 완료되었습니다."
              : "상품 지급이 완료되었습니다."),
          rawPayload: safeStringify(lastConsumeEvent.raw),
        });
        queryOwnedPurchases();
        void loadHistory(tab === "all");
      }
    } else {
      if (token) {
        consumedTokensRef.current.delete(token);
      }
      setConfirmedVersion((v) => v + 1);
      setFeedback({
        tone: "err",
        title:
          lastConsumeEvent.kind === "acknowledge"
            ? "구독 승인 실패"
            : "구매 처리 실패",
        message: sanitizeHistoryErrorText(
          lastConsumeEvent.message,
          "처리가 완료되지 않았습니다. 잠시 후 다시 시도해 주세요.",
        ),
        rawPayload: safeStringify(lastConsumeEvent.raw),
      });
    }
  }, [lastConsumeEvent, loadHistory, open, queryOwnedPurchases, tab]);

  const rows = useMemo<PurchaseRow[]>(() => {
    const map = new Map<string, PurchaseRow>();
    for (const item of ownedPurchases) {
      const token = item.purchaseToken;
      if (!token) continue;
      const verified = verifyMap[token]?.data;
      const isConsumed =
        consumedTokensRef.current.has(token) ||
        isStateConsumed(verified?.isConsumed, verified?.consumptionState);
      const ackStatus = verified?.acknowledgementStatus ?? null;
      const isAcked =
        ackedTokensRef.current.has(token) ||
        isStateAcknowledged(
          verified?.isAcknowledged ?? item.isAcknowledged,
          verified?.acknowledgementState,
          ackStatus,
        );
      const isExplicitUnacked =
        !ackedTokensRef.current.has(token) &&
        isExplicitlyUnacknowledged(
          verified?.isAcknowledged ?? item.isAcknowledged,
          verified?.acknowledgementState,
          ackStatus,
        );
      const isCanceled = isStateCanceled(verified) || isStateCanceled(item.raw);
      map.set(token, {
        key: token,
        purchaseToken: token,
        sku: item.sku,
        productType: item.productType,
        orderId: item.orderId,
        isAcknowledged: isAcked,
        isExplicitUnacked,
        acknowledgementStatus: ackStatus,
        isConsumed,
        isCanceled,
        source: "android",
        raw: item.raw,
      });
    }
    for (let sIdx = 0; sIdx < serverItems.length; sIdx += 1) {
      const sItem = serverItems[sIdx];
      const pd = sItem.purchaseDetails ?? null;
      const token =
        typeof sItem.purchaseToken === "string"
          ? sItem.purchaseToken.trim()
          : typeof pd?.purchaseToken === "string"
            ? pd.purchaseToken.trim()
            : "";
      const orderId =
        typeof sItem.orderId === "string" && sItem.orderId.trim()
          ? sItem.orderId.trim()
          : typeof pd?.orderId === "string" && pd.orderId.trim()
            ? pd.orderId.trim()
            : "";
      const key =
        token ||
        (orderId
          ? `order:${orderId}`
          : typeof sItem.logId === "number"
            ? `log:${sItem.logId}`
            : typeof sItem.id === "number"
              ? `id:${sItem.id}`
              : typeof sItem.pendingId === "number"
                ? `pending:${sItem.pendingId}`
                : `server:${sIdx}`);
      const verified = token ? verifyMap[token]?.data : undefined;
      const ledgerStatus = String(sItem.status ?? sItem.ledgerStatus ?? "").trim().toLowerCase();
      const rawType = String(sItem.productType ?? pd?.productType ?? "").toLowerCase();
      const productType: "inapp" | "subscription" | undefined =
        rawType === "subscription" || rawType === "subs"
          ? "subscription"
          : rawType === "inapp"
            ? "inapp"
            : undefined;
      const isConsumed =
        (token ? consumedTokensRef.current.has(token) : false) ||
        (ledgerStatus === "completed" && productType !== "subscription") ||
        isStateConsumed(
          verified?.isConsumed ?? sItem.isConsumed ?? pd?.isConsumed,
          verified?.consumptionState ?? sItem.consumptionState ?? pd?.consumptionState,
        );
      const ackStatus =
        (typeof verified?.acknowledgementStatus === "string" && verified.acknowledgementStatus) ||
        (typeof sItem.acknowledgementStatus === "string" && sItem.acknowledgementStatus) ||
        null;
      const isAcked =
        (token ? ackedTokensRef.current.has(token) : false) ||
        ledgerStatus === "completed" ||
        isStateAcknowledged(
          verified?.isAcknowledged ?? sItem.isAcknowledged ?? pd?.isAcknowledged,
          verified?.acknowledgementState ?? sItem.acknowledgementState ?? pd?.acknowledgementState,
          ackStatus,
        );
      const isExplicitUnacked =
        !(token ? ackedTokensRef.current.has(token) : false) &&
        ledgerStatus !== "completed" &&
        isExplicitlyUnacknowledged(
          verified?.isAcknowledged ?? sItem.isAcknowledged ?? pd?.isAcknowledged,
          verified?.acknowledgementState ?? sItem.acknowledgementState ?? pd?.acknowledgementState,
          ackStatus,
        );
      const isCanceled =
        ledgerStatus === "canceled" ||
        isStateCanceled(verified) ||
        isStateCanceled(sItem) ||
        isStateCanceled(pd);
      const finalize = getPlayFinalizeState(sItem);
      const needsRetry =
        isCanceled
          ? false
          : ledgerStatus === "grant_failed" ||
            finalize.unprocessed ||
            finalize.needsRetry ||
            finalize.failed;
      const existing = token ? map.get(token) : undefined;
      const timestamp = sItem.updatedAt ?? sItem.grantedAt ?? sItem.createdAt ?? null;
      if (existing) {
        existing.source = "both";
        existing.serverItem = sItem;
        existing.isConsumed = existing.isConsumed || isConsumed;
        existing.isCanceled = existing.isCanceled || isCanceled;
        existing.isAcknowledged = existing.isAcknowledged || isAcked;
        existing.isExplicitUnacked =
          existing.isAcknowledged || existing.isCanceled
            ? false
            : existing.isExplicitUnacked || isExplicitUnacked;
        existing.acknowledgementStatus = ackStatus ?? existing.acknowledgementStatus;
        existing.needsRetry = needsRetry;
        existing.playFinalizeStatus = finalize.status;
        existing.playFinalizeError = finalize.reason || finalize.error;
        existing.retryCount = finalize.retryCount;
        existing.ledgerStatus = ledgerStatus || existing.ledgerStatus;
        existing.timestamp = timestamp;
      } else {
        map.set(key, {
          key,
          purchaseToken: token || undefined,
          sku: sItem.sku ?? pd?.sku ?? sItem.productId ?? pd?.productId,
          productType,
          orderId: orderId || undefined,
          isConsumed,
          isCanceled,
          isAcknowledged: isAcked,
          isExplicitUnacked: isCanceled ? false : isExplicitUnacked,
          acknowledgementStatus: ackStatus,
          needsRetry,
          playFinalizeStatus: finalize.status,
          playFinalizeError: finalize.reason || finalize.error,
          retryCount: finalize.retryCount,
          ledgerStatus: ledgerStatus || null,
          timestamp,
          source: "server",
          serverItem: sItem,
          raw: sItem,
        });
      }
    }
    const list = Array.from(map.values());
    list.sort((a, b) => {
      const aTime = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const bTime = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      const safeA = Number.isNaN(aTime) ? 0 : aTime;
      const safeB = Number.isNaN(bTime) ? 0 : bTime;
      return safeB - safeA;
    });
    return list;
  }, [confirmedVersion, ownedPurchases, serverItems, verifyMap]);

  const pendingRows = useMemo(
    () =>
      rows.filter((row) => {
        if (row.isCanceled) return false;
        if (row.needsRetry) return true;
        if (row.productType === "subscription") return !row.isAcknowledged;
        return !row.isConsumed || Boolean(row.isExplicitUnacked);
      }),
    [rows],
  );

  const unacknowledgedCount = useMemo(() => {
    if (typeof serverSummary?.unacknowledgedCount === "number") {
      return serverSummary.unacknowledgedCount;
    }
    return rows.filter((row) => !row.isAcknowledged && Boolean(row.isExplicitUnacked)).length;
  }, [rows, serverSummary?.unacknowledgedCount]);

  const failedCount = useMemo(() => {
    if (typeof serverSummary?.failedCount === "number") {
      return serverSummary.failedCount;
    }
    if (typeof serverSummary?.needsRetryCount === "number") {
      return serverSummary.needsRetryCount;
    }
    return rows.filter((row) => Boolean(row.needsRetry)).length;
  }, [rows, serverSummary?.failedCount, serverSummary?.needsRetryCount]);

  useEffect(() => {
    onPendingCountChange?.(pendingRows.length);
  }, [onPendingCountChange, pendingRows.length]);

  const visibleRows = tab === "pending" ? pendingRows : rows;

  const handleAction = useCallback(
    async (input: {
      rowKey: string;
      purchaseToken: string;
      sku?: string;
      orderId?: string;
      productType: "inapp" | "subscription" | "auto";
      forceAction?: "consume" | "acknowledge";
      rawEvent: unknown;
    }) => {
      const { rowKey, purchaseToken, sku, productType, forceAction } = input;
      setRawOpen(false);

      if (!accessToken) {
        setFeedback({
          tone: "warn",
          title: "로그인 필요",
          message: "결제 처리 및 상태 갱신을 위해 로그인이 필요합니다.",
        });
        return;
      }

      const runServerAction = async (kind: "consume" | "acknowledge") => {
        const res =
          kind === "acknowledge"
            ? await acknowledgeIapPurchase(accessToken, {
                purchaseToken,
                ...(sku ? { sku } : {}),
                productType,
              })
            : await consumeIapPurchase(accessToken, {
                purchaseToken,
                ...(sku ? { sku } : {}),
              });
        if (res.ok === false || (typeof res.error === "string" && res.error.trim())) {
          throw new ApiError(
            (typeof res.error === "string" && res.error.trim()) ||
              (typeof res.message === "string" && res.message.trim()) ||
              "서버 처리 응답이 정상이 아닙니다.",
            200,
            typeof res.code === "string" ? res.code : undefined,
            res,
          );
        }
        if (kind === "acknowledge") {
          ackedTokensRef.current.add(purchaseToken);
        } else {
          consumedTokensRef.current.add(purchaseToken);
          if (isStateAcknowledged(res.isAcknowledged, res.acknowledgementState, res.acknowledgementStatus)) {
            ackedTokensRef.current.add(purchaseToken);
          }
        }
        setConfirmedVersion((v) => v + 1);
        return res;
      };

      if (forceAction) {
        setBusyKey(rowKey);
        setFeedback({
          tone: "info",
          title: forceAction === "acknowledge" ? "영수증 승인완료 처리 중..." : "지급완료(consume) 처리 중...",
          message: "서버를 통해 Google Play 상태를 직접 갱신하고 있습니다.",
        });
        try {
          const res = await runServerAction(forceAction);
          setFeedback({
            tone: "ok",
            title: forceAction === "acknowledge" ? "영수증 승인완료" : "지급완료",
            message:
              res.message ||
              (forceAction === "acknowledge"
                ? "Google Play 영수증 승인과 DB 반영이 완료되었습니다."
                : "상품 지급이 완료되었습니다."),
            rawPayload: safeStringify(res),
          });
          if (bridgeAvailable) queryOwnedPurchases();
          void fetchAndBroadcastQuota(accessToken);
          await loadHistory(tab === "all");
        } catch (caught) {
          const message =
            caught instanceof Error ? caught.message : "서버 결제 상태 처리에 실패했습니다.";
          const errPayload = caught instanceof ApiError ? caught.payload : undefined;
          setFeedback({
            tone: "err",
            title: forceAction === "acknowledge" ? "영수증 승인 실패" : "지급완료 처리 실패",
            message,
            rawPayload: errPayload !== undefined ? safeStringify(errPayload) : undefined,
          });
        } finally {
          setBusyKey(null);
        }
        return;
      }

      setBusyKey(rowKey);
      setFeedback({
        tone: "info",
        title: "결제완료 · 지급 중...",
        message: "결제 내역을 확인하고 이용권 지급을 처리하고 있습니다.",
      });
      try {
        const res = await onGrantQuota({ purchaseToken });
        if (res.ok === false || (typeof res.error === "string" && res.error.trim())) {
          throw new ApiError(
            (typeof res.error === "string" && res.error.trim()) ||
              (typeof res.message === "string" && res.message.trim()) ||
              "구매 적용 응답이 정상이 아닙니다.",
            200,
            typeof res.code === "string" ? res.code : undefined,
            res,
          );
        }
        const receipt = extractVerifiedReceipt(res, mergedProducts);
        const resolvedType: "inapp" | "subscription" =
          receipt?.productType ?? (productType === "subscription" ? "subscription" : "inapp");
        const finalize = getPlayFinalizeState(res);
        const alreadyConsumed =
          finalize.consumed ||
          isStateConsumed(
            res.isConsumed ?? res.purchaseDetails?.isConsumed,
            res.consumptionState ?? res.purchaseDetails?.consumptionState,
          );
        const alreadyAcked =
          finalize.acknowledged ||
          isStateAcknowledged(
            res.isAcknowledged ?? res.purchaseDetails?.isAcknowledged,
            res.acknowledgementState ?? res.purchaseDetails?.acknowledgementState,
          );

        if (finalize.unprocessed || finalize.failed || finalize.needsRetry) {
          setRawOpen(true);
          setFeedback({
            tone: "warn",
            title: "승인완료 · 지급완료 후처리 재시도 필요",
            message:
              finalize.reason ||
              finalize.error ||
              "Google Play 지급완료(consume) 또는 영수증 승인 처리가 완료되지 않아 미처리 상태로 기록되었습니다.",
            rawPayload: safeStringify(res),
          });
          await loadHistory(tab === "all");
        } else if (
          finalize.succeeded ||
          (resolvedType === "subscription" ? alreadyAcked : alreadyConsumed)
        ) {
          if (alreadyConsumed || resolvedType === "inapp") consumedTokensRef.current.add(purchaseToken);
          if (alreadyAcked || resolvedType === "subscription") ackedTokensRef.current.add(purchaseToken);
          setConfirmedVersion((v) => v + 1);
          setFeedback({
            tone: "ok",
            title: res.alreadyProcessed
              ? "후처리 재시도 완료"
              : resolvedType === "subscription"
                ? "구독 승인완료"
                : "지급완료",
            message: res.message || "결제 반영과 Google Play 상태 처리가 완료되었습니다.",
            rawPayload: safeStringify(res),
          });
          if (bridgeAvailable) queryOwnedPurchases();
          void fetchAndBroadcastQuota(accessToken);
          await loadHistory(tab === "all");
        } else {
          try {
            const actionKind = resolvedType === "subscription" ? "acknowledge" : "consume";
            const actionRes = await runServerAction(actionKind);
            setFeedback({
              tone: "ok",
              title:
                actionKind === "acknowledge"
                  ? "구독 승인완료"
                  : "지급완료",
              message:
                actionRes.message ||
                (actionKind === "acknowledge"
                  ? "결제 반영과 영수증 승인완료 처리가 완료되었습니다."
                  : "이용권 지급과 소모(consume) 처리가 완료되었습니다."),
              rawPayload: safeStringify({ grant: res, [actionKind]: actionRes }),
            });
            if (bridgeAvailable) queryOwnedPurchases();
            await loadHistory(tab === "all");
          } catch (consumeErr) {
            const fallbackSent =
              bridgeAvailable
                ? resolvedType === "subscription"
                  ? acknowledgePurchaseToken(
                      purchaseToken,
                      receipt?.sku || sku,
                      "subscription",
                      accessToken,
                    )
                  : consumePurchaseToken(purchaseToken, receipt?.sku || sku, accessToken)
                : false;
            setRawOpen(true);
            setFeedback({
              tone: "warn",
              title: res.alreadyProcessed ? "이미 지급됨 · 후속 처리 필요" : "결제 확인됨 · 지급완료 후속 처리 실패",
              message: `${
                consumeErr instanceof Error ? consumeErr.message : "지급완료/영수증 승인 요청 실패"
              }${fallbackSent ? " (안드로이드 앱 브리지로 보조 요청함)" : ""}`,
              rawPayload: safeStringify({
                grant: res,
                error: consumeErr instanceof ApiError ? consumeErr.payload ?? consumeErr.message : String(consumeErr),
              }),
            });
            await loadHistory(tab === "all");
          }
        }
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "구매 적용 처리에 실패했습니다.";
        const errPayload =
          caught instanceof ApiError && caught.payload !== undefined
            ? caught.payload
            : {
                ok: false,
                ...(caught instanceof ApiError ? { status: caught.status, code: caught.code } : {}),
                error: message,
              };
        setRawOpen(true);
        setFeedback({
          tone: "err",
          title: "결제 확인 실패 · 미처리",
          message,
          rawPayload: safeStringify(errPayload),
        });
      } finally {
        setBusyKey(null);
      }
    },
    [
      accessToken,
      acknowledgePurchaseToken,
      bridgeAvailable,
      consumePurchaseToken,
      loadHistory,
      onGrantQuota,
      products,
      queryOwnedPurchases,
      tab,
    ],
  );

  const actionablePendingRows = useMemo(
    () => pendingRows.filter((row) => Boolean(row.purchaseToken)),
    [pendingRows],
  );

  const handleBatchResolve = useCallback(async () => {
    if (batchRunningRef.current || actionablePendingRows.length === 0) return;
    if (!accessToken) {
      setFeedback({
        tone: "warn",
        title: "로그인 필요",
        message: "일괄 지급완료·영수증 승인 처리를 위해 로그인이 필요합니다.",
      });
      return;
    }

    batchRunningRef.current = true;
    setRawOpen(false);
    const total = actionablePendingRows.length;
    let consumedCount = 0;
    let ackedCount = 0;
    let failed = 0;
    const errors: string[] = [];

    try {
      for (let i = 0; i < total; i += 1) {
        const row = actionablePendingRows[i];
        const token = row.purchaseToken;
        if (!token) continue;
        setBatchProgress({ done: i, total });

        const verifyData =
          verifyMap[token]?.data ?? (row.serverItem ? toOwnedVerifyData(row.serverItem) : undefined);
        const receipt = extractVerifiedReceipt(verifyData, mergedProducts);
        const resolvedType: "inapp" | "subscription" =
          receipt?.productType ?? (row.productType === "subscription" ? "subscription" : "inapp");
        const alreadyGranted = Boolean(
          verifyData?.alreadyGranted ?? verifyData?.alreadyProcessed,
        );
        const basePayload = {
          purchaseToken: token,
          ...(row.sku ? { sku: row.sku, productId: row.sku } : {}),
          ...(row.orderId ? { orderId: row.orderId } : {}),
          productType: resolvedType,
        };

        try {
          if (!alreadyGranted || row.needsRetry) {
            const grantRes = await onGrantQuota({ purchaseToken: token });
            const finalize = getPlayFinalizeState(grantRes);
            if (finalize.unprocessed || finalize.failed || finalize.needsRetry) {
              failed += 1;
              errors.push(
                `${receipt?.title || row.orderId || `건 ${i + 1}`}: ${
                  finalize.reason || finalize.error || "Google Play 후처리 재시도 실패"
                }`,
              );
              continue;
            }
            const consumedNow =
              finalize.consumed ||
              isStateConsumed(
                grantRes.isConsumed ?? grantRes.purchaseDetails?.isConsumed,
                grantRes.consumptionState ?? grantRes.purchaseDetails?.consumptionState,
              );
            const ackedNow =
              finalize.acknowledged ||
              isStateAcknowledged(
                grantRes.isAcknowledged ?? grantRes.purchaseDetails?.isAcknowledged,
                grantRes.acknowledgementState ?? grantRes.purchaseDetails?.acknowledgementState,
              );
            if (finalize.succeeded || consumedNow || ackedNow) {
              if (resolvedType === "subscription" || ackedNow) {
                ackedTokensRef.current.add(token);
                ackedCount += 1;
              } else {
                consumedTokensRef.current.add(token);
                consumedCount += 1;
              }
              setConfirmedVersion((v) => v + 1);
              continue;
            }
          }

          if (resolvedType === "subscription") {
            if (!row.isAcknowledged) {
              await acknowledgeIapPurchase(accessToken, basePayload);
              ackedTokensRef.current.add(token);
              ackedCount += 1;
            }
          } else {
            if (!row.isConsumed) {
              await consumeIapPurchase(accessToken, basePayload);
              consumedTokensRef.current.add(token);
              consumedCount += 1;
            } else if (row.isExplicitUnacked) {
              await acknowledgeIapPurchase(accessToken, basePayload);
              ackedTokensRef.current.add(token);
              ackedCount += 1;
            }
          }
          setConfirmedVersion((v) => v + 1);
        } catch (caught) {
          failed += 1;
          errors.push(
            `${receipt?.title || row.orderId || `건 ${i + 1}`}: ${
              caught instanceof Error ? caught.message : "처리 실패"
            }`,
          );
        }
      }

      setBatchProgress({ done: total, total });
      const parts = [
        consumedCount > 0 ? `지급완료 ${consumedCount}건` : "",
        ackedCount > 0 ? `승인완료 ${ackedCount}건` : "",
        failed > 0 ? `실패 ${failed}건` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (errors.length > 0) {
        setRawOpen(true);
      }
      setFeedback({
        tone: failed > 0 ? "warn" : "ok",
        title: "일괄 처리 완료",
        message: parts || "처리할 항목이 없습니다.",
        rawPayload:
          errors.length > 0
            ? safeStringify({ consumedCount, ackedCount, failedCount: failed, errors })
            : undefined,
      });
      if (bridgeAvailable) queryOwnedPurchases();
      void fetchAndBroadcastQuota(accessToken);
      await loadHistory(tab === "all");
    } finally {
      batchRunningRef.current = false;
      setBatchProgress(null);
    }
  }, [
    accessToken,
    actionablePendingRows,
    bridgeAvailable,
    loadHistory,
    onGrantQuota,
    products,
    mergedProducts,
    queryOwnedPurchases,
    tab,
    verifyMap,
  ]);

  if (!open) return null;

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
        aria-label="결제 내역"
      >
        <div className="glossary-sheet-header">
          <div className="glossary-sheet-title-wrap">
            <div className="glossary-sheet-heading">
              <div className="glossary-sheet-title-row magnifier-store-title-row">
                <ReceiptText size={16} aria-hidden="true" />
                <strong>결제 내역</strong>
                {pendingRows.length > 0 && (
                  <span className="admin-billing-state-tag">미처리 {pendingRows.length}</span>
                )}
                {unacknowledgedCount > 0 && (
                  <span className="admin-billing-state-tag">영수증 미승인 {unacknowledgedCount}</span>
                )}
                {failedCount > 0 && (
                  <span className="admin-billing-state-tag">실패 {failedCount}</span>
                )}
              </div>
              <span className="glossary-sheet-sub">
                승인완료 · 지급완료
              </span>
            </div>
          </div>
          <div className="purchase-history-head-actions">
            {bridgeAvailable && (
              <>
                <button
                  type="button"
                  className="drawer-notif-settings-btn"
                  onClick={() => openPlayStoreSubscriptions()}
                  title="Google Play 정기 결제 관리 화면 열기"
                >
                  <span>구독 관리</span>
                </button>
                <button
                  type="button"
                  className="drawer-notif-settings-btn"
                  onClick={() => openPlayStoreOrderHistory()}
                  title="Google Play 주문 및 구매 내역 화면 열기"
                >
                  <span>주문 내역</span>
                </button>
                <button
                  type="button"
                  className="drawer-notif-settings-btn"
                  disabled={queryingOwned}
                  onClick={() => {
                    manualCacheQueryRef.current = true;
                    verifiedStartedRef.current.clear();
                    setRawOpen(false);
                    const called = queryOwnedPurchases();
                    if (!called) {
                      manualCacheQueryRef.current = false;
                      setFeedback({
                        tone: "warn",
                        title: "스토어 조회 불가",
                        message: "안드로이드 결제 브리지의 queryPurchases()를 호출할 수 없습니다.",
                      });
                    }
                  }}
                  aria-label="백엔드에 없는 스토어 내역 동기화"
                  title="백엔드에 없는 스토어 보유 내역을 확인해 동기화"
                >
                  {queryingOwned ? (
                    <LoaderCircle size={12} className="spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw size={12} aria-hidden="true" />
                  )}
                  <span>스토어 조회</span>
                </button>
              </>
            )}
            <button
              type="button"
              className="drawer-notif-settings-btn"
              disabled={loading}
              onClick={() => {
                verifiedStartedRef.current.clear();
                void loadHistory(tab === "all");
              }}
              aria-label="결제 내역 새로고침"
            >
              {loading ? (
                <LoaderCircle size={12} className="spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={12} aria-hidden="true" />
              )}
              <span>새로고침</span>
            </button>
            <button
              type="button"
              className="glossary-sheet-close"
              onClick={onClose}
              aria-label="결제 내역 닫기"
            >
              <X size={16} strokeWidth={2.2} />
            </button>
          </div>
        </div>

        <div className="glossary-sheet-body magnifier-store-body">
          <div className="purchase-history-tabs" role="tablist" aria-label="결제 내역 필터">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "all"}
              className={`purchase-history-tab${tab === "all" ? " is-active" : ""}`}
              onClick={() => setTab("all")}
            >
              전체 내역 ({serverTotal !== null && serverTotal > rows.length ? `${rows.length}/${serverTotal}` : rows.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "pending"}
              className={`purchase-history-tab${tab === "pending" ? " is-active" : ""}`}
              onClick={() => setTab("pending")}
            >
              미처리 ({pendingRows.length})
            </button>
          </div>

          {tab === "pending" && actionablePendingRows.length > 1 && (
            <div className="purchase-history-batch-bar">
              <span className="purchase-history-batch-note">
                {batchProgress
                  ? `일괄 처리 중 (${batchProgress.done}/${batchProgress.total})...`
                  : `이전 테스트 결제 포함 ${actionablePendingRows.length}건을 한 번에 정리`}
              </span>
              <button
                type="button"
                className="admin-intent-action-btn is-primary"
                disabled={batchProgress !== null || busyKey !== null || loading}
                onClick={() => void handleBatchResolve()}
              >
                {batchProgress ? (
                  <LoaderCircle size={13} className="spin" aria-hidden="true" />
                ) : (
                  <RefreshCw size={13} aria-hidden="true" />
                )}
                <span>{batchProgress ? "처리 중..." : "전체 일괄 처리"}</span>
              </button>
            </div>
          )}

          {error && <p className="drawer-fcm-feedback is-err">{error}</p>}

          {loading && visibleRows.length === 0 ? (
            <div className="magnifier-store-loading">
              <LoaderCircle size={18} className="spin" aria-hidden="true" />
              <span>결제 내역을 확인하는 중...</span>
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="magnifier-store-empty">
              {tab === "pending"
                ? "미처리·미지급 결제가 없습니다."
                : "조회된 결제 내역이 없습니다."}
            </div>
          ) : (
            <div className="purchase-history-list" role="list">
              {visibleRows.map((row) => {
                const token = row.purchaseToken;
                const verifyState = token ? verifyMap[token] : undefined;
                const fallbackData = row.serverItem ? toOwnedVerifyData(row.serverItem) : undefined;
                const verifiedData = verifyState?.data ?? fallbackData;
                const receipt = extractVerifiedReceipt(verifiedData, mergedProducts);
                const resolvedType: "inapp" | "subscription" =
                  receipt?.productType ??
                  (row.productType === "subscription" ? "subscription" : "inapp");
                const isSub = resolvedType === "subscription";
                const isCanceled = Boolean(row.isCanceled);
                const isFailedRetry = !isCanceled && Boolean(row.needsRetry);
                const isConsumedOnlyUnacked =
                  !isCanceled && !isSub && Boolean(row.isConsumed) && Boolean(row.isExplicitUnacked);
                const isDone =
                  isCanceled ||
                  (!isFailedRetry &&
                    (isSub
                      ? Boolean(row.isAcknowledged)
                      : Boolean(row.isConsumed) && !row.isExplicitUnacked));
                const alreadyGranted = Boolean(
                  verifiedData?.alreadyGranted ?? verifiedData?.alreadyProcessed,
                );
                const isRtdn = isRtdnSourced(verifiedData ?? row.serverItem ?? row.raw);
                const rowSubStatus =
                  (typeof verifiedData?.subscriptionStatus === "string"
                    ? verifiedData.subscriptionStatus
                    : undefined) ??
                  (typeof row.serverItem?.subscriptionStatus === "string"
                    ? row.serverItem.subscriptionStatus
                    : undefined);
                const rowSubLabel =
                  isSub && !isCanceled && rowSubStatus
                    ? formatSubscriptionStatusLabel(
                        rowSubStatus,
                        Boolean(
                          (verifiedData as Record<string, unknown> | undefined)?.willCancelAtExpiry ??
                            (row.serverItem as Record<string, unknown> | undefined)?.willCancelAtExpiry,
                        ),
                      )
                    : "";
                const displayTitle = receipt?.title || "결제 상품";
                const optionSummary = [
                  receipt?.optionLabel,
                  receipt?.usageLabel,
                  receipt?.price,
                ]
                  .filter(Boolean)
                  .join(" · ");
                const orderLabel = receipt?.orderId || row.orderId;
                const timeLabel = formatDateTime(row.timestamp);

                return (
                  <div key={row.key} className="purchase-history-card" role="listitem">
                    <div className="magnifier-stuck-info">
                      <div className="magnifier-product-head">
                        <strong>{displayTitle}</strong>
                        {verifyState?.loading ? (
                          <span className="admin-billing-state-tag">검증 중...</span>
                        ) : isCanceled ? (
                          <span className="admin-billing-state-tag">취소·환불됨</span>
                        ) : isDone ? (
                          <span className="admin-billing-count-tag">
                            {rowSubLabel || (isSub ? "구독 승인완료" : "지급완료")}
                          </span>
                        ) : isFailedRetry ? (
                          <span className="admin-billing-state-tag">실패 · 재시도 필요</span>
                        ) : row.ledgerStatus === "pending_payment" ? (
                          <span className="admin-billing-state-tag">결제 대기</span>
                        ) : isConsumedOnlyUnacked ? (
                          <span className="admin-billing-state-tag">지급완료 · 영수증 승인 대기</span>
                        ) : alreadyGranted ? (
                          <span className="admin-billing-count-tag">
                            {row.isAcknowledged ? "승인완료 · 지급 대기" : "지급 처리됨 · 완료 대기"}
                          </span>
                        ) : (
                          <span className="admin-billing-state-tag">
                            {isSub
                              ? "구독 승인 대기"
                              : row.isAcknowledged
                                ? "승인완료 · 지급 대기"
                                : row.ledgerStatus === "pending_grant"
                                  ? "미지급"
                                  : "결제 확인 · 지급 대기"}
                          </span>
                        )}
                        {isRtdn && (
                          <span className="admin-billing-state-tag">실시간 반영</span>
                        )}
                      </div>
                      {optionSummary && (
                        <span className="magnifier-verified-summary">{optionSummary}</span>
                      )}
                      {(orderLabel || (typeof row.retryCount === "number" && row.retryCount > 0)) && (
                        <span className="admin-billing-product-id">
                          {orderLabel ? `주문번호: ${orderLabel}` : ""}
                          {typeof row.retryCount === "number" && row.retryCount > 0
                            ? `${orderLabel ? " · " : ""}재시도 ${row.retryCount}회`
                            : ""}
                        </span>
                      )}
                      {timeLabel && (
                        <span className="admin-billing-product-id">{timeLabel}</span>
                      )}
                      {(row.playFinalizeError || verifyState?.error) && (
                        <span className="magnifier-verify-err">
                          {sanitizeHistoryErrorText(
                            row.playFinalizeError || verifyState?.error,
                            "결제 상태 확인 중 일시적인 문제가 발생했습니다.",
                          )}
                        </span>
                      )}
                    </div>

                    {(() => {
                      const isRefundable = Boolean(
                        verifiedData?.refundEligible ||
                          row.serverItem?.refundEligible ||
                          verifiedData?.canRefund ||
                          row.serverItem?.canRefund,
                      );
                      return isRefundable ? (
                        <div className="admin-intent-actions">
                          <button
                            type="button"
                            className="admin-intent-action-btn is-danger-solid"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void handleRefund({
                                rowKey: row.key,
                                purchaseToken: token,
                                orderId: orderLabel,
                                sku: receipt?.sku || row.sku,
                                productType: resolvedType,
                              })
                            }
                          >
                            {busyKey === row.key ? (
                              <LoaderCircle size={13} className="spin" aria-hidden="true" />
                            ) : null}
                            <span>환불 요청</span>
                          </button>
                        </div>
                      ) : null;
                    })()}

                    {!isDone && token && (
                      <div className="admin-intent-actions">
                        {!alreadyGranted || isFailedRetry ? (
                          <button
                            type="button"
                            className="admin-intent-action-btn is-primary"
                            disabled={busyKey !== null || Boolean(verifyState?.loading)}
                            onClick={() =>
                              void handleAction({
                                rowKey: row.key,
                                purchaseToken: token,
                                sku: receipt?.sku || row.sku,
                                orderId: orderLabel,
                                productType: receipt?.productType ?? row.productType ?? "auto",
                                rawEvent: verifiedData ?? row.raw,
                              })
                            }
                          >
                            {busyKey === row.key ? (
                              <LoaderCircle size={13} className="spin" aria-hidden="true" />
                            ) : null}
                            <span>
                              {isFailedRetry
                                ? "지급완료 재시도"
                                : verifyState?.error || verifiedData?.ok === false
                                  ? "지급 다시 시도"
                                  : isSub
                                    ? "구독 승인완료 처리"
                                    : "지급완료 처리"}
                            </span>
                          </button>
                        ) : isConsumedOnlyUnacked ? (
                          <button
                            type="button"
                            className="admin-intent-action-btn is-primary"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void handleAction({
                                rowKey: row.key,
                                purchaseToken: token,
                                sku: receipt?.sku || row.sku,
                                orderId: orderLabel,
                                productType: resolvedType,
                                forceAction: "acknowledge",
                                rawEvent: verifiedData ?? row.raw,
                              })
                            }
                          >
                            {busyKey === row.key ? (
                              <LoaderCircle size={13} className="spin" aria-hidden="true" />
                            ) : null}
                            <span>영수증 승인완료 처리</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="admin-intent-action-btn is-primary"
                              disabled={busyKey !== null}
                              onClick={() =>
                                void handleAction({
                                  rowKey: row.key,
                                  purchaseToken: token,
                                  sku: receipt?.sku || row.sku,
                                  orderId: orderLabel,
                                  productType: resolvedType,
                                  forceAction: isSub ? "acknowledge" : "consume",
                                  rawEvent: verifiedData ?? row.raw,
                                })
                              }
                            >
                              {busyKey === row.key ? (
                                <LoaderCircle size={13} className="spin" aria-hidden="true" />
                              ) : null}
                              <span>{isSub ? "구독 승인만 처리" : "지급완료(consume) 처리"}</span>
                            </button>
                            {!isSub && row.isExplicitUnacked && (
                              <button
                                type="button"
                                className="admin-intent-action-btn"
                                disabled={busyKey !== null}
                                onClick={() =>
                                  void handleAction({
                                    rowKey: row.key,
                                    purchaseToken: token,
                                    sku: receipt?.sku || row.sku,
                                    orderId: orderLabel,
                                    productType: resolvedType,
                                    forceAction: "acknowledge",
                                    rawEvent: verifiedData ?? row.raw,
                                  })
                                }
                              >
                                영수증 승인만 처리
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === "all" && serverTotal !== null && serverItems.length < serverTotal && !loading && (
            <button
              type="button"
              className="admin-intent-action-btn admin-billing-load-more-btn"
              disabled={loadingMore}
              onClick={() =>
                void loadHistory(true, {
                  offset: serverItems.length,
                  append: true,
                })
              }
            >
              {loadingMore ? (
                <LoaderCircle size={13} className="spin" aria-hidden="true" />
              ) : (
                <ChevronDown size={13} aria-hidden="true" />
              )}
              <span>
                {loadingMore
                  ? "불러오는 중..."
                  : `더 보기 (${serverItems.length}/${serverTotal})`}
              </span>
            </button>
          )}

          {feedback && (
            <div className={`admin-intent-result is-${feedback.tone}`} role="status">
              <div className="admin-intent-result-meta">
                <strong>{feedback.title}</strong>
              </div>
              <p>{sanitizeHistoryErrorText(feedback.message, "요청 처리 중 문제가 발생했습니다.")}</p>
              {SHOW_PURCHASE_HISTORY_DEBUG_JSON && feedback.rawPayload && (
                <div className="admin-billing-raw-wrap">
                  <button
                    type="button"
                    className={`admin-billing-raw-toggle${rawOpen ? " is-open" : ""}`}
                    onClick={() => setRawOpen((v) => !v)}
                    aria-expanded={rawOpen}
                  >
                    <span>응답 원본 JSON {rawOpen ? "접기" : "보기"}</span>
                    <ChevronDown size={12} aria-hidden="true" />
                  </button>
                  {rawOpen && <pre className="admin-billing-raw-pre">{feedback.rawPayload}</pre>}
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
