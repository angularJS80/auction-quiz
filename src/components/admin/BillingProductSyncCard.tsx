import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  CreditCard,
  Database,
  LoaderCircle,
  ReceiptText,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import {
  adminBatchConsumeIapPurchases,
  adminCleanupIapPurchases,
  apiRequest,
  deleteAdminIapPurchaseById,
  deleteAdminIapPurchases,
  deleteAdminIapRule,
  getAdminIapProducts,
  getAdminIapPurchases,
  getAdminIapRules,
  getAdminIapStatus,
  reloadAdminIapCache,
  syncAdminIapProducts,
  upsertAdminIapRule,
  type AdminBatchConsumePayload,
  type AdminIapProductRecord,
  type AdminIapRuleRecord,
  type AdminIapStatusResponse,
  type AdminPurchaseStatusFilter,
  type AdminPurchasesCleanupPayload,
  type AdminPurchasesCleanupResponse,
  type IapRuleGrantType,
  type IapUnconsumedPurchaseItem,
  type IapUnconsumedSummary,
  type PublicIapPurchaseOption,
} from "../../api";
import type { LeaderboardResponse, LeaderboardUser } from "../../types";
import { parseMagnifierCountFromProductId } from "../../hooks/useAndroidBilling";
import {
  extractBasePlanOptions,
  getPlayFinalizeState,
  isExplicitlyUnacknowledged,
  isRtdnSourced,
  isSameIapKey,
  isStateAcknowledged,
  isStateCanceled,
  isStateConsumed,
  resolveOptionDisplayName,
} from "../../utils/iapPurchase";

type BillingProductSyncCardProps = {
  accessToken?: string;
  compact?: boolean;
  section?: "all" | "products" | "orders";
  onOpenFullSettings?: () => void;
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
  purchaseOptions: PublicIapPurchaseOption[];
  basePlans: PublicIapPurchaseOption[];
  defaultPurchaseOptionId: string | null;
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

      const purchaseOptions = Array.isArray(item.purchaseOptions) ? item.purchaseOptions : [];
      const basePlans = extractBasePlanOptions(item.basePlans);
      const defaultPurchaseOptionId =
        typeof item.defaultPurchaseOptionId === "string" ? item.defaultPurchaseOptionId : null;

      return {
        productId,
        title,
        formattedPrice,
        productType,
        active,
        magnifierCount: parseMagnifierCountFromProductId(productId),
        purchaseOptions,
        basePlans,
        defaultPurchaseOptionId,
        raw: item,
      };
    })
    .filter((item): item is NormalizedIapProduct => item !== null);
}

export function BillingProductSyncCard({
  accessToken,
  compact = false,
  section = "all",
  onOpenFullSettings,
}: BillingProductSyncCardProps) {
  const showProductsSection = section !== "orders";
  const showOrdersSection = !compact && section !== "products";

  const [status, setStatus] = useState<AdminIapStatusResponse | null>(null);
  const [products, setProducts] = useState<NormalizedIapProduct[]>([]);
  const [source, setSource] = useState<"memory" | "db">("memory");
  const [includeInactive, setIncludeInactive] = useState(true);
  const [includeRaw, setIncludeRaw] = useState(false);
  const [loadingAction, setLoadingAction] = useState<null | "refresh" | "sync" | "reload">(null);
  const [lastResult, setLastResult] = useState<ApiActionResult | null>(null);
  const [rawOpen, setRawOpen] = useState(false);
  const [rules, setRules] = useState<AdminIapRuleRecord[]>([]);
  const [ruleBusySku, setRuleBusySku] = useState<string | null>(null);
  const [ruleSku, setRuleSku] = useState("");
  const [ruleQuotaKey, setRuleQuotaKey] = useState("default");
  const [ruleGrantType, setRuleGrantType] = useState<IapRuleGrantType>("count");
  const [ruleGrantValue, setRuleGrantValue] = useState("10");
  const [ruleDescription, setRuleDescription] = useState("");
  const [ruleMessage, setRuleMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [unconsumedUserKey, setUnconsumedUserKey] = useState("");
  const [orderSearchQuery, setOrderSearchQuery] = useState("");
  const [purchaseProductTypeFilter, setPurchaseProductTypeFilter] = useState<"all" | "inapp" | "subscription">("all");
  const [ackFilter, setAckFilter] = useState<"all" | "acked" | "unacked" | "pending_payment">("all");
  const [grantFilter, setGrantFilter] = useState<"all" | "granted" | "ungranted" | "failed">("all");
  const [cancelFilter, setCancelFilter] = useState<"all" | "canceled" | "active">("all");
  const [adminToolsOpen, setAdminToolsOpen] = useState(false);
  const [purchaseRefreshPlay, setPurchaseRefreshPlay] = useState(true);
  const [adminBatchGrantPending, setAdminBatchGrantPending] = useState(true);
  const [deleteAdjustQuota, setDeleteAdjustQuota] = useState(false);
  const [unconsumedLoading, setUnconsumedLoading] = useState(false);
  const [ordersLoadingMore, setOrdersLoadingMore] = useState(false);
  const [purchaseHasMore, setPurchaseHasMore] = useState(false);
  const [unconsumedItems, setUnconsumedItems] = useState<IapUnconsumedPurchaseItem[]>([]);
  const [unconsumedSummary, setUnconsumedSummary] = useState<IapUnconsumedSummary | null>(null);
  const [unconsumedMsg, setUnconsumedMsg] = useState<{ tone: "ok" | "err" | "info"; text: string } | null>(null);
  const [userDirectory, setUserDirectory] = useState<LeaderboardUser[]>([]);
  const [adminBatchBusy, setAdminBatchBusy] = useState<null | "dryRun" | "execute">(null);
  const [adminBatchConfirm, setAdminBatchConfirm] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [cleanupBusy, setCleanupBusy] = useState<null | "dryRun" | "execute">(null);
  const [deleteConsumeOnPlay, setDeleteConsumeOnPlay] = useState(true);
  const [adminBatchConsumeCanceled, setAdminBatchConsumeCanceled] = useState(true);
  const [adminBatchConsumeOnly, setAdminBatchConsumeOnly] = useState(false);
  const [cleanupDbActionOnCanceledFail] = useState<"delete" | "mark_canceled">("delete");
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [deleteBusyKey, setDeleteBusyKey] = useState<string | null>(null);
  const [expandedOrderRowKey, setExpandedOrderRowKey] = useState<string | null>(null);
  const [jsonExpandedRowKey, setJsonExpandedRowKey] = useState<string | null>(null);
  const [copiedJsonKey, setCopiedJsonKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyJson = useCallback(async (copyKey: string, payload: unknown) => {
    const text = typeof payload === "string" ? payload : safeStringify(payload);
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedJsonKey(copyKey);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedJsonKey((cur) => (cur === copyKey ? null : cur));
      }, 1800);
    }
  }, []);

  const fetchRules = useCallback(async () => {
    if (!accessToken || compact || !showProductsSection) return;
    try {
      const res = await getAdminIapRules(accessToken);
      const list = Array.isArray(res.rules)
        ? res.rules
        : Array.isArray(res.items)
          ? res.items
          : [];
      setRules(list);
    } catch {
      // Rules list is optional if table not yet populated.
    }
  }, [accessToken, compact, showProductsSection]);

  useEffect(() => {
    void fetchRules();
  }, [fetchRules]);

  const handleSaveRule = useCallback(async () => {
    const sku = ruleSku.trim();
    if (!accessToken || !sku) {
      setRuleMessage({ tone: "err", text: "SKU를 선택하거나 입력해 주세요." });
      return;
    }
    const parsedNum = Number(ruleGrantValue);
    const requiresPositiveValue = ruleGrantType === "count" || ruleGrantType === "unlimited_days";
    if (requiresPositiveValue && (!Number.isFinite(parsedNum) || parsedNum <= 0)) {
      setRuleMessage({ tone: "err", text: "지급 수량/일수는 1 이상의 숫자로 입력해 주세요." });
      return;
    }
    setRuleBusySku(sku);
    setRuleMessage(null);
    try {
      await upsertAdminIapRule(accessToken, sku, {
        quotaKey: ruleQuotaKey.trim() || "default",
        grantType: ruleGrantType,
        ...(ruleGrantType === "count" ? { grantCount: Math.floor(parsedNum) } : {}),
        ...(ruleGrantType === "unlimited_days" ? { unlimitedDays: Math.floor(parsedNum) } : {}),
        ...(ruleGrantType === "rtdn" ? { grantCount: 0, unlimitedDays: 0 } : {}),
        isActive: true,
        ...(ruleDescription.trim() ? { description: ruleDescription.trim() } : {}),
      });
      await fetchRules();
      setRuleMessage({ tone: "ok", text: `${sku} 지급 규칙을 저장했습니다.` });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : "지급 규칙 저장에 실패했습니다.";
      const isRtdnNotDeployed =
        ruleGrantType === "rtdn" && /granttype|grant_type|unlimited_forever|enum|허용/i.test(rawMessage);
      setRuleMessage({
        tone: "err",
        text: isRtdnNotDeployed
          ? "현재 배포된 백엔드 서버가 grantType 'rtdn'을 아직 허용하지 않습니다. 백엔드 배포 후 다시 시도해 주세요."
          : rawMessage,
      });
    } finally {
      setRuleBusySku(null);
    }
  }, [accessToken, fetchRules, ruleDescription, ruleGrantType, ruleGrantValue, ruleQuotaKey, ruleSku]);

  const handleDeleteRule = useCallback(
    async (sku: string) => {
      if (!accessToken) return;
      setRuleBusySku(sku);
      setRuleMessage(null);
      try {
        await deleteAdminIapRule(accessToken, sku);
        await fetchRules();
        setRuleMessage({ tone: "ok", text: `${sku} 지급 규칙을 삭제했습니다.` });
      } catch (error) {
        setRuleMessage({
          tone: "err",
          text: error instanceof Error ? error.message : "지급 규칙 삭제에 실패했습니다.",
        });
      } finally {
        setRuleBusySku(null);
      }
    },
    [accessToken, fetchRules],
  );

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
    if (!accessToken || !showProductsSection) return;
    void fetchStatusAndProducts(source, includeInactive, includeRaw, true);
  }, [accessToken, fetchStatusAndProducts, includeInactive, includeRaw, showProductsSection, source]);

  useEffect(() => {
    if (!accessToken || !showOrdersSection || showProductsSection) return;
    let cancelled = false;
    void getAdminIapProducts(accessToken, { source: "db", includeInactive: true, includeRaw: false })
      .then((res) => {
        if (!cancelled) setProducts(extractProducts(res));
      })
      .catch(() => {
        // Best-effort catalog lookup to display product/option names in orders.
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, showOrdersSection, showProductsSection]);

  const derivedServerStatus = useMemo<AdminPurchaseStatusFilter>(() => {
    if (cancelFilter === "canceled" && ackFilter === "all" && grantFilter === "all") {
      return "canceled";
    }
    if (ackFilter === "unacked" && grantFilter === "all" && cancelFilter !== "canceled") {
      return "unacknowledged";
    }
    if (ackFilter === "pending_payment" && grantFilter === "all" && cancelFilter !== "canceled") {
      return "pending_payment";
    }
    if (grantFilter === "failed" && ackFilter === "all" && cancelFilter !== "canceled") {
      return "failed";
    }
    return "all";
  }, [ackFilter, cancelFilter, grantFilter]);

  const loadAdminPurchases = useCallback(
    async (options: {
      offset?: number;
      append?: boolean;
      targetUserKey?: string;
      recordResult?: boolean;
    } = {}) => {
      if (!accessToken || !showOrdersSection) return;
      const offset = options.offset ?? 0;
      const append = options.append ?? false;
      const userKey = (options.targetUserKey ?? unconsumedUserKey).trim();
      const recordResult = options.recordResult ?? true;

      if (append) {
        setOrdersLoadingMore(true);
      } else {
        setUnconsumedLoading(true);
        setUnconsumedMsg(null);
        setAdminBatchConfirm(false);
        setConfirmBatchDelete(false);
        setConfirmDeleteKey(null);
        setSelectedRowKeys([]);
      }

      try {
        const res = await getAdminIapPurchases(accessToken, {
          userKey: userKey || undefined,
          productType: purchaseProductTypeFilter,
          status: derivedServerStatus,
          includePendingGrant: true,
          includeToken: true,
          refreshPlay: purchaseRefreshPlay,
          limit: 100,
          offset,
        });
        const list = Array.isArray(res.purchases)
          ? res.purchases
          : Array.isArray(res.unconsumed)
            ? res.unconsumed
            : Array.isArray(res.items)
              ? res.items
              : [];

        setUnconsumedItems((prev) => (append ? [...prev, ...list] : list));
        setUnconsumedSummary(res.summary ?? null);
        setPurchaseHasMore(Boolean(res.hasMore));

        const sumParts = [
          typeof res.summary?.pendingGrantCount === "number" && res.summary.pendingGrantCount > 0
            ? `미지급 ${res.summary.pendingGrantCount}`
            : "",
          typeof res.summary?.unacknowledgedCount === "number"
            ? `미승인 ${res.summary.unacknowledgedCount}`
            : "",
          typeof res.summary?.unconsumedCount === "number"
            ? `지급 미완료 ${res.summary.unconsumedCount}`
            : "",
          typeof res.summary?.failedCount === "number"
            ? `실패 ${res.summary.failedCount}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ");

        const loadedCount = append ? unconsumedItems.length + list.length : list.length;
        setUnconsumedMsg({
          tone: "ok",
          text: `${userKey ? `${userKey} ` : ""}주문 ${loadedCount}건을 조회했습니다.${sumParts ? ` (${sumParts})` : ""}`,
        });
        if (recordResult) {
          setLastResult({
            endpoint: "GET /api/admin/iap/purchases",
            at: formatNowTime(),
            tone: "ok",
            message: `주문내역 ${list.length}건 수신${sumParts ? ` · ${sumParts}` : ""}`,
            rawPayload: safeStringify(res),
          });
        }
      } catch (caught) {
        const text =
          caught instanceof Error ? caught.message : "주문 내역 조회에 실패했습니다.";
        setUnconsumedMsg({ tone: "err", text });
        if (recordResult) {
          setLastResult({
            endpoint: "GET /api/admin/iap/purchases",
            at: formatNowTime(),
            tone: "err",
            message: text,
          });
        }
      } finally {
        setUnconsumedLoading(false);
        setOrdersLoadingMore(false);
      }
    },
    [
      accessToken,
      derivedServerStatus,
      purchaseProductTypeFilter,
      purchaseRefreshPlay,
      showOrdersSection,
      unconsumedItems.length,
      unconsumedUserKey,
    ],
  );

  useEffect(() => {
    if (!accessToken || !showOrdersSection) return;
    let cancelled = false;
    void apiRequest<LeaderboardResponse>("/api/rank/leaderboard?includeAnonymous=true&limit=200")
      .then((res) => {
        if (!cancelled && Array.isArray(res.leaderboard)) {
          setUserDirectory(res.leaderboard);
        }
      })
      .catch(() => {
        // Leaderboard user directory is best-effort enrichment.
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, showOrdersSection]);

  useEffect(() => {
    if (!accessToken || !showOrdersSection) return;
    void loadAdminPurchases({ offset: 0, append: false, recordResult: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, showOrdersSection, unconsumedUserKey, derivedServerStatus, purchaseProductTypeFilter, purchaseRefreshPlay]);

  const userDirectoryMap = useMemo(() => {
    const map = new Map<string, LeaderboardUser>();
    for (const user of userDirectory) {
      if (user.userKey) {
        map.set(user.userKey, user);
      }
    }
    return map;
  }, [userDirectory]);

  const getOrderUserDisplay = useCallback(
    (item: IapUnconsumedPurchaseItem): { displayName: string; provider: string | null; isAnonymous: boolean } => {
      const userKey = item.userKey?.trim() || "";
      const fromDirectory = userKey ? userDirectoryMap.get(userKey) : undefined;
      const itemRecord = asRecord(item);
      const rawName = readFirstString([itemRecord], ["displayName", "nickname", "userName", "email"]);
      const displayName =
        fromDirectory?.displayName?.trim() ||
        rawName ||
        (fromDirectory?.isAnonymous ? "익명 사용자" : "");
      return {
        displayName,
        provider: fromDirectory?.provider ?? null,
        isAnonymous: Boolean(fromDirectory?.isAnonymous),
      };
    },
    [userDirectoryMap],
  );

  const matchingUserSuggestions = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    if (!q || unconsumedUserKey.trim()) return [];
    const seen = new Set<string>();
    const results: Array<{ userKey: string; displayName: string; provider?: string | null }> = [];

    for (const user of userDirectory) {
      const key = user.userKey?.trim();
      if (!key || seen.has(key)) continue;
      const name = (user.displayName ?? "").trim();
      if (key.toLowerCase().includes(q) || name.toLowerCase().includes(q)) {
        seen.add(key);
        results.push({
          userKey: key,
          displayName: name || (user.isAnonymous ? "익명 사용자" : key),
          provider: user.provider,
        });
      }
      if (results.length >= 6) return results;
    }

    for (const item of unconsumedItems) {
      const key = item.userKey?.trim();
      if (!key || seen.has(key)) continue;
      const info = getOrderUserDisplay(item);
      if (key.toLowerCase().includes(q) || info.displayName.toLowerCase().includes(q)) {
        seen.add(key);
        results.push({
          userKey: key,
          displayName: info.displayName || key,
          provider: info.provider,
        });
      }
      if (results.length >= 6) break;
    }
    return results;
  }, [getOrderUserDisplay, orderSearchQuery, unconsumedItems, unconsumedUserKey, userDirectory]);

  const orderEntries = useMemo(() => {
    return unconsumedItems.map((item, idx) => {
      const sku = item.sku ?? item.productId ?? "";
      const catalogMatch = sku
        ? products.find((p) => p.productId === sku) ?? products.find((p) => isSameIapKey(p.productId, sku))
        : undefined;
      const rawOrderTitle = [
        item.productTitle,
        item.product?.title,
        catalogMatch?.title,
      ].find(
        (v): v is string =>
          typeof v === "string" && v.trim().length > 0 && (!sku || v.trim() !== sku),
      );
      const title = rawOrderTitle?.trim() || "결제 상품";
      const tokenMask = item.maskedPurchaseToken ?? item.purchaseToken ?? "-";
      const itemRecord = asRecord(item);
      const logId =
        typeof item.logId === "number"
          ? item.logId
          : typeof item.id === "number" && item.recordType !== "purchase"
            ? item.id
            : null;
      const purchaseId =
        typeof item.purchaseId === "number"
          ? item.purchaseId
          : typeof (itemRecord?.purchase_id ?? (item as Record<string, unknown>).purchaseId) === "number"
            ? ((itemRecord?.purchase_id ?? (item as Record<string, unknown>).purchaseId) as number)
            : typeof item.id === "number" && (item.recordType === "purchase" || typeof item.purchaseToken === "string")
              ? item.id
              : null;
      const pendingId =
        typeof item.pendingId === "number"
          ? item.pendingId
          : typeof (itemRecord?.pending_id ?? (item as Record<string, unknown>).pendingId) === "number"
            ? ((itemRecord?.pending_id ?? (item as Record<string, unknown>).pendingId) as number)
            : logId !== null && logId < 0
              ? Math.abs(logId)
              : null;
      const rowKey = String(logId ?? purchaseId ?? item.orderId ?? `${tokenMask}-${idx}`);
      const pd = item.purchaseDetails ?? null;
      const finalize = getPlayFinalizeState(item);
      const rawConsumptionState = item.consumptionState ?? pd?.consumptionState ?? null;
      const rawAckState = item.acknowledgementState ?? pd?.acknowledgementState ?? null;
      const rawAckStatus = item.acknowledgementStatus ?? null;
      const rawPlayFinalizeStatus =
        finalize.status ??
        (typeof item.playFinalizeStatus === "string" ? item.playFinalizeStatus : null);
      const rawPlayFinalizeError =
        (typeof item.playFinalizeError === "string" && item.playFinalizeError.trim()) ||
        finalize.reason ||
        finalize.error ||
        null;

      const isConsumed = isStateConsumed(item.isConsumed ?? pd?.isConsumed, rawConsumptionState);
      const isAcked = isStateAcknowledged(
        item.isAcknowledged ?? pd?.isAcknowledged,
        rawAckState,
        rawAckStatus,
      );
      const isUnacked = isExplicitlyUnacknowledged(
        item.isAcknowledged ?? pd?.isAcknowledged,
        rawAckState,
        rawAckStatus,
      );
      const isCanceled = isStateCanceled(item);
      const userInfo = getOrderUserDisplay(item);
      const rawLedgerStatus = readFirstString([itemRecord], ["status", "ledgerStatus"])?.toLowerCase() ?? null;
      const isPendingPayment = rawLedgerStatus === "pending_payment";
      const grantedCount = readFirstNumber([itemRecord], ["grantedCount", "granted"]);
      const unlimitedDays = readFirstNumber([itemRecord], ["unlimitedDays", "unlimited_days"]);
      const grantType = readFirstString([itemRecord], ["grantType", "grant_type"]);
      const quotaSummary =
        grantType === "rtdn"
          ? "RTDN 구독 무제한"
          : grantType === "unlimited_forever"
            ? "영구 무제한"
            : unlimitedDays
              ? `${unlimitedDays}일 무제한`
              : grantedCount !== null
                ? `+${grantedCount}회`
                : null;
      const rawOptionId = item.purchaseOptionId || item.basePlanId || null;
      const explicitOptionName = [
        item.selectedOption?.title,
        item.selectedOption?.name,
        item.selectedOption?.label,
      ].find(
        (v): v is string =>
          typeof v === "string" &&
          v.trim().length > 0 &&
          (!rawOptionId || v.trim().toLowerCase() !== rawOptionId.toLowerCase()),
      );
      const optionLabel =
        explicitOptionName?.trim() ||
        resolveOptionDisplayName(
          catalogMatch
            ? {
                sku: catalogMatch.productId,
                title: catalogMatch.title,
                purchaseOptions: catalogMatch.purchaseOptions,
                basePlans: catalogMatch.basePlans,
              }
            : null,
          rawOptionId,
        ) ||
        resolveOptionDisplayName(item.product, rawOptionId) ||
        null;
      const isSub = item.productType === "subscription";
      const productTypeLabel =
        isSub ? "구독" : item.productType === "inapp" ? "일회성" : item.productType ?? null;

      const hasPlaySyncGap =
        rawAckState === null &&
        rawAckStatus === null &&
        rawPlayFinalizeStatus === null &&
        !isAcked &&
        (!isSub ? !isConsumed : true);

      const isPendingGrant =
        item.recordType === "pending_grant" ||
        item.alreadyGranted === false ||
        (logId !== null && logId < 0);

      const isFinalizeFailed =
        finalize.failed || finalize.needsRetry || Boolean(rawPlayFinalizeError);

      const ackBadge: { label: string; tone: "ok" | "warn" | "off" | "muted" } = isCanceled
        ? { label: "취소됨", tone: "off" }
        : isPendingPayment
          ? { label: "결제 대기", tone: "warn" }
          : isAcked
            ? { label: "승인완료", tone: "ok" }
            : isUnacked || (isSub && !hasPlaySyncGap)
              ? { label: "미승인", tone: "warn" }
              : { label: "확인 전", tone: "muted" };

      const grantBadge: { label: string; tone: "ok" | "warn" | "off" | "muted" } = isSub
        ? { label: "구독", tone: isAcked && !isCanceled ? "ok" : "muted" }
        : isCanceled
          ? { label: isConsumed ? "지급완료" : "해당없음", tone: isConsumed ? "muted" : "off" }
          : isPendingGrant
            ? { label: "미지급", tone: "off" }
            : isConsumed
              ? { label: "지급완료", tone: "ok" }
              : finalize.unprocessed && !isFinalizeFailed
                ? { label: "지급 대기", tone: "warn" }
                : { label: "미지급", tone: "warn" };

      const isFromRtdn = isRtdnSourced(item);
      const extraBadges: Array<{ label: string; tone: "ok" | "warn" | "off" }> = [];
      if (isFromRtdn) {
        extraBadges.push({ label: "실시간 알림(RTDN)", tone: "ok" });
      }
      if (isFinalizeFailed) {
        extraBadges.push({
          label: `지급 실패${finalize.retryCount > 0 ? ` (${finalize.retryCount}회)` : ""}`,
          tone: "off",
        });
      }
      if (isCanceled) {
        extraBadges.push({ label: "취소·환불", tone: "off" });
      } else if (hasPlaySyncGap && !isPendingGrant && !isPendingPayment) {
        extraBadges.push({ label: "스토어 확인 필요", tone: "warn" });
      } else if (finalize.unprocessed && !isFinalizeFailed && !isPendingGrant && !isPendingPayment) {
        extraBadges.push({ label: "후처리 대기", tone: "warn" });
      }

      const canDelete =
        logId !== null ||
        Boolean(item.orderId) ||
        (typeof item.purchaseToken === "string" && item.purchaseToken.trim().length > 0);

      return {
        item,
        sku,
        title,
        optionLabel,
        rawOptionId,
        quotaSummary,
        productTypeLabel,
        isSub,
        tokenMask,
        logId,
        purchaseId,
        pendingId,
        rowKey,
        userInfo,
        rawConsumptionState,
        rawAckState,
        rawAckStatus,
        rawPlayFinalizeStatus,
        rawPlayFinalizeError,
        isConsumed,
        isAcked,
        isUnacked,
        isCanceled,
        isPendingPayment,
        isPendingGrant,
        isFinalizeFailed,
        ackBadge,
        grantBadge,
        extraBadges,
        canDelete,
      };
    });
  }, [getOrderUserDisplay, products, unconsumedItems]);

  const filteredOrderEntries = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    return orderEntries.filter((entry) => {
      if (cancelFilter === "canceled" && !entry.isCanceled) return false;
      if (cancelFilter === "active" && entry.isCanceled) return false;

      if (ackFilter === "acked" && !entry.isAcked) return false;
      if (ackFilter === "pending_payment" && !entry.isPendingPayment) return false;
      if (
        ackFilter === "unacked" &&
        (entry.isAcked || entry.isPendingPayment || entry.isCanceled)
      ) {
        return false;
      }

      if (grantFilter === "failed" && !entry.isFinalizeFailed) return false;
      if (grantFilter === "granted") {
        const isGranted = !entry.isCanceled && (entry.isSub ? entry.isAcked : !entry.isPendingGrant && entry.isConsumed);
        if (!isGranted) return false;
      }
      if (grantFilter === "ungranted") {
        const isUngranted = !entry.isCanceled && (entry.isPendingGrant || (!entry.isSub && !entry.isConsumed));
        if (!isUngranted) return false;
      }

      if (!q) return true;
      const fields = [
        entry.item.userKey ?? "",
        entry.userInfo.displayName,
        entry.item.orderId ?? "",
        entry.sku,
        entry.title,
        entry.optionLabel ?? "",
        entry.rawOptionId ?? "",
        String(entry.logId ?? ""),
        entry.item.maskedPurchaseToken ?? "",
        entry.item.purchaseToken ?? "",
      ];
      return fields.some((field) => field.toLowerCase().includes(q));
    });
  }, [ackFilter, cancelFilter, grantFilter, orderEntries, orderSearchQuery]);

  const hasActiveOrderFilter =
    purchaseProductTypeFilter !== "all" ||
    ackFilter !== "all" ||
    grantFilter !== "all" ||
    cancelFilter !== "all";

  const selectedEntries = useMemo(() => {
    if (selectedRowKeys.length === 0) return [];
    const set = new Set(selectedRowKeys);
    return orderEntries.filter((entry) => set.has(entry.rowKey));
  }, [orderEntries, selectedRowKeys]);

  const selectedTargets = useMemo(() => {
    const posLogIds: number[] = [];
    const negPendingIds: number[] = [];
    const purchaseIds: number[] = [];
    const purchaseTokens: string[] = [];
    const orderIds: string[] = [];
    let canceledCount = 0;

    for (const entry of selectedEntries) {
      if (entry.isCanceled) canceledCount++;
      if (entry.logId !== null && entry.logId > 0) {
        posLogIds.push(entry.logId);
      }
      if (entry.pendingId !== null && entry.pendingId > 0) {
        negPendingIds.push(entry.pendingId);
      }
      if (entry.purchaseId !== null && entry.purchaseId > 0) {
        purchaseIds.push(entry.purchaseId);
      }
      const token = entry.item.purchaseToken?.trim();
      if (token) {
        purchaseTokens.push(token);
      }
      const oid = entry.item.orderId?.trim();
      if (oid) {
        orderIds.push(oid);
      }
    }

    return {
      posLogIds: Array.from(new Set(posLogIds)),
      negPendingIds: Array.from(new Set(negPendingIds)),
      purchaseIds: Array.from(new Set(purchaseIds)),
      purchaseTokens: Array.from(new Set(purchaseTokens)),
      orderIds: Array.from(new Set(orderIds)),
      canceledCount,
      totalCount: selectedEntries.length,
    };
  }, [selectedEntries]);

  const allVisibleSelected = useMemo(() => {
    return (
      filteredOrderEntries.length > 0 &&
      filteredOrderEntries.every((entry) => selectedRowKeys.includes(entry.rowKey))
    );
  }, [filteredOrderEntries, selectedRowKeys]);

  const handleToggleSelectAllVisible = useCallback(() => {
    if (allVisibleSelected) {
      const visibleKeys = new Set(filteredOrderEntries.map((e) => e.rowKey));
      setSelectedRowKeys((prev) => prev.filter((k) => !visibleKeys.has(k)));
    } else {
      const visibleKeys = filteredOrderEntries.map((e) => e.rowKey);
      setSelectedRowKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
    }
  }, [allVisibleSelected, filteredOrderEntries]);

  const handleBatchCleanup = useCallback(
    async (isDryRun = false) => {
      if (!accessToken || selectedTargets.totalCount === 0) return;
      setCleanupBusy(isDryRun ? "dryRun" : "execute");
      setUnconsumedMsg(null);
      const userKey = unconsumedUserKey.trim();

      const payload: AdminPurchasesCleanupPayload = {
        consumeOnly: true,
        consumeCanceled: true,
        deleteOnPlaySuccess: false,
        dbActionOnCanceledFail: cleanupDbActionOnCanceledFail,
        adjustQuota: deleteAdjustQuota,
        dryRun: isDryRun,
        limit: 100,
        ...(userKey ? { userKey } : {}),
        ...(selectedTargets.posLogIds.length > 0 ? { logIds: selectedTargets.posLogIds } : {}),
        ...(selectedTargets.negPendingIds.length > 0 ? { pendingIds: selectedTargets.negPendingIds } : {}),
        ...(selectedTargets.purchaseIds.length > 0 ? { purchaseIds: selectedTargets.purchaseIds } : {}),
        ...(selectedTargets.purchaseTokens.length > 0 ? { purchaseTokens: selectedTargets.purchaseTokens } : {}),
        ...(selectedTargets.orderIds.length === 1 ? { orderId: selectedTargets.orderIds[0] } : {}),
      };

      try {
        const res = await adminCleanupIapPurchases(accessToken, payload);
        const sum = res.summary;
        const sumDetails = sum
          ? ` (소비 ${sum.consumedCount ?? 0}건 · 정리/삭제 ${sum.deletedCount ?? 0}건 · 취소상태 ${sum.markedCanceledCount ?? 0}건${
              sum.failedCount ? ` · 실패 ${sum.failedCount}건` : ""
            })`
          : "";
        const text =
          res.message ||
          (isDryRun
            ? `소비·정리 미리보기(dryRun) 완료: 대상 ${selectedTargets.totalCount}건${sumDetails}`
            : `선택 ${selectedTargets.totalCount}건의 미소비·취소 소비 및 정리를 완료했습니다.${sumDetails}`);
        setUnconsumedMsg({ tone: "ok", text });
        setLastResult({
          endpoint: `POST /api/admin/iap/purchases/cleanup${isDryRun ? " (dryRun)" : ""}`,
          at: formatNowTime(),
          tone: "ok",
          message: text,
          rawPayload: safeStringify(res),
        });
        setRawOpen(true);
        if (!isDryRun) {
          setSelectedRowKeys([]);
          await loadAdminPurchases({ offset: 0, append: false, recordResult: false });
        }
      } catch (caught) {
        const text =
          caught instanceof Error ? caught.message : "소비·정리 요청에 실패했습니다.";
        setUnconsumedMsg({ tone: "err", text });
        setLastResult({
          endpoint: `POST /api/admin/iap/purchases/cleanup${isDryRun ? " (dryRun)" : ""}`,
          at: formatNowTime(),
          tone: "err",
          message: text,
        });
      } finally {
        setCleanupBusy(null);
      }
    },
    [
      accessToken,
      cleanupDbActionOnCanceledFail,
      deleteAdjustQuota,
      loadAdminPurchases,
      selectedTargets,
      unconsumedUserKey,
    ],
  );

  const handleBatchDelete = useCallback(async () => {
    if (!accessToken || selectedTargets.totalCount === 0) return;
    const userKey = unconsumedUserKey.trim();

    setDeleteBusyKey("batch");
    setConfirmBatchDelete(false);
    setUnconsumedMsg(null);

    const payload = {
      ...(selectedTargets.posLogIds.length > 0 ? { logIds: selectedTargets.posLogIds } : {}),
      ...(selectedTargets.negPendingIds.length > 0 ? { pendingIds: selectedTargets.negPendingIds } : {}),
      ...(selectedTargets.purchaseIds.length > 0 ? { purchaseIds: selectedTargets.purchaseIds } : {}),
      ...(selectedTargets.purchaseTokens.length > 0 ? { purchaseTokens: selectedTargets.purchaseTokens } : {}),
      ...(selectedTargets.orderIds.length === 1 ? { orderId: selectedTargets.orderIds[0] } : {}),
      ...(userKey ? { userKey } : {}),
      adjustQuota: deleteAdjustQuota,
      consumeOnPlay: deleteConsumeOnPlay,
      consumeCanceled: true,
    };

    try {
      const res = await deleteAdminIapPurchases(accessToken, payload);
      const deletedCount = res.deletedCount ?? selectedTargets.totalCount;
      const playConsumeSummary = Array.isArray(res.playConsumeResults)
        ? ` (Google Play 소비 ${res.playConsumeResults.length}건)`
        : "";
      const text =
        res.message ||
        `결제 내역 ${deletedCount}건을 삭제했습니다.${playConsumeSummary}${
          res.quotaAdjusted ? " (지급 횟수 차감 반영)" : ""
        }`;
      setSelectedRowKeys([]);
      setUnconsumedMsg({ tone: "ok", text });
      setLastResult({
        endpoint: "DELETE /api/admin/iap/purchases",
        at: formatNowTime(),
        tone: "ok",
        message: text,
        rawPayload: safeStringify(res),
      });
      await loadAdminPurchases({ offset: 0, append: false, recordResult: false });
    } catch (caught) {
      const text = caught instanceof Error ? caught.message : "선택 삭제에 실패했습니다.";
      setUnconsumedMsg({ tone: "err", text });
      setLastResult({
        endpoint: "DELETE /api/admin/iap/purchases",
        at: formatNowTime(),
        tone: "err",
        message: text,
      });
    } finally {
      setDeleteBusyKey(null);
    }
  }, [
    accessToken,
    deleteAdjustQuota,
    deleteConsumeOnPlay,
    loadAdminPurchases,
    selectedTargets,
    unconsumedUserKey,
  ]);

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
      {showProductsSection && (
        <>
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

          {compact && onOpenFullSettings && (
            <button
              type="button"
              className="admin-intent-action-btn admin-billing-open-rules-btn"
              onClick={onOpenFullSettings}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span>지급 규칙 설정 열기 (SKU)</span>
            </button>
          )}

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
                <div key={product.productId} className="admin-billing-product-group" role="listitem">
                  <div
                    className={`admin-billing-product-item${product.active === false ? " is-inactive" : ""}`}
                  >
                    <div className="admin-billing-product-copy">
                      <div className="admin-billing-product-title-row">
                        <strong>{product.title}</strong>
                        {product.active === false && (
                          <span className="admin-billing-state-tag is-off">비활성</span>
                        )}
                        {product.productType && (
                          <span className="admin-billing-state-tag">
                            {product.productType === "subscription"
                              ? "구독"
                              : product.productType === "inapp"
                                ? "일회성"
                                : product.productType}
                          </span>
                        )}
                        {product.purchaseOptions.length > 0 && (
                          <span className="admin-billing-state-tag">
                            옵션 {product.purchaseOptions.length}
                          </span>
                        )}
                        {product.basePlans.length > 0 && (
                          <span className="admin-billing-state-tag">
                            요금제 {product.basePlans.length}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="admin-billing-product-meta">
                      {product.magnifierCount !== null && (
                        <span className="admin-billing-count-tag">돋보기 {product.magnifierCount}회</span>
                      )}
                      <strong className="admin-billing-product-price">{product.formattedPrice}</strong>
                      {!compact && (
                        <button
                          type="button"
                          className="admin-intent-preset-btn"
                          onClick={() => {
                            setRuleSku(product.productId);
                            const count = parseMagnifierCountFromProductId(product.productId);
                            if (product.productType === "subscription") {
                              setRuleGrantType("rtdn");
                              setRuleGrantValue("0");
                            } else {
                              setRuleGrantType("count");
                              setRuleGrantValue(String(count ?? 10));
                            }
                          }}
                        >
                          규칙 선택
                        </button>
                      )}
                    </div>
                  </div>
                  {(product.purchaseOptions.length > 0 || product.basePlans.length > 0) && (
                    <div className="admin-billing-suboptions">
                      {(product.purchaseOptions.length > 0
                        ? product.purchaseOptions
                        : product.basePlans
                      ).map((opt, idx) => {
                        const optId =
                          opt.purchaseOptionId ||
                          opt.purchase_option_id ||
                          opt.basePlanId ||
                          `opt-${idx}`;
                        const optName = [opt.title, opt.name, opt.label].find(
                          (v): v is string =>
                            typeof v === "string" && v.trim().length > 0 && !isSameIapKey(v, optId),
                        );
                        const state = String(opt.state ?? opt.status ?? "").toUpperCase();
                        const isDefault = Boolean(
                          product.defaultPurchaseOptionId &&
                            isSameIapKey(product.defaultPurchaseOptionId, optId),
                        );
                        const price =
                          typeof opt.formattedPrice === "string" && opt.formattedPrice.trim()
                            ? opt.formattedPrice
                            : "-";
                        return (
                          <div key={optId} className="admin-billing-suboption-row">
                            <span className="admin-billing-product-id">
                              {optName?.trim() || optId}
                              {isDefault ? " · 기본" : ""}
                              {state && state !== "ACTIVE" ? ` · ${state}` : ""}
                            </span>
                            <strong>{price}</strong>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {!compact && (
            <div className="admin-billing-rules-box">
              <div className="admin-intent-test-head">
                <span className="admin-intent-test-title">
                  <span>상품 지급 규칙 (iap_product_rules)</span>
                </span>
              </div>
              {rules.length > 0 && (
                <div className="admin-billing-products" role="list" aria-label="등록된 지급 규칙 목록">
                  {rules.map((rule) => {
                    const grantType = rule.grantType ?? rule.grant_type ?? "count";
                    const grantCount = rule.grantCount ?? rule.grant_count;
                    const unlimitedDays = rule.unlimitedDays ?? rule.unlimited_days;
                    const qKey = rule.quotaKey ?? rule.quota_key ?? "default";
                    const summary =
                      grantType === "rtdn"
                        ? "RTDN 구독 무제한"
                        : grantType === "unlimited_forever"
                          ? "영구 무제한"
                          : grantType === "unlimited_days"
                            ? `${unlimitedDays ?? 0}일 무제한`
                            : `${grantCount ?? 0}회 지급`;
                    const matchedProduct =
                      products.find((p) => p.productId === rule.sku) ??
                      products.find((p) => isSameIapKey(p.productId, rule.sku));
                    const ruleDisplayName =
                      matchedProduct?.title ||
                      (typeof rule.description === "string" && rule.description.trim()) ||
                      "등록 상품";
                    return (
                      <div key={rule.sku} className="admin-billing-product-item" role="listitem">
                        <div className="admin-billing-product-copy">
                          <strong>{ruleDisplayName}</strong>
                          <span className="admin-billing-product-id">
                            {summary}
                            {qKey && qKey !== "default" ? ` · ${qKey}` : ""}
                          </span>
                        </div>
                        <div className="admin-billing-product-meta">
                          <button
                            type="button"
                            className="admin-intent-preset-btn"
                            disabled={ruleBusySku === rule.sku}
                            onClick={() => void handleDeleteRule(rule.sku)}
                            aria-label={`${ruleDisplayName} 규칙 삭제`}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="admin-billing-rule-form">
                <input
                  type="text"
                  className="admin-intent-input"
                  placeholder="SKU (예: quiz_magnifier)"
                  value={ruleSku}
                  onChange={(event) => setRuleSku(event.target.value)}
                />
                <input
                  type="text"
                  className="admin-intent-input"
                  placeholder="quotaKey (기본: default)"
                  value={ruleQuotaKey}
                  onChange={(event) => setRuleQuotaKey(event.target.value)}
                />
                <select
                  className="admin-intent-input"
                  value={ruleGrantType}
                  onChange={(event) => {
                    const nextType = event.target.value as IapRuleGrantType;
                    setRuleGrantType(nextType);
                    if (nextType === "rtdn" || nextType === "unlimited_forever") {
                      setRuleGrantValue("0");
                    } else if (!Number(ruleGrantValue) || Number(ruleGrantValue) <= 0) {
                      setRuleGrantValue(nextType === "count" ? "10" : "30");
                    }
                  }}
                >
                  <option value="count">횟수 지급 (count)</option>
                  <option value="rtdn">RTDN 구독 무제한 (rtdn)</option>
                  <option value="unlimited_days">기간 무제한 (unlimited_days)</option>
                  <option value="unlimited_forever">영구 무제한 (unlimited_forever)</option>
                </select>
                {(ruleGrantType === "count" || ruleGrantType === "unlimited_days") && (
                  <input
                    type="number"
                    min={1}
                    className="admin-intent-input"
                    placeholder={ruleGrantType === "count" ? "지급 횟수" : "무제한 일수"}
                    value={ruleGrantValue}
                    onChange={(event) => setRuleGrantValue(event.target.value)}
                  />
                )}
                <input
                  type="text"
                  className="admin-intent-input"
                  placeholder="설명 (선택)"
                  value={ruleDescription}
                  onChange={(event) => setRuleDescription(event.target.value)}
                />
                <button
                  type="button"
                  className="admin-intent-action-btn is-primary"
                  disabled={!accessToken || ruleBusySku !== null}
                  onClick={() => void handleSaveRule()}
                >
                  {ruleBusySku ? <LoaderCircle size={13} className="spin" /> : <Save size={13} />}
                  <span>규칙 저장</span>
                </button>
              </div>
              {ruleMessage && (
                <p className={`admin-billing-rule-msg is-${ruleMessage.tone}`}>{ruleMessage.text}</p>
              )}
            </div>
          )}
        </>
      )}

      {showOrdersSection && (
        <div className={section === "orders" ? "admin-billing-orders-panel" : "admin-billing-rules-box"}>
          <div className="admin-intent-test-head">
            <span className="admin-intent-test-title">
              <ReceiptText size={14} aria-hidden="true" />
              <span>사용자 전체 주문내역 (admin)</span>
            </span>
            <span className={`version-badge ${unconsumedLoading ? "is-old" : "is-current"}`}>
              {unconsumedLoading
                ? "조회 중"
                : hasActiveOrderFilter || orderSearchQuery.trim()
                  ? `${filteredOrderEntries.length} / ${unconsumedItems.length}건`
                  : `${unconsumedItems.length}건`}
            </span>
          </div>
          {section === "orders" && (
            <p className="admin-intent-test-desc">
              승인·지급·취소 상태별로 필터링하고 항목을 눌러 주문 상세·처리 액션을 펼쳐볼 수 있습니다.
            </p>
          )}

          <div className="admin-billing-order-search-wrap">
            <div className="admin-billing-order-search-row">
              <div className="admin-billing-search-input-box">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  className="admin-intent-input admin-billing-search-input"
                  placeholder="사용자 닉네임 · userKey · 주문번호 · 상품명 검색"
                  value={orderSearchQuery}
                  onChange={(event) => setOrderSearchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      const trimmed = orderSearchQuery.trim();
                      if (!trimmed) return;
                      event.preventDefault();
                      if (matchingUserSuggestions.length === 1) {
                        setUnconsumedUserKey(matchingUserSuggestions[0].userKey);
                        setOrderSearchQuery("");
                      } else {
                        setUnconsumedUserKey(trimmed);
                      }
                    }
                  }}
                />
                {(orderSearchQuery || unconsumedUserKey) && (
                  <button
                    type="button"
                    className="admin-intent-preset-btn"
                    onClick={() => {
                      setOrderSearchQuery("");
                      setUnconsumedUserKey("");
                      setAdminBatchConfirm(false);
                      setConfirmBatchDelete(false);
                    }}
                  >
                    <X size={12} aria-hidden="true" />
                    <span>전체</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                className="admin-intent-action-btn is-primary admin-billing-refresh-compact"
                disabled={!accessToken || unconsumedLoading || ordersLoadingMore || adminBatchBusy !== null || deleteBusyKey !== null}
                onClick={() => void loadAdminPurchases({ offset: 0, append: false, recordResult: true })}
                title="주문 내역 새로고침"
              >
                {unconsumedLoading ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
                <span>새로고침</span>
              </button>
            </div>

            {orderSearchQuery.trim() && !unconsumedUserKey && (
              <div className="admin-billing-user-chips" role="group" aria-label="일치하는 사용자 바로 선택">
                {matchingUserSuggestions.map((candidate) => (
                  <button
                    key={candidate.userKey}
                    type="button"
                    className="admin-billing-user-chip"
                    onClick={() => {
                      setUnconsumedUserKey(candidate.userKey);
                      setOrderSearchQuery("");
                    }}
                  >
                    <UserCheck size={11} aria-hidden="true" />
                    <span>{candidate.displayName}</span>
                    <small>{candidate.userKey}</small>
                  </button>
                ))}
                <button
                  type="button"
                  className="admin-billing-user-chip is-server"
                  onClick={() => {
                    setUnconsumedUserKey(orderSearchQuery.trim());
                    setOrderSearchQuery("");
                  }}
                >
                  <Search size={11} aria-hidden="true" />
                  <span>&quot;{orderSearchQuery.trim()}&quot; userKey 서버 조회</span>
                </button>
              </div>
            )}

            {unconsumedUserKey.trim() && (
              <div className="admin-billing-active-user-bar">
                <span>
                  선택된 사용자: <strong>{userDirectoryMap.get(unconsumedUserKey.trim())?.displayName || unconsumedUserKey.trim()}</strong>{" "}
                  <code>{unconsumedUserKey.trim()}</code>
                </span>
                <button
                  type="button"
                  className="admin-intent-preset-btn"
                  onClick={() => {
                    setUnconsumedUserKey("");
                    setAdminBatchConfirm(false);
                    setConfirmBatchDelete(false);
                  }}
                >
                  전체 유저 보기
                </button>
              </div>
            )}
          </div>

          <div className="admin-billing-filter-grid" role="group" aria-label="주문 내역 상태 필터">
            <select
              className="admin-intent-input"
              aria-label="상품 유형 필터"
              value={purchaseProductTypeFilter}
              onChange={(event) =>
                setPurchaseProductTypeFilter(event.target.value as "all" | "inapp" | "subscription")
              }
            >
              <option value="all">상품: 전체</option>
              <option value="inapp">상품: 일회성</option>
              <option value="subscription">상품: 구독</option>
            </select>
            <select
              className="admin-intent-input"
              aria-label="승인 상태 필터"
              value={ackFilter}
              onChange={(event) =>
                setAckFilter(event.target.value as "all" | "acked" | "unacked" | "pending_payment")
              }
            >
              <option value="all">승인: 전체</option>
              <option value="acked">승인: 승인완료</option>
              <option value="unacked">승인: 미승인</option>
              <option value="pending_payment">승인: 결제 대기</option>
            </select>
            <select
              className="admin-intent-input"
              aria-label="지급 상태 필터"
              value={grantFilter}
              onChange={(event) =>
                setGrantFilter(event.target.value as "all" | "granted" | "ungranted" | "failed")
              }
            >
              <option value="all">지급: 전체</option>
              <option value="granted">지급: 지급완료</option>
              <option value="ungranted">지급: 미지급</option>
              <option value="failed">지급: 실패</option>
            </select>
            <select
              className="admin-intent-input"
              aria-label="취소 상태 필터"
              value={cancelFilter}
              onChange={(event) =>
                setCancelFilter(event.target.value as "all" | "canceled" | "active")
              }
            >
              <option value="all">취소: 전체</option>
              <option value="canceled">취소: 취소만</option>
              <option value="active">취소: 취소 제외</option>
            </select>
          </div>

          <div className="admin-billing-tools-accordion">
            <button
              type="button"
              className={`admin-billing-tools-trigger${adminToolsOpen ? " is-open" : ""}`}
              onClick={() => setAdminToolsOpen((prev) => !prev)}
              aria-expanded={adminToolsOpen}
            >
              <span className="admin-billing-tools-trigger-left">
                <SlidersHorizontal size={13} aria-hidden="true" />
                <span>일괄 정리 · 조회 옵션</span>
                <span className="admin-billing-state-tag">
                  {purchaseRefreshPlay ? "Play 최신 갱신" : "DB 캐시 조회"}
                </span>
              </span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>

            {adminToolsOpen && (
              <div className="admin-billing-tools-body">
                <div className="admin-billing-tools-checks">
                  <label className="admin-billing-check">
                    <input
                      type="checkbox"
                      checked={purchaseRefreshPlay}
                      onChange={(event) => setPurchaseRefreshPlay(event.target.checked)}
                    />
                    <span>Google Play 최신 갱신</span>
                  </label>
                  <label className="admin-billing-check">
                    <input
                      type="checkbox"
                      checked={adminBatchGrantPending}
                      onChange={(event) => setAdminBatchGrantPending(event.target.checked)}
                    />
                    <span>미지급 건 횟수 지급 (grantPending)</span>
                  </label>
                  <label className="admin-billing-check">
                    <input
                      type="checkbox"
                      checked={adminBatchConsumeCanceled}
                      onChange={(event) => setAdminBatchConsumeCanceled(event.target.checked)}
                    />
                    <span>취소 건도 Play 소비 시도 (consumeCanceled)</span>
                  </label>
                  <label className="admin-billing-check">
                    <input
                      type="checkbox"
                      checked={adminBatchConsumeOnly}
                      onChange={(event) => setAdminBatchConsumeOnly(event.target.checked)}
                    />
                    <span>단독 소비만 실행 (횟수 미지급, consumeOnly)</span>
                  </label>
                  <label className="admin-billing-check">
                    <input
                      type="checkbox"
                      checked={deleteConsumeOnPlay}
                      onChange={(event) => setDeleteConsumeOnPlay(event.target.checked)}
                    />
                    <span>삭제 시 Play 소비 선행 (consumeOnPlay)</span>
                  </label>
                  <label className="admin-billing-check">
                    <input
                      type="checkbox"
                      checked={deleteAdjustQuota}
                      onChange={(event) => setDeleteAdjustQuota(event.target.checked)}
                    />
                    <span>삭제 시 지급 횟수도 차감 (adjustQuota)</span>
                  </label>
                </div>

                <div className="admin-billing-tools-actions">
                  <button
                    type="button"
                    className="admin-intent-action-btn"
                    disabled={!accessToken || unconsumedLoading || adminBatchBusy !== null || cleanupBusy !== null || deleteBusyKey !== null}
                    onClick={() => {
                      if (!accessToken) return;
                      setAdminBatchBusy("dryRun");
                      setAdminBatchConfirm(false);
                      setConfirmBatchDelete(false);
                      setUnconsumedMsg(null);
                      const userKey = unconsumedUserKey.trim();
                      void adminBatchConsumeIapPurchases(accessToken, {
                        mode: "both",
                        dryRun: true,
                        grantPending: adminBatchGrantPending,
                        consumeOnly: adminBatchConsumeOnly,
                        consumeCanceled: adminBatchConsumeCanceled,
                        limit: 50,
                        ...(userKey ? { userKey } : {}),
                        ...(selectedTargets.posLogIds.length > 0 ? { logIds: selectedTargets.posLogIds } : {}),
                        ...(selectedTargets.negPendingIds.length > 0 ? { pendingIds: selectedTargets.negPendingIds } : {}),
                        ...(selectedTargets.purchaseIds.length > 0 ? { purchaseIds: selectedTargets.purchaseIds } : {}),
                        ...(selectedTargets.purchaseTokens.length > 0 ? { purchaseTokens: selectedTargets.purchaseTokens } : {}),
                      })
                        .then((res) => {
                          const text =
                            res.message || "일괄 정리 대상 미리보기(dryRun)를 완료했습니다. 원본 JSON에서 대상을 확인해 주세요.";
                          setUnconsumedMsg({ tone: "info", text });
                          setLastResult({
                            endpoint: "POST /api/admin/iap/purchases/consume (dryRun)",
                            at: formatNowTime(),
                            tone: "info",
                            message: text,
                            rawPayload: safeStringify(res),
                          });
                          setRawOpen(true);
                        })
                        .catch((caught) => {
                          const text =
                            caught instanceof Error ? caught.message : "미리보기(dryRun) 요청에 실패했습니다.";
                          setUnconsumedMsg({ tone: "err", text });
                          setLastResult({
                            endpoint: "POST /api/admin/iap/purchases/consume (dryRun)",
                            at: formatNowTime(),
                            tone: "err",
                            message: text,
                          });
                        })
                        .finally(() => setAdminBatchBusy(null));
                    }}
                  >
                    {adminBatchBusy === "dryRun" ? <LoaderCircle size={13} className="spin" /> : null}
                    <span>미리보기 (dryRun)</span>
                  </button>
                  {!adminBatchConfirm ? (
                    <button
                      type="button"
                      className="admin-intent-action-btn"
                      disabled={!accessToken || unconsumedLoading || adminBatchBusy !== null || cleanupBusy !== null || deleteBusyKey !== null}
                      onClick={() => {
                        setConfirmBatchDelete(false);
                        setAdminBatchConfirm(true);
                      }}
                    >
                      {adminBatchBusy === "execute" ? <LoaderCircle size={13} className="spin" /> : null}
                      <span>일괄 정리 실행</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="admin-intent-action-btn is-primary"
                        disabled={!accessToken || adminBatchBusy !== null}
                        onClick={() => {
                          if (!accessToken) return;
                          setAdminBatchBusy("execute");
                          setAdminBatchConfirm(false);
                          setUnconsumedMsg(null);
                          const userKey = unconsumedUserKey.trim();
                          void adminBatchConsumeIapPurchases(accessToken, {
                            mode: "both",
                            grantPending: adminBatchGrantPending,
                            consumeOnly: adminBatchConsumeOnly,
                            consumeCanceled: adminBatchConsumeCanceled,
                            limit: 50,
                            ...(userKey ? { userKey } : {}),
                            ...(selectedTargets.posLogIds.length > 0 ? { logIds: selectedTargets.posLogIds } : {}),
                            ...(selectedTargets.negPendingIds.length > 0 ? { pendingIds: selectedTargets.negPendingIds } : {}),
                            ...(selectedTargets.purchaseIds.length > 0 ? { purchaseIds: selectedTargets.purchaseIds } : {}),
                            ...(selectedTargets.purchaseTokens.length > 0 ? { purchaseTokens: selectedTargets.purchaseTokens } : {}),
                          })
                            .then((res) => {
                              const text =
                                res.message ||
                                "미승인·미지급 결제 일괄 정리를 완료했습니다. 원본 JSON에서 결과를 확인해 주세요.";
                              setUnconsumedMsg({ tone: "ok", text });
                              setLastResult({
                                endpoint: "POST /api/admin/iap/purchases/consume",
                                at: formatNowTime(),
                                tone: "ok",
                                message: text,
                                rawPayload: safeStringify(res),
                              });
                              setRawOpen(true);
                              return loadAdminPurchases({ offset: 0, append: false, recordResult: false });
                            })
                            .catch((caught) => {
                              const text =
                                caught instanceof Error ? caught.message : "일괄 정리 실행에 실패했습니다.";
                              setUnconsumedMsg({ tone: "err", text });
                              setLastResult({
                                endpoint: "POST /api/admin/iap/purchases/consume",
                                at: formatNowTime(),
                                tone: "err",
                                message: text,
                              });
                            })
                            .finally(() => setAdminBatchBusy(null));
                        }}
                      >
                        {adminBatchBusy === "execute" ? <LoaderCircle size={13} className="spin" /> : null}
                        <span>
                          정말 실행 (mode: both{adminBatchGrantPending ? " · 지급 포함" : ""}{adminBatchConsumeCanceled ? " · 취소건 포함" : ""})
                        </span>
                      </button>
                      <button
                        type="button"
                        className="admin-intent-preset-btn"
                        onClick={() => setAdminBatchConfirm(false)}
                      >
                        취소
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    className="admin-intent-action-btn"
                    disabled={!accessToken || unconsumedLoading || cleanupBusy !== null || adminBatchBusy !== null || deleteBusyKey !== null}
                    onClick={() => {
                      if (!accessToken) return;
                      setCleanupBusy("execute");
                      setUnconsumedMsg(null);
                      const userKey = unconsumedUserKey.trim();
                      void adminCleanupIapPurchases(accessToken, {
                        consumeOnly: true,
                        consumeCanceled: true,
                        dbActionOnCanceledFail: cleanupDbActionOnCanceledFail,
                        adjustQuota: deleteAdjustQuota,
                        limit: 100,
                        ...(userKey ? { userKey } : {}),
                        ...(selectedTargets.posLogIds.length > 0 ? { logIds: selectedTargets.posLogIds } : {}),
                        ...(selectedTargets.negPendingIds.length > 0 ? { pendingIds: selectedTargets.negPendingIds } : {}),
                        ...(selectedTargets.purchaseIds.length > 0 ? { purchaseIds: selectedTargets.purchaseIds } : {}),
                        ...(selectedTargets.purchaseTokens.length > 0 ? { purchaseTokens: selectedTargets.purchaseTokens } : {}),
                      })
                        .then((res) => {
                          const sum = res.summary;
                          const sumDetails = sum
                            ? ` (소비 ${sum.consumedCount ?? 0}건 · 정리/삭제 ${sum.deletedCount ?? 0}건 · 취소상태 ${sum.markedCanceledCount ?? 0}건${
                                sum.failedCount ? ` · 실패 ${sum.failedCount}건` : ""
                              })`
                            : "";
                          const text = res.message || `미소비·취소 정리(cleanup)를 완료했습니다.${sumDetails}`;
                          setUnconsumedMsg({ tone: "ok", text });
                          setLastResult({
                            endpoint: "POST /api/admin/iap/purchases/cleanup",
                            at: formatNowTime(),
                            tone: "ok",
                            message: text,
                            rawPayload: safeStringify(res),
                          });
                          setRawOpen(true);
                          setSelectedRowKeys([]);
                          return loadAdminPurchases({ offset: 0, append: false, recordResult: false });
                        })
                        .catch((caught) => {
                          const text = caught instanceof Error ? caught.message : "미소비·취소 정리 요청에 실패했습니다.";
                          setUnconsumedMsg({ tone: "err", text });
                          setLastResult({
                            endpoint: "POST /api/admin/iap/purchases/cleanup",
                            at: formatNowTime(),
                            tone: "err",
                            message: text,
                          });
                        })
                        .finally(() => setCleanupBusy(null));
                    }}
                    title="선택 또는 조회된 미소비·취소 건을 일괄 소비 및 상태 정리합니다"
                  >
                    {cleanupBusy === "execute" ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
                    <span>미소비·취소 정리 (cleanup API)</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {selectedTargets.totalCount > 0 && (
            <div className="admin-billing-active-user-bar">
              <div className="admin-billing-user-chip-summary">
                <strong>{selectedTargets.totalCount}건 선택됨</strong>
                {selectedTargets.canceledCount > 0 && (
                  <span className="admin-billing-state-tag is-off">
                    취소 {selectedTargets.canceledCount}건
                  </span>
                )}
                {selectedTargets.posLogIds.length > 0 && (
                  <span className="admin-billing-count-tag">
                    로그 {selectedTargets.posLogIds.length}건
                  </span>
                )}
                {selectedTargets.purchaseTokens.length > 0 && (
                  <span className="admin-billing-count-tag">
                    토큰 {selectedTargets.purchaseTokens.length}개
                  </span>
                )}
              </div>
              <div className="admin-billing-purchase-actions">
                <button
                  type="button"
                  className="admin-intent-action-btn is-primary"
                  disabled={!accessToken || cleanupBusy !== null || deleteBusyKey !== null}
                  onClick={() => void handleBatchCleanup(false)}
                  title="선택한 미소비·취소 건을 Google Play에 :consume하고 백엔드 상태를 정리합니다"
                >
                  {cleanupBusy === "execute" ? (
                    <LoaderCircle size={13} className="spin" />
                  ) : (
                    <RefreshCw size={13} aria-hidden="true" />
                  )}
                  <span>선택 소비·정리 (cleanup, {selectedTargets.totalCount}건)</span>
                </button>
                <button
                  type="button"
                  className="admin-intent-preset-btn"
                  disabled={!accessToken || cleanupBusy !== null}
                  onClick={() => void handleBatchCleanup(true)}
                  title="선택 건의 소비·정리 대상 미리보기"
                >
                  {cleanupBusy === "dryRun" ? <LoaderCircle size={11} className="spin" /> : null}
                  <span>정리 미리보기</span>
                </button>
                {!confirmBatchDelete ? (
                  <button
                    type="button"
                    className="admin-intent-action-btn"
                    disabled={!accessToken || deleteBusyKey !== null || cleanupBusy !== null}
                    onClick={() => {
                      setAdminBatchConfirm(false);
                      setConfirmBatchDelete(true);
                    }}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    <span>선택 삭제 ({selectedTargets.totalCount}건)</span>
                  </button>
                ) : (
                  <div className="admin-billing-purchase-confirm">
                    <button
                      type="button"
                      className="admin-intent-action-btn is-primary"
                      disabled={!accessToken || deleteBusyKey !== null}
                      onClick={() => void handleBatchDelete()}
                    >
                      {deleteBusyKey === "batch" ? (
                        <LoaderCircle size={13} className="spin" />
                      ) : (
                        <Trash2 size={13} />
                      )}
                      <span>
                        정말 삭제 ({selectedTargets.totalCount}건
                        {deleteConsumeOnPlay ? " · Play소비" : ""}
                        {deleteAdjustQuota ? " · 횟수차감" : ""})
                      </span>
                    </button>
                    <button
                      type="button"
                      className="admin-intent-preset-btn"
                      onClick={() => setConfirmBatchDelete(false)}
                    >
                      취소
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="admin-intent-preset-btn"
                  onClick={() => {
                    setSelectedRowKeys([]);
                    setConfirmBatchDelete(false);
                  }}
                >
                  선택 해제
                </button>
              </div>
            </div>
          )}

          {(unconsumedSummary || hasActiveOrderFilter) && (
            <div className="admin-billing-product-title-row">
              {typeof unconsumedSummary?.total === "number" && (
                <span className="admin-billing-count-tag">전체 {unconsumedSummary.total}</span>
              )}
              {typeof unconsumedSummary?.pendingGrantCount === "number" && unconsumedSummary.pendingGrantCount > 0 && (
                <span className="admin-billing-state-tag is-off">
                  미지급 {unconsumedSummary.pendingGrantCount}
                </span>
              )}
              {typeof unconsumedSummary?.unacknowledgedCount === "number" && (
                <span className="admin-billing-state-tag is-warn">
                  미승인 {unconsumedSummary.unacknowledgedCount}
                </span>
              )}
              {typeof unconsumedSummary?.unconsumedCount === "number" && (
                <span className="admin-billing-state-tag is-warn">
                  지급 미완료 {unconsumedSummary.unconsumedCount}
                </span>
              )}
              {typeof unconsumedSummary?.failedCount === "number" && (
                <span className={`admin-billing-state-tag${unconsumedSummary.failedCount > 0 ? " is-off" : ""}`}>
                  실패 {unconsumedSummary.failedCount}
                </span>
              )}
              {(orderSearchQuery.trim() || hasActiveOrderFilter) && (
                <span className="admin-billing-count-tag">
                  표시 {filteredOrderEntries.length}건
                </span>
              )}
              {filteredOrderEntries.length > 0 && (
                <button
                  type="button"
                  className={`admin-intent-preset-btn${allVisibleSelected ? " is-active" : ""}`}
                  onClick={handleToggleSelectAllVisible}
                  title={allVisibleSelected ? "표시된 항목 선택 해제" : "표시된 항목 전체 선택"}
                >
                  {allVisibleSelected ? "전체 해제" : `표시 ${filteredOrderEntries.length}건 전체 선택`}
                </button>
              )}
              {hasActiveOrderFilter && (
                <button
                  type="button"
                  className="admin-intent-preset-btn"
                  onClick={() => {
                    setPurchaseProductTypeFilter("all");
                    setAckFilter("all");
                    setGrantFilter("all");
                    setCancelFilter("all");
                  }}
                >
                  필터 초기화
                </button>
              )}
            </div>
          )}

          {unconsumedMsg && (
            <p className={`admin-billing-rule-msg is-${unconsumedMsg.tone}`}>{unconsumedMsg.text}</p>
          )}

          {unconsumedLoading && unconsumedItems.length === 0 ? (
            <p className="admin-billing-empty-note">주문 내역을 불러오는 중입니다...</p>
          ) : filteredOrderEntries.length === 0 ? (
            <p className="admin-billing-empty-note">
              {orderSearchQuery.trim() || hasActiveOrderFilter
                ? "선택한 조건·검색어에 일치하는 주문 내역이 없습니다."
                : "조회된 주문 내역이 없습니다."}
            </p>
          ) : (
            <div className="admin-billing-products" role="list" aria-label="관리자 결제 내역">
              {filteredOrderEntries.map((entry) => {
                const {
                  item,
                  sku,
                  title,
                  optionLabel,
                  rawOptionId,
                  quotaSummary,
                  productTypeLabel,
                  tokenMask,
                  logId,
                  purchaseId,
                  pendingId,
                  rowKey,
                  userInfo,
                  rawConsumptionState,
                  rawAckState,
                  rawAckStatus,
                  rawPlayFinalizeStatus,
                  rawPlayFinalizeError,
                  isCanceled,
                  isConsumed,
                  isPendingGrant,
                  isFinalizeFailed,
                  ackBadge,
                  grantBadge,
                  extraBadges,
                  canDelete,
                } = entry;

                const isSelected = selectedRowKeys.includes(rowKey);
                const isExpanded = expandedOrderRowKey === rowKey;
                const isJsonExpanded = jsonExpandedRowKey === rowKey;
                const compactOptionOrQuota = optionLabel || quotaSummary;
                const compactBuyer =
                  userInfo.displayName || item.userKey || "사용자 미상";
                const compactTime = formatTimestamp(
                  item.updatedAt ?? item.grantedAt ?? item.createdAt,
                );

                const badgeToneClass = (tone: "ok" | "warn" | "off" | "muted") =>
                  tone === "ok"
                    ? " is-ok"
                    : tone === "warn"
                      ? " is-warn"
                      : tone === "off"
                        ? " is-off"
                        : "";

                return (
                  <div
                    key={rowKey}
                    className={`admin-billing-product-group admin-billing-order-card${isExpanded ? " is-expanded" : ""}`}
                    role="listitem"
                  >
                    <div className="admin-billing-order-accordion-head">
                      <input
                        type="checkbox"
                        className="admin-billing-purchase-select"
                        aria-label={`${title} 선택`}
                        checked={isSelected}
                        onChange={(event) => {
                          setConfirmBatchDelete(false);
                          setSelectedRowKeys((prev) =>
                            event.target.checked
                              ? [...prev, rowKey]
                              : prev.filter((k) => k !== rowKey),
                          );
                        }}
                      />
                      <button
                        type="button"
                        className="admin-billing-order-accordion-trigger"
                        aria-expanded={isExpanded}
                        onClick={() => {
                          setConfirmDeleteKey(null);
                          setExpandedOrderRowKey((cur) => {
                            const next = cur === rowKey ? null : rowKey;
                            if (next !== rowKey && jsonExpandedRowKey === rowKey) {
                              setJsonExpandedRowKey(null);
                            }
                            return next;
                          });
                        }}
                      >
                        <div className="admin-billing-order-accordion-main">
                          <div className="admin-billing-order-accordion-top">
                            <strong>{title}</strong>
                            {compactOptionOrQuota && (
                              <span className="admin-billing-state-tag">{compactOptionOrQuota}</span>
                            )}
                            {logId !== null && (
                              <span className="admin-billing-product-id">#{logId}</span>
                            )}
                          </div>
                          <div className="admin-billing-order-accordion-sub">
                            <span className="admin-billing-order-buyer-short">{compactBuyer}</span>
                            <span aria-hidden="true">·</span>
                            <span>{compactTime}</span>
                          </div>
                        </div>
                        <div className="admin-billing-order-accordion-right">
                          <span className={`admin-billing-state-tag${badgeToneClass(ackBadge.tone)}`}>
                            {ackBadge.label}
                          </span>
                          <span className={`admin-billing-state-tag${badgeToneClass(grantBadge.tone)}`}>
                            {grantBadge.label}
                          </span>
                          {(isCanceled || isFinalizeFailed) && (
                            <span className="admin-billing-state-tag is-off">
                              {isCanceled ? "취소" : "실패"}
                            </span>
                          )}
                          <ChevronDown
                            size={14}
                            className={`admin-billing-order-chevron${isExpanded ? " is-open" : ""}`}
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="admin-billing-order-accordion-body">
                        <div className="admin-billing-status-pair" aria-label="승인 및 지급 상태 상세">
                          {productTypeLabel && (
                            <span className="admin-billing-state-tag">{productTypeLabel}</span>
                          )}
                          {optionLabel && quotaSummary && optionLabel !== quotaSummary && (
                            <span className="admin-billing-count-tag">{quotaSummary}</span>
                          )}
                          <span className="admin-billing-status-field">
                            <span className="admin-billing-status-label">승인</span>
                            <span className={`admin-billing-state-tag${badgeToneClass(ackBadge.tone)}`}>
                              {ackBadge.label}
                            </span>
                          </span>
                          <span className="admin-billing-status-field">
                            <span className="admin-billing-status-label">지급</span>
                            <span className={`admin-billing-state-tag${badgeToneClass(grantBadge.tone)}`}>
                              {grantBadge.label}
                            </span>
                          </span>
                          {extraBadges.map((extra) => (
                            <span
                              key={extra.label}
                              className={`admin-billing-state-tag${badgeToneClass(extra.tone)}`}
                            >
                              {extra.label}
                            </span>
                          ))}
                        </div>

                        {rawPlayFinalizeError && (
                          <p className="admin-billing-order-error">{rawPlayFinalizeError}</p>
                        )}

                        {item.userKey && (
                          <div className="admin-billing-order-user-row">
                            <span className="admin-billing-product-id">
                              주문자: {userInfo.displayName ? `${userInfo.displayName} (${item.userKey})` : item.userKey}
                              {userInfo.provider ? ` · ${userInfo.provider}` : ""}
                            </span>
                            {unconsumedUserKey.trim() !== item.userKey.trim() && (
                              <button
                                type="button"
                                className="admin-intent-preset-btn"
                                onClick={() => {
                                  setUnconsumedUserKey(item.userKey!.trim());
                                  setOrderSearchQuery("");
                                }}
                              >
                                이 유저만
                              </button>
                            )}
                          </div>
                        )}

                        <span className="admin-billing-product-id admin-billing-order-meta-line">
                          {item.orderId ? `주문번호: ${item.orderId} · ` : ""}
                          token: {String(tokenMask)}
                        </span>

                        <div className="admin-billing-order-accordion-actions">
                          {isPendingGrant && (
                            <button
                              type="button"
                              className="admin-intent-preset-btn is-active"
                              disabled={!accessToken || deleteBusyKey !== null || adminBatchBusy !== null || cleanupBusy !== null}
                              onClick={() => {
                                if (!accessToken) return;
                                setDeleteBusyKey(rowKey);
                                setUnconsumedMsg(null);
                                const posLogId = logId !== null && logId > 0 ? logId : undefined;
                                const negPendingId = pendingId !== null && pendingId > 0 ? pendingId : undefined;
                                void adminBatchConsumeIapPurchases(accessToken, {
                                  mode: "both",
                                  grantPending: true,
                                  consumeCanceled: adminBatchConsumeCanceled,
                                  limit: 10,
                                  ...(item.userKey ? { userKey: item.userKey } : {}),
                                  ...(posLogId ? { logIds: [posLogId] } : {}),
                                  ...(negPendingId ? { pendingIds: [negPendingId] } : {}),
                                })
                                  .then((res) => {
                                    const text = res.message || "미지급 건 횟수 지급 및 정리를 완료했습니다.";
                                    setUnconsumedMsg({ tone: "ok", text });
                                    return loadAdminPurchases({ offset: 0, append: false, recordResult: false });
                                  })
                                  .catch((caught) => {
                                    setUnconsumedMsg({
                                      tone: "err",
                                      text: caught instanceof Error ? caught.message : "지급 및 정리 실패",
                                    });
                                  })
                                  .finally(() => setDeleteBusyKey(null));
                              }}
                              title="미지급 건 횟수 지급 후 소비/확정 처리"
                            >
                              지급 및 정리
                            </button>
                          )}

                          {isCanceled && (
                            <button
                              type="button"
                              className="admin-intent-preset-btn is-active"
                              disabled={!accessToken || deleteBusyKey !== null || cleanupBusy !== null || adminBatchBusy !== null}
                              onClick={() => {
                                if (!accessToken) return;
                                setDeleteBusyKey(rowKey);
                                setUnconsumedMsg(null);
                                const targetLogId = logId !== null && logId > 0 ? logId : undefined;
                                const targetPendingId = pendingId !== null && pendingId > 0 ? pendingId : undefined;
                                const targetPurchaseId = purchaseId !== null && purchaseId > 0 ? purchaseId : undefined;
                                const targetToken = item.purchaseToken?.trim();

                                void adminCleanupIapPurchases(accessToken, {
                                  consumeOnly: true,
                                  consumeCanceled: true,
                                  dbActionOnCanceledFail: cleanupDbActionOnCanceledFail,
                                  ...(targetLogId ? { logIds: [targetLogId] } : {}),
                                  ...(targetPendingId ? { pendingIds: [targetPendingId] } : {}),
                                  ...(targetPurchaseId ? { purchaseIds: [targetPurchaseId] } : {}),
                                  ...(targetToken ? { purchaseTokens: [targetToken] } : {}),
                                  ...(item.orderId ? { orderId: item.orderId } : {}),
                                  ...(item.userKey ? { userKey: item.userKey } : {}),
                                })
                                  .then((res) => {
                                    const sum = res.summary;
                                    const sumDetails = sum
                                      ? ` (소비 ${sum.consumedCount ?? 0}건 · 정리 ${sum.deletedCount ?? 0}건)`
                                      : "";
                                    const text = res.message || `취소 건 소비 및 정리를 완료했습니다.${sumDetails}`;
                                    setUnconsumedMsg({ tone: "ok", text });
                                    setLastResult({
                                      endpoint: "POST /api/admin/iap/purchases/cleanup",
                                      at: formatNowTime(),
                                      tone: "ok",
                                      message: text,
                                      rawPayload: safeStringify(res),
                                    });
                                    setRawOpen(true);
                                    return loadAdminPurchases({ offset: 0, append: false, recordResult: false });
                                  })
                                  .catch((caught) => {
                                    setUnconsumedMsg({
                                      tone: "err",
                                      text: caught instanceof Error ? caught.message : "취소 건 소비 및 정리 실패",
                                    });
                                  })
                                  .finally(() => setDeleteBusyKey(null));
                              }}
                              title="Google Play에 취소 건 소비(:consume) 시도 후 상태 정리"
                            >
                              {deleteBusyKey === rowKey ? <LoaderCircle size={11} className="spin" /> : null}
                              <span>취소 건 소비·정리</span>
                            </button>
                          )}

                          {!isCanceled && !isConsumed && !isPendingGrant && (
                            <button
                              type="button"
                              className="admin-intent-preset-btn"
                              disabled={!accessToken || deleteBusyKey !== null || cleanupBusy !== null || adminBatchBusy !== null}
                              onClick={() => {
                                if (!accessToken) return;
                                setDeleteBusyKey(rowKey);
                                setUnconsumedMsg(null);
                                const targetLogId = logId !== null && logId > 0 ? logId : undefined;
                                const targetPurchaseId = purchaseId !== null && purchaseId > 0 ? purchaseId : undefined;
                                const targetToken = item.purchaseToken?.trim();

                                void adminCleanupIapPurchases(accessToken, {
                                  consumeOnly: true,
                                  consumeCanceled: false,
                                  ...(targetLogId ? { logIds: [targetLogId] } : {}),
                                  ...(targetPurchaseId ? { purchaseIds: [targetPurchaseId] } : {}),
                                  ...(targetToken ? { purchaseTokens: [targetToken] } : {}),
                                  ...(item.orderId ? { orderId: item.orderId } : {}),
                                  ...(item.userKey ? { userKey: item.userKey } : {}),
                                })
                                  .then((res) => {
                                    const text = res.message || "단독 소비(:consume) 처리를 완료했습니다.";
                                    setUnconsumedMsg({ tone: "ok", text });
                                    setLastResult({
                                      endpoint: "POST /api/admin/iap/purchases/cleanup",
                                      at: formatNowTime(),
                                      tone: "ok",
                                      message: text,
                                      rawPayload: safeStringify(res),
                                    });
                                    setRawOpen(true);
                                    return loadAdminPurchases({ offset: 0, append: false, recordResult: false });
                                  })
                                  .catch((caught) => {
                                    setUnconsumedMsg({
                                      tone: "err",
                                      text: caught instanceof Error ? caught.message : "단독 소비 실패",
                                    });
                                  })
                                  .finally(() => setDeleteBusyKey(null));
                              }}
                              title="Google Play에 미소비 토큰 단독 소비(:consume) 시도"
                            >
                              단독 소비
                            </button>
                          )}

                          <button
                            type="button"
                            className={`admin-intent-preset-btn${isJsonExpanded ? " is-active" : ""}`}
                            onClick={() =>
                              setJsonExpandedRowKey((cur) => (cur === rowKey ? null : rowKey))
                            }
                            aria-expanded={isJsonExpanded}
                            title="이 주문 건 원본 JSON 보기"
                          >
                            JSON
                          </button>
                          <button
                            type="button"
                            className={`admin-intent-preset-btn${copiedJsonKey === rowKey ? " is-active" : ""}`}
                            onClick={() => void handleCopyJson(rowKey, item)}
                            title="이 주문 건 원본 JSON 복사"
                          >
                            {copiedJsonKey === rowKey ? (
                              <Check size={11} aria-hidden="true" />
                            ) : (
                              <Copy size={11} aria-hidden="true" />
                            )}
                            <span>{copiedJsonKey === rowKey ? "복사됨" : "JSON 복사"}</span>
                          </button>
                          {canDelete && (
                            confirmDeleteKey === rowKey ? (
                              <div className="admin-billing-purchase-confirm">
                                <button
                                  type="button"
                                  className="admin-intent-action-btn is-primary"
                                  disabled={!accessToken || deleteBusyKey !== null}
                                  onClick={() => {
                                    if (!accessToken) return;
                                    setDeleteBusyKey(rowKey);
                                    setConfirmDeleteKey(null);
                                    setUnconsumedMsg(null);
                                    const req =
                                      logId !== null && logId > 0
                                        ? deleteAdminIapPurchaseById(
                                            accessToken,
                                            logId,
                                            deleteAdjustQuota,
                                            deleteConsumeOnPlay,
                                            true,
                                          )
                                        : deleteAdminIapPurchases(accessToken, {
                                            ...(logId !== null ? { logId } : {}),
                                            ...(purchaseId !== null ? { purchaseId } : {}),
                                            ...(item.orderId ? { orderId: item.orderId } : {}),
                                            ...(item.purchaseToken ? { purchaseToken: item.purchaseToken } : {}),
                                            ...(item.userKey ? { userKey: item.userKey } : {}),
                                            adjustQuota: deleteAdjustQuota,
                                            consumeOnPlay: deleteConsumeOnPlay,
                                            consumeCanceled: true,
                                          });
                                    void req
                                      .then((res) => {
                                        const text =
                                          res.message ||
                                          `결제 내역${logId !== null ? ` #${logId}` : ""}을 삭제했습니다.${
                                            res.quotaAdjusted ? " (지급 횟수 차감 반영)" : ""
                                          }`;
                                        setUnconsumedItems((prev) =>
                                          prev.filter((entryItem, entryIdx) => {
                                            const entryId =
                                              typeof entryItem.logId === "number"
                                                ? entryItem.logId
                                                : typeof entryItem.id === "number"
                                                  ? entryItem.id
                                                  : null;
                                            const entryKey = String(
                                              entryId ??
                                                entryItem.orderId ??
                                                `${entryItem.maskedPurchaseToken ?? entryItem.purchaseToken ?? "-"}-${entryIdx}`,
                                            );
                                            return entryKey !== rowKey;
                                          }),
                                        );
                                        setSelectedRowKeys((prev) => prev.filter((k) => k !== rowKey));
                                        setUnconsumedMsg({ tone: "ok", text });
                                        setLastResult({
                                          endpoint:
                                            logId !== null && logId > 0
                                              ? `DELETE /api/admin/iap/purchases/${logId}`
                                              : "DELETE /api/admin/iap/purchases",
                                          at: formatNowTime(),
                                          tone: "ok",
                                          message: text,
                                          rawPayload: safeStringify(res),
                                        });
                                      })
                                      .catch((caught) => {
                                        const text =
                                          caught instanceof Error ? caught.message : "결제 내역 삭제에 실패했습니다.";
                                        setUnconsumedMsg({ tone: "err", text });
                                        setLastResult({
                                          endpoint:
                                            logId !== null && logId > 0
                                              ? `DELETE /api/admin/iap/purchases/${logId}`
                                              : "DELETE /api/admin/iap/purchases",
                                          at: formatNowTime(),
                                          tone: "err",
                                          message: text,
                                        });
                                      })
                                      .finally(() => setDeleteBusyKey(null));
                                  }}
                                >
                                  {deleteBusyKey === rowKey ? (
                                    <LoaderCircle size={12} className="spin" />
                                  ) : (
                                    <Trash2 size={12} />
                                  )}
                                  <span>삭제</span>
                                </button>
                                <button
                                  type="button"
                                  className="admin-intent-preset-btn"
                                  onClick={() => setConfirmDeleteKey(null)}
                                >
                                  취소
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="admin-intent-preset-btn"
                                disabled={!accessToken || deleteBusyKey !== null}
                                onClick={() => setConfirmDeleteKey(rowKey)}
                                aria-label={`${title} 결제 내역 삭제`}
                                title={
                                  deleteAdjustQuota
                                    ? "로그 삭제 + 지급 횟수 차감"
                                    : "테스트/오류 로그만 삭제"
                                }
                              >
                                <Trash2 size={12} aria-hidden="true" />
                              </button>
                            )
                          )}
                        </div>

                        {isJsonExpanded && (
                          <>
                            <div className="admin-billing-order-diag" aria-label="결제 진단 상태">
                              <span>
                                <code>sku</code>:{" "}
                                <strong>{sku || "-"}</strong>
                              </span>
                              <span>
                                <code>optionId</code>:{" "}
                                <strong>{rawOptionId ?? "-"}</strong>
                              </span>
                              <span>
                                <code>recordType</code>:{" "}
                                <strong>{item.recordType ?? "-"}</strong>
                              </span>
                              <span>
                                <code>consumptionState</code>:{" "}
                                <strong>{rawConsumptionState !== null ? String(rawConsumptionState) : "-"}</strong>
                              </span>
                              <span>
                                <code>acknowledgementState</code>:{" "}
                                <strong>{rawAckState !== null ? String(rawAckState) : "-"}</strong>
                              </span>
                              <span>
                                <code>acknowledgementStatus</code>:{" "}
                                <strong>{rawAckStatus !== null ? String(rawAckStatus) : "-"}</strong>
                              </span>
                              <span>
                                <code>playFinalizeStatus</code>:{" "}
                                <strong>{rawPlayFinalizeStatus !== null ? String(rawPlayFinalizeStatus) : "-"}</strong>
                              </span>
                              <span>
                                <code>playFinalizeError</code>:{" "}
                                <strong className={rawPlayFinalizeError ? "is-err" : ""}>
                                  {rawPlayFinalizeError ?? "-"}
                                </strong>
                              </span>
                              <span>
                                <code>RTDN / source</code>:{" "}
                                <strong>
                                  {item.isFromRtdn === true || item.rtdnProcessed === true
                                    ? `RTDN (${item.rtdnEventType ?? item.source ?? "processed"})`
                                    : (item.source ?? "-")}
                                </strong>
                              </span>
                            </div>
                            <pre className="admin-billing-raw-pre">{safeStringify(item)}</pre>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {purchaseHasMore && !unconsumedLoading && (
            <button
              type="button"
              className="admin-intent-action-btn admin-billing-load-more-btn"
              disabled={!accessToken || ordersLoadingMore}
              onClick={() =>
                void loadAdminPurchases({
                  offset: unconsumedItems.length,
                  append: true,
                  recordResult: false,
                })
              }
            >
              {ordersLoadingMore ? (
                <LoaderCircle size={13} className="spin" aria-hidden="true" />
              ) : (
                <ChevronDown size={13} aria-hidden="true" />
              )}
              <span>{ordersLoadingMore ? "불러오는 중..." : "더 보기 (+100건)"}</span>
            </button>
          )}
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
              <div className="admin-billing-raw-actions">
                <button
                  type="button"
                  className={`admin-billing-raw-toggle${rawOpen ? " is-open" : ""}`}
                  onClick={() => setRawOpen((current) => !current)}
                  aria-expanded={rawOpen}
                >
                  <span>응답 원본 JSON {rawOpen ? "접기" : "보기"}</span>
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`admin-intent-preset-btn${copiedJsonKey === "lastResult" ? " is-active" : ""}`}
                  onClick={() => void handleCopyJson("lastResult", lastResult.rawPayload)}
                  title="응답 원본 JSON 복사"
                >
                  {copiedJsonKey === "lastResult" ? (
                    <Check size={11} aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                  <span>{copiedJsonKey === "lastResult" ? "복사됨" : "JSON 복사"}</span>
                </button>
              </div>
              {rawOpen && <pre className="admin-billing-raw-pre">{lastResult.rawPayload}</pre>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
