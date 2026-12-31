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
  ApiError,
  getPublicIapProducts,
  getUnconsumedIapPurchases,
  verifyUnconsumedIapPurchases,
  type IapQuotaGrantRequest,
  type IapQuotaGrantResponse,
  type IapUnconsumedPurchaseItem,
  type PublicIapProduct,
} from "../api";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { useAndroidBilling } from "../hooks/useAndroidBilling";
import {
  extractUnconsumedItems,
  extractVerifiedReceipt,
  isStateAcknowledged,
  isStateConsumed,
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

type PurchaseRow = {
  key: string;
  purchaseToken?: string;
  sku?: string;
  productType?: "inapp" | "subscription";
  orderId?: string;
  isAcknowledged?: boolean;
  isConsumed?: boolean;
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
    ownedPurchases,
    lastConsumeEvent,
    queryOwnedPurchases,
    consumePurchaseToken,
    acknowledgePurchaseToken,
    refreshBillingStatus,
  } = useAndroidBilling();

  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [products, setProducts] = useState<PublicIapProduct[]>([]);
  const [serverItems, setServerItems] = useState<IapUnconsumedPurchaseItem[]>([]);
  const [verifyMap, setVerifyMap] = useState<Record<string, VerifyState>>({});
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [rawOpen, setRawOpen] = useState(false);
  const [confirmedVersion, setConfirmedVersion] = useState(0);

  const consumedTokensRef = useRef<Set<string>>(new Set());
  const verifiedStartedRef = useRef<Set<string>>(new Set());
  const processedConsumeSeqRef = useRef<number>(0);
  const batchRunningRef = useRef<boolean>(false);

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
    async (includeConsumed: boolean) => {
      if (!accessToken) {
        setServerItems([]);
        setError("결제 내역을 조회하려면 로그인이 필요합니다.");
        return;
      }
      setLoading(true);
      setError("");
      try {
        const res = await getUnconsumedIapPurchases(accessToken, {
          refreshPlay: true,
          includeToken: true,
          includeConsumed,
          limit: 50,
        });
        const items = extractUnconsumedItems(res);
        setServerItems(items);
        setVerifyMap((prev) => {
          const next = { ...prev };
          for (const item of items) {
            const token = typeof item.purchaseToken === "string" ? item.purchaseToken.trim() : "";
            if (!token) continue;
            if (next[token]?.data) continue;
            next[token] = {
              loading: false,
              data: toOwnedVerifyData({
                ...item,
                alreadyGranted: item.alreadyGranted ?? item.alreadyProcessed ?? true,
              }),
            };
          }
          return next;
        });
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "결제 내역을 불러오지 못했습니다.");
      } finally {
        setLoading(false);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    if (!open) {
      verifiedStartedRef.current.clear();
      setVerifyMap({});
      setFeedback(null);
      setRawOpen(false);
      return;
    }
    const { available } = refreshBillingStatus();
    if (available) {
      queryOwnedPurchases();
    }
    void getPublicIapProducts()
      .then((res) => {
        setProducts(Array.isArray(res.products) ? res.products : []);
      })
      .catch(() => {
        // Non-fatal: SKU fallback labels remain visible.
      });
    void loadHistory(tab === "all");
  }, [loadHistory, open, queryOwnedPurchases, refreshBillingStatus, tab]);

  // Batch-verify Android ownedPurchases via POST /api/iap/purchases/unconsumed (max 20 per call).
  useEffect(() => {
    if (!open || !accessToken || ownedPurchases.length === 0) return;
    const pending = ownedPurchases.filter(
      (item) =>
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
          ...(item.sku ? { sku: item.sku, productId: item.sku } : {}),
          ...(item.productType ? { productType: item.productType } : {}),
          ...(item.orderId ? { orderId: item.orderId } : {}),
        })),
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
  }, [accessToken, open, ownedPurchases]);

  useEffect(() => {
    if (!lastConsumeEvent) return;
    if (lastConsumeEvent.seq === processedConsumeSeqRef.current) return;
    processedConsumeSeqRef.current = lastConsumeEvent.seq;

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
          title: lastConsumeEvent.kind === "acknowledge" ? "구독 승인 완료" : "소모 처리 완료",
          message:
            lastConsumeEvent.message ||
            (lastConsumeEvent.kind === "acknowledge"
              ? "Google Play 구독 승인이 완료되었습니다."
              : "Google Play 소모 처리가 완료되었습니다. 이제 같은 상품을 다시 결제할 수 있습니다."),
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
            ? "안드로이드 구독 승인 실패"
            : "안드로이드 소모(consume) 실패",
        message:
          lastConsumeEvent.message ||
          "Google Play 소모 처리가 실패했습니다. 아래 원본 응답(JSON)을 확인해 주세요.",
        rawPayload: safeStringify(lastConsumeEvent.raw),
      });
    }
  }, [lastConsumeEvent, loadHistory, queryOwnedPurchases, tab]);

  const rows = useMemo<PurchaseRow[]>(() => {
    const map = new Map<string, PurchaseRow>();
    for (const item of ownedPurchases) {
      const token = item.purchaseToken;
      if (!token) continue;
      const verified = verifyMap[token]?.data;
      const isConsumed =
        consumedTokensRef.current.has(token) ||
        isStateConsumed(verified?.isConsumed, verified?.consumptionState);
      const isAcked =
        item.productType === "subscription" &&
        isStateAcknowledged(
          verified?.isAcknowledged ?? item.isAcknowledged,
          verified?.acknowledgementState,
        );
      map.set(token, {
        key: token,
        purchaseToken: token,
        sku: item.sku,
        productType: item.productType,
        orderId: item.orderId,
        isAcknowledged: isAcked,
        isConsumed,
        source: "android",
        raw: item.raw,
      });
    }
    for (const sItem of serverItems) {
      const pd = sItem.purchaseDetails ?? null;
      const token = typeof sItem.purchaseToken === "string" ? sItem.purchaseToken.trim() : "";
      const key =
        token ||
        (typeof sItem.orderId === "string" && sItem.orderId.trim()
          ? `order:${sItem.orderId.trim()}`
          : "");
      if (!key) continue;
      const verified = token ? verifyMap[token]?.data : undefined;
      const isConsumed =
        (token ? consumedTokensRef.current.has(token) : false) ||
        isStateConsumed(
          verified?.isConsumed ?? sItem.isConsumed ?? pd?.isConsumed,
          verified?.consumptionState ?? sItem.consumptionState ?? pd?.consumptionState,
        );
      const rawType = String(sItem.productType ?? pd?.productType ?? "").toLowerCase();
      const productType: "inapp" | "subscription" | undefined =
        rawType === "subscription" || rawType === "subs"
          ? "subscription"
          : rawType === "inapp"
            ? "inapp"
            : undefined;
      const isAcked =
        productType === "subscription" &&
        isStateAcknowledged(
          verified?.isAcknowledged ?? sItem.isAcknowledged ?? pd?.isAcknowledged,
          verified?.acknowledgementState ?? sItem.acknowledgementState ?? pd?.acknowledgementState,
        );
      const existing = token ? map.get(token) : undefined;
      const timestamp = sItem.updatedAt ?? sItem.grantedAt ?? sItem.createdAt ?? null;
      if (existing) {
        existing.source = "both";
        existing.serverItem = sItem;
        existing.isConsumed = existing.isConsumed || isConsumed;
        existing.isAcknowledged = existing.isAcknowledged || isAcked;
        existing.timestamp = timestamp;
      } else {
        map.set(key, {
          key,
          purchaseToken: token || undefined,
          sku: sItem.sku ?? pd?.sku ?? sItem.productId ?? pd?.productId,
          productType,
          orderId: sItem.orderId ?? pd?.orderId ?? undefined,
          isConsumed,
          isAcknowledged: isAcked,
          timestamp,
          source: "server",
          serverItem: sItem,
          raw: sItem,
        });
      }
    }
    return Array.from(map.values());
  }, [confirmedVersion, ownedPurchases, serverItems, verifyMap]);

  const pendingRows = useMemo(
    () =>
      rows.filter((row) => {
        if (row.productType === "subscription") return !row.isAcknowledged;
        return !row.isConsumed;
      }),
    [rows],
  );

  useEffect(() => {
    onPendingCountChange?.(pendingRows.length);
  }, [onPendingCountChange, pendingRows.length]);

  const visibleRows = tab === "pending" ? pendingRows : rows;

  const handleAction = useCallback(
    async (input: {
      rowKey: string;
      purchaseToken: string;
      productType: "inapp" | "subscription" | "auto";
      forceConsumeOnly?: boolean;
      rawEvent: unknown;
    }) => {
      const { rowKey, purchaseToken, productType, forceConsumeOnly, rawEvent } = input;
      setRawOpen(false);

      const triggerNative = (resolvedType: "inapp" | "subscription" | "auto") =>
        resolvedType === "subscription"
          ? acknowledgePurchaseToken(purchaseToken)
          : consumePurchaseToken(purchaseToken);

      if (forceConsumeOnly) {
        const sent = triggerNative(productType);
        setFeedback({
          tone: sent ? "info" : "warn",
          title: sent
            ? productType === "subscription"
              ? "구독 승인 요청됨"
              : "소모 처리 요청됨"
            : "처리 불가",
          message: sent
            ? productType === "subscription"
              ? "안드로이드에 구독 승인(acknowledge) 처리를 요청했습니다. 앱 응답을 기다리는 중입니다."
              : "안드로이드에 소모(consume) 처리를 요청했습니다. 앱 응답을 기다리는 중입니다."
            : "안드로이드 결제 브리지가 연결되어 있지 않아 앱에서만 처리할 수 있습니다.",
          rawPayload: safeStringify(rawEvent),
        });
        return;
      }

      if (!accessToken) {
        setFeedback({
          tone: "warn",
          title: "로그인 필요",
          message: "결제 검증 및 지급 처리를 위해 로그인이 필요합니다.",
        });
        return;
      }

      setBusyKey(rowKey);
      setFeedback({
        tone: "info",
        title: "서버 검증 · 지급 중...",
        message: "Google Play 결제 상태를 확인하고 이용 횟수를 반영하고 있습니다.",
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
        const receipt = extractVerifiedReceipt(res, products);
        const resolvedType: "inapp" | "subscription" =
          receipt?.productType ?? (productType === "subscription" ? "subscription" : "inapp");
        const alreadyConsumed = isStateConsumed(
          res.isConsumed ?? res.purchaseDetails?.isConsumed,
          res.consumptionState ?? res.purchaseDetails?.consumptionState,
        );
        const alreadyAcked = isStateAcknowledged(
          res.isAcknowledged ?? res.purchaseDetails?.isAcknowledged,
          res.acknowledgementState ?? res.purchaseDetails?.acknowledgementState,
        );
        if (alreadyConsumed || alreadyAcked) {
          consumedTokensRef.current.add(purchaseToken);
          setConfirmedVersion((v) => v + 1);
          setFeedback({
            tone: "ok",
            title: "구매 적용 · 소비 확인 완료",
            message: res.message || "결제 반영과 소비 상태 확인이 완료되었습니다.",
            rawPayload: safeStringify(res),
          });
          void loadHistory(tab === "all");
        } else {
          const sent = triggerNative(resolvedType);
          setFeedback({
            tone: res.alreadyProcessed ? "warn" : "info",
            title: res.alreadyProcessed ? "이미 지급된 결제" : "서버 지급 완료",
            message: sent
              ? resolvedType === "subscription"
                ? "안드로이드 구독 승인 요청을 보냈습니다. 앱 응답을 기다리는 중입니다."
                : "안드로이드 소모 처리 요청을 보냈습니다. 앱 응답을 기다리는 중입니다."
              : "서버 지급은 확인되었으나 안드로이드 결제 브리지가 없어 소모 처리를 실행하지 못했습니다.",
            rawPayload: safeStringify(res),
          });
          void loadHistory(tab === "all");
        }
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "구매 적용 처리에 실패했습니다.";
        const payload = caught instanceof ApiError ? caught.payload : undefined;
        setFeedback({
          tone: "err",
          title: "서버 검증 실패",
          message,
          rawPayload: payload !== undefined ? safeStringify(payload) : undefined,
        });
      } finally {
        setBusyKey(null);
      }
    },
    [accessToken, acknowledgePurchaseToken, consumePurchaseToken, loadHistory, onGrantQuota, products, tab],
  );

  const actionablePendingRows = useMemo(
    () => pendingRows.filter((row) => Boolean(row.purchaseToken)),
    [pendingRows],
  );

  const handleBatchResolve = useCallback(async () => {
    if (batchRunningRef.current || actionablePendingRows.length === 0) return;
    if (!accessToken && !bridgeAvailable) {
      setFeedback({
        tone: "warn",
        title: "처리 불가",
        message: "로그인 또는 안드로이드 앱 결제 브리지가 필요합니다.",
      });
      return;
    }

    batchRunningRef.current = true;
    setRawOpen(false);
    const total = actionablePendingRows.length;
    let consumedOnServer = 0;
    let nativeRequested = 0;
    let failed = 0;
    const errors: string[] = [];

    try {
      for (let i = 0; i < total; i += 1) {
        const row = actionablePendingRows[i];
        const token = row.purchaseToken;
        if (!token) continue;
        setBatchProgress({ done: i, total });

        const verifyData = verifyMap[token]?.data ?? (row.serverItem ? toOwnedVerifyData(row.serverItem) : undefined);
        const receipt = extractVerifiedReceipt(verifyData, products);
        const resolvedType: "inapp" | "subscription" =
          receipt?.productType ?? (row.productType === "subscription" ? "subscription" : "inapp");
        const alreadyGranted = Boolean(
          verifyData?.alreadyGranted ?? verifyData?.alreadyProcessed,
        );

        try {
          if (!alreadyGranted && accessToken) {
            const res = await onGrantQuota({ purchaseToken: token });
            const isConsumedNow = isStateConsumed(
              res.isConsumed ?? res.purchaseDetails?.isConsumed,
              res.consumptionState ?? res.purchaseDetails?.consumptionState,
            );
            const isAckedNow = isStateAcknowledged(
              res.isAcknowledged ?? res.purchaseDetails?.isAcknowledged,
              res.acknowledgementState ?? res.purchaseDetails?.acknowledgementState,
            );
            if (isConsumedNow || isAckedNow) {
              consumedTokensRef.current.add(token);
              consumedOnServer += 1;
              setConfirmedVersion((v) => v + 1);
              continue;
            }
          }

          if (bridgeAvailable) {
            const sent =
              resolvedType === "subscription"
                ? acknowledgePurchaseToken(token)
                : consumePurchaseToken(token);
            if (sent) {
              nativeRequested += 1;
              await new Promise((resolve) => window.setTimeout(resolve, 250));
            } else {
              failed += 1;
              errors.push(`${row.orderId || row.sku || `건 ${i + 1}`}: 소모 요청 실패`);
            }
          }
        } catch (caught) {
          failed += 1;
          errors.push(
            `${row.orderId || row.sku || `건 ${i + 1}`}: ${
              caught instanceof Error ? caught.message : "처리 실패"
            }`,
          );
        }
      }

      setBatchProgress({ done: total, total });
      const parts = [
        consumedOnServer > 0 ? `소비 완료 확인 ${consumedOnServer}건` : "",
        nativeRequested > 0 ? `앱 소모·승인 요청 ${nativeRequested}건` : "",
        failed > 0 ? `실패 ${failed}건` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      setFeedback({
        tone: failed > 0 ? "warn" : "ok",
        title: "일괄 처리 요청 완료",
        message: `${parts || "처리할 항목이 없습니다."}${
          nativeRequested > 0
            ? " — 잠시 후 상단 새로고침으로 Google Play 반영 상태를 확인해 주세요."
            : ""
        }`,
        rawPayload: errors.length > 0 ? errors.join("\n") : undefined,
      });
      if (bridgeAvailable) queryOwnedPurchases();
      await loadHistory(tab === "all");
    } finally {
      batchRunningRef.current = false;
      setBatchProgress(null);
    }
  }, [
    accessToken,
    acknowledgePurchaseToken,
    actionablePendingRows,
    bridgeAvailable,
    consumePurchaseToken,
    loadHistory,
    onGrantQuota,
    products,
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
              </div>
              <span className="glossary-sheet-sub">
                {bridgeAvailable
                  ? "미소비·미승인 결제 확인 및 구매 복구"
                  : "서버에 기록된 결제 및 소비 상태 확인"}
              </span>
            </div>
          </div>
          <div className="purchase-history-head-actions">
            <button
              type="button"
              className="drawer-notif-settings-btn"
              disabled={loading}
              onClick={() => {
                if (bridgeAvailable) queryOwnedPurchases();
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
              aria-selected={tab === "pending"}
              className={`purchase-history-tab${tab === "pending" ? " is-active" : ""}`}
              onClick={() => setTab("pending")}
            >
              미처리 ({pendingRows.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "all"}
              className={`purchase-history-tab${tab === "all" ? " is-active" : ""}`}
              onClick={() => setTab("all")}
            >
              전체 내역 ({rows.length})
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
                ? "미처리·미소비 결제가 없습니다."
                : "조회된 결제 내역이 없습니다."}
            </div>
          ) : (
            <div className="purchase-history-list" role="list">
              {visibleRows.map((row) => {
                const token = row.purchaseToken;
                const verifyState = token ? verifyMap[token] : undefined;
                const fallbackData = row.serverItem ? toOwnedVerifyData(row.serverItem) : undefined;
                const verifiedData = verifyState?.data ?? fallbackData;
                const receipt = extractVerifiedReceipt(verifiedData, products);
                const resolvedType: "inapp" | "subscription" =
                  receipt?.productType ??
                  (row.productType === "subscription" ? "subscription" : "inapp");
                const isSub = resolvedType === "subscription";
                const isDone = isSub ? Boolean(row.isAcknowledged) : Boolean(row.isConsumed);
                const alreadyGranted = Boolean(
                  verifiedData?.alreadyGranted ?? verifiedData?.alreadyProcessed,
                );
                const displayTitle = receipt?.title || row.sku || "결제 상품";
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
                        ) : isDone ? (
                          <span className="admin-billing-count-tag">
                            {isSub ? "구독 승인됨" : "소비 완료"}
                          </span>
                        ) : alreadyGranted ? (
                          <span className="admin-billing-count-tag">서버 지급 완료</span>
                        ) : (
                          <span className="admin-billing-state-tag">
                            {isSub ? "구독 보유" : "미소비 결제"}
                          </span>
                        )}
                      </div>
                      {optionSummary && (
                        <span className="magnifier-verified-summary">{optionSummary}</span>
                      )}
                      <span className="admin-billing-product-id">
                        {receipt?.sku || row.sku || "상품 자동 판별"}
                        {orderLabel ? ` · ${orderLabel}` : ""}
                      </span>
                      {timeLabel && (
                        <span className="admin-billing-product-id">{timeLabel}</span>
                      )}
                      {verifyState?.error && (
                        <span className="magnifier-verify-err">{verifyState.error}</span>
                      )}
                    </div>

                    {!isDone && token && (
                      <div className="admin-intent-actions">
                        {!alreadyGranted ? (
                          <button
                            type="button"
                            className="admin-intent-action-btn is-primary"
                            disabled={busyKey !== null || Boolean(verifyState?.loading)}
                            onClick={() =>
                              void handleAction({
                                rowKey: row.key,
                                purchaseToken: token,
                                productType: receipt?.productType ?? row.productType ?? "auto",
                                rawEvent: verifiedData ?? row.raw,
                              })
                            }
                          >
                            {busyKey === row.key ? (
                              <LoaderCircle size={13} className="spin" aria-hidden="true" />
                            ) : null}
                            <span>
                              {verifyState?.error || verifiedData?.ok === false
                                ? "구매 적용 다시 시도"
                                : isSub
                                  ? "구매 적용 + 구독 승인"
                                  : "구매 적용 + 소모 처리"}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="admin-intent-action-btn is-primary"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void handleAction({
                                rowKey: row.key,
                                purchaseToken: token,
                                productType: resolvedType,
                                forceConsumeOnly: true,
                                rawEvent: verifiedData ?? row.raw,
                              })
                            }
                          >
                            {isSub ? "구독 승인만 처리" : "소모만 처리"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {feedback && (
            <div className={`admin-intent-result is-${feedback.tone}`} role="status">
              <div className="admin-intent-result-meta">
                <strong>{feedback.title}</strong>
              </div>
              <p>{feedback.message}</p>
              {feedback.rawPayload && (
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
