import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Info,
  LoaderCircle,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  ApiError,
  getPublicIapProducts,
  syncIapPurchase,
  type IapQuotaGrantRequest,
  type IapQuotaGrantResponse,
  type PublicIapProduct,
  type PublicIapPurchaseOption,
} from "../api";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import {
  parseMagnifierCountFromProductId,
  syncBillingAccessToken,
  useAndroidBilling,
  type BillingPurchaseOption,
  type OwnedPurchaseItem,
} from "../hooks/useAndroidBilling";
import type { ParsedIapQuota } from "../hooks/useIapQuota";
import {
  extractBasePlanOptions,
  extractVerifiedReceipt,
  formatSubscriptionStatusLabel,
  getPlayFinalizeState,
  isSameIapKey,
  isStateAcknowledged,
  isStateCanceled,
  isStateConsumed,
  mergeCatalogWithNativeProducts,
  normalizeIapKey,
  resolveOptionDisplayName,
  safeStringify,
  type VerifiedReceiptSummary,
} from "../utils/iapPurchase";

type MagnifierPurchaseSheetProps = {
  open: boolean;
  onClose: () => void;
  accessToken?: string;
  quota: ParsedIapQuota | null;
  quotaLoading?: boolean;
  noticeMessage?: string;
  initialSku?: string;
  initialOptionId?: string;
  onRefreshQuota: () => Promise<ParsedIapQuota | null>;
  onGrantQuota: (payload: IapQuotaGrantRequest) => Promise<IapQuotaGrantResponse>;
  onOpenHistory?: () => void;
};

type GrantFeedback = {
  tone: "info" | "ok" | "warn" | "err";
  title: string;
  message: string;
  receipt?: VerifiedReceiptSummary | null;
  showHistoryLink?: boolean;
  rawPayload?: string;
};

// [디버그용 — 별도 지시 없이 삭제 불가]
// auction-quiz-billing-event 및 백엔드(grant/sync) 진단 카드 표시 여부.
// 추후 결제 이슈 재점검 시 true로 전환해 사용하므로 관련 상태/로직(lastResult, billingTrace)과 UI 블록을 삭제하지 말 것.
const SHOW_BILLING_DEBUG_PANEL = false;

type PurchaseSuccessToast = {
  id: number;
  tone?: "ok" | "warn";
  title: string;
  productLabel?: string;
  orderId?: string;
  message: string;
};

function sanitizeUserErrorMessage(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return fallback;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return fallback;
  return trimmed;
}

type BillingTraceFlag = {
  label: string;
  value: string;
};

type BillingTrace = {
  tone: "info" | "ok" | "warn" | "err";
  title: string;
  at: string;
  message: string;
  calledApi: string;
  flags: BillingTraceFlag[];
  requestPayload?: string;
  responsePayload?: string;
};

function formatTraceTime(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function maskTraceToken(token?: string): string {
  const trimmed = token?.trim() ?? "";
  if (!trimmed) return "없음";
  if (trimmed.length <= 12) return `${trimmed} (${trimmed.length}자)`;
  return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)} (${trimmed.length}자)`;
}

function buildTraceFlags(input: {
  eventName: string;
  ok?: boolean;
  purchaseToken?: string;
  alreadyOwned?: boolean;
  cancelled?: boolean;
  backendSynced?: boolean;
  granted?: boolean;
  consumed?: boolean;
  acknowledged?: boolean;
  requiresAccessToken?: boolean;
  status?: string;
  reason?: string;
  responseCode?: number | string;
  hasAccessToken: boolean;
  alreadyHandled: boolean;
  isPurchasesList?: boolean;
  purchasesCount?: number;
}): BillingTraceFlag[] {
  return [
    { label: "이벤트", value: input.eventName || "-" },
    { label: "ok", value: input.ok === undefined ? "undefined" : String(input.ok) },
    { label: "purchaseToken", value: maskTraceToken(input.purchaseToken) },
    { label: "alreadyOwned", value: String(Boolean(input.alreadyOwned)) },
    { label: "cancelled", value: String(Boolean(input.cancelled)) },
    {
      label: "backendSynced",
      value: input.backendSynced === undefined ? "-" : String(input.backendSynced),
    },
    {
      label: "granted",
      value: input.granted === undefined ? "-" : String(input.granted),
    },
    {
      label: "consumed/acked",
      value: `${input.consumed === undefined ? "-" : String(input.consumed)} / ${
        input.acknowledged === undefined ? "-" : String(input.acknowledged)
      }`,
    },
    {
      label: "requiresAccessToken",
      value:
        input.requiresAccessToken === undefined ? "-" : String(input.requiresAccessToken),
    },
    { label: "hasAccessToken", value: String(input.hasAccessToken) },
    { label: "alreadyHandled", value: String(input.alreadyHandled) },
    { label: "status", value: input.status || "-" },
    { label: "reason", value: input.reason || "-" },
    {
      label: "responseCode",
      value: input.responseCode !== undefined ? String(input.responseCode) : "-",
    },
    ...(input.isPurchasesList
      ? [{ label: "목록 건수", value: `${input.purchasesCount ?? 0}건 (목록 이벤트)` }]
      : []),
  ];
}

type DisplayOption = {
  id: string;
  purchaseOptionId?: string;
  label: string;
  formattedPrice: string;
  priceMicros?: number;
  currency?: string;
  offerToken?: string;
  countHint: number | null;
  isDefault: boolean;
};

function isActivePurchaseOption(opt: PublicIapPurchaseOption): boolean {
  const state = String(opt.state ?? opt.status ?? "").trim().toUpperCase();
  if (state && state !== "ACTIVE") return false;
  const avail = String(opt.availability ?? "").trim().toUpperCase();
  if (avail && avail !== "AVAILABLE") return false;
  return true;
}

function isPurchasableProduct(product: PublicIapProduct): boolean {
  const status = String(product.status ?? "").trim().toLowerCase();
  if (status && status !== "active") return false;

  const explicitBasePlans = Array.isArray(product.basePlans)
    ? extractBasePlanOptions(product.basePlans)
    : null;
  const explicitOptions = Array.isArray(product.purchaseOptions)
    ? product.purchaseOptions
    : Array.isArray(product.offers)
      ? product.offers
      : null;

  const hasActiveOption = explicitOptions ? explicitOptions.some(isActivePurchaseOption) : false;
  const hasActiveBasePlan = explicitBasePlans
    ? explicitBasePlans.some(isActivePurchaseOption)
    : false;

  if (product.productType === "subscription") {
    if (explicitBasePlans !== null && !hasActiveBasePlan && !hasActiveOption) {
      return false;
    }
  }
  if (
    explicitOptions !== null &&
    explicitOptions.length > 0 &&
    !hasActiveOption &&
    !hasActiveBasePlan
  ) {
    return false;
  }

  return true;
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

function formatSubscriptionPlanFallback(metaId?: string): string | undefined {
  const norm = normalizeIapKey(metaId);
  if (!norm) return undefined;
  if (norm.includes("prepaid") || norm.includes("선불")) return "선불 이용권";
  if (norm.includes("year") || norm.includes("annual") || norm.includes("연")) return "연간 정기구독";
  if (norm.includes("month") || norm.includes("월")) return "월간 정기구독";
  if (norm.includes("week") || norm.includes("주")) return "주간 정기구독";
  if (norm.includes("installment") || norm.includes("분할")) return "분할 정기구독";
  return undefined;
}

function resolveOptionLabel(
  productTitle: string | undefined,
  explicitLabel: string | undefined,
  metaId: string | undefined,
  countHint: number | null,
  fallbackIndex: number,
  productType?: string,
): string {
  if (explicitLabel && !isSameIapKey(explicitLabel, metaId)) return explicitLabel;
  if (productType === "subscription") {
    const subFallback = formatSubscriptionPlanFallback(metaId);
    if (subFallback) return subFallback;
  }
  if (countHint !== null) {
    const base = productTitle?.trim() || "돋보기";
    return `${base} ${countHint}회`;
  }
  return `옵션 ${fallbackIndex + 1}`;
}

function matchNativeOption(
  nativeOpts: BillingPurchaseOption[],
  purchaseOptionId: string | undefined,
  priceMicros: number | undefined,
  formattedPrice: string,
): BillingPurchaseOption | undefined {
  if (nativeOpts.length === 0) return undefined;
  if (purchaseOptionId) {
    const byId = nativeOpts.find(
      (n) =>
        isSameIapKey(n.purchaseOptionId, purchaseOptionId) ||
        isSameIapKey(n.offerId, purchaseOptionId) ||
        isSameIapKey(n.basePlanId, purchaseOptionId),
    );
    if (byId) return byId;
  }
  if (typeof priceMicros === "number" && Number.isFinite(priceMicros)) {
    const byMicros = nativeOpts.find((n) => n.priceAmountMicros === priceMicros);
    if (byMicros) return byMicros;
  }
  if (formattedPrice && formattedPrice !== "-") {
    const byPrice = nativeOpts.find((n) => n.formattedPrice === formattedPrice);
    if (byPrice) return byPrice;
  }
  return undefined;
}

function buildOptionsForProduct(
  product: PublicIapProduct,
  nativeOpts: BillingPurchaseOption[],
): DisplayOption[] {
  const basePlanOpts = extractBasePlanOptions(product.basePlans);
  const backendList: PublicIapPurchaseOption[] =
    Array.isArray(product.purchaseOptions) && product.purchaseOptions.length > 0
      ? product.purchaseOptions
      : Array.isArray(product.offers) && product.offers.length > 0
        ? product.offers
        : basePlanOpts;

  const activeBackend = backendList.filter(isActivePurchaseOption);

  if (activeBackend.length > 0) {
    const mapped: DisplayOption[] = activeBackend.map((opt, idx) => {
      const optRec = opt as Record<string, unknown>;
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
      const nativeMatch = matchNativeOption(nativeOpts, metaId, priceMicros, formattedPrice);
      const nativeLabel =
        nativeMatch?.label &&
        !isSameIapKey(nativeMatch.label, metaId) &&
        !/^옵션\s*\d+$/.test(nativeMatch.label)
          ? nativeMatch.label
          : undefined;
      const ruleLabel =
        (optRec.grantRule && typeof optRec.grantRule === "object" && typeof (optRec.grantRule as Record<string, unknown>).label === "string"
          ? String((optRec.grantRule as Record<string, unknown>).label).trim()
          : undefined) ||
        (optRec.usageLimit && typeof optRec.usageLimit === "object" && typeof (optRec.usageLimit as Record<string, unknown>).label === "string"
          ? String((optRec.usageLimit as Record<string, unknown>).label).trim()
          : undefined);
      const explicitLabel =
        opt.title ||
        opt.name ||
        opt.label ||
        nativeLabel ||
        ruleLabel ||
        resolveOptionDisplayName(product, metaId);
      const countHint = parseOptionCountHint(explicitLabel, metaId);
      const label = resolveOptionLabel(
        product.title,
        explicitLabel,
        metaId,
        countHint,
        idx,
        product.productType,
      );
      const offerToken = opt.offerToken || opt.offer_token || nativeMatch?.offerToken;

      return {
        id: metaId || offerToken || `be-opt-${idx}`,
        purchaseOptionId: metaId,
        label,
        formattedPrice,
        priceMicros,
        currency,
        offerToken,
        countHint,
        isDefault: Boolean(
          product.defaultPurchaseOptionId && isSameIapKey(metaId, product.defaultPurchaseOptionId),
        ),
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
        label: resolveOptionLabel(
          product.title,
          opt.label,
          metaId,
          countHint,
          idx,
          product.productType,
        ),
        formattedPrice:
          opt.formattedPrice || formatPriceMicros(opt.priceAmountMicros, opt.priceCurrencyCode),
        priceMicros: opt.priceAmountMicros,
        currency: opt.priceCurrencyCode,
        offerToken: opt.offerToken,
        countHint,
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

export function MagnifierPurchaseSheet({
  open,
  onClose,
  accessToken,
  quota,
  quotaLoading = false,
  noticeMessage = "",
  initialSku,
  initialOptionId,
  onRefreshQuota,
  onGrantQuota,
  onOpenHistory,
}: MagnifierPurchaseSheetProps) {
  const {
    bridgeAvailable,
    billingReady,
    products: nativeProducts,
    ownedPurchases,
    purchasingSku,
    lastResult,
    lastPurchaseEvent,
    lastOwnedPurchasesEvent,
    lastConsumeEvent,
    queryProductDetails,
    queryOwnedPurchases,
    purchaseProduct,
    consumePurchaseToken,
    acknowledgePurchaseToken,
    finalizePurchaseToken,
    openPlayStoreSubscriptions,
    refreshBillingStatus,
    clearLastPurchaseEvent,
  } = useAndroidBilling();

  const [products, setProducts] = useState<PublicIapProduct[]>([]);
  const [selectedSku, setSelectedSku] = useState("");
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [openDescSku, setOpenDescSku] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rawOpen, setRawOpen] = useState(false);
  const [eventRawOpen, setEventRawOpen] = useState(false);
  const [traceRawOpen, setTraceRawOpen] = useState(true);
  const [granting, setGranting] = useState(false);
  const [grantFeedback, setGrantFeedback] = useState<GrantFeedback | null>(null);
  const [billingTrace, setBillingTrace] = useState<BillingTrace | null>(null);
  const [failedGrant, setFailedGrant] = useState<{
    purchaseToken: string;
    sku?: string;
    productType: "inapp" | "subscription" | "auto";
    mode?: "grant" | "finalize" | "consume_only" | "acknowledge_only";
    rawEvent: unknown;
  } | null>(null);
  const failedGrantRef = useRef(failedGrant);
  failedGrantRef.current = failedGrant;
  const openRef = useRef(open);
  openRef.current = open;
  const initiatedPurchaseRef = useRef(false);
  const processedSeqRef = useRef<number>(0);
  const processedOwnedSeqRef = useRef<number>(0);
  const processedConsumeSeqRef = useRef<number>(0);
  const handledAlreadyOwnedSigRef = useRef<{ sig: string; at: number } | null>(null);
  const handledTokensRef = useRef<Set<string>>(new Set());
  const autoFinalizeTokensRef = useRef<Set<string>>(new Set());
  const autoPartialRetryTokensRef = useRef<Set<string>>(new Set());
  const ownedPurchasesRef = useRef<OwnedPurchaseItem[]>(ownedPurchases);
  ownedPurchasesRef.current = ownedPurchases;
  const mergedCatalog = useMemo(
    () => mergeCatalogWithNativeProducts(products, nativeProducts),
    [nativeProducts, products],
  );
  const productsRef = useRef<PublicIapProduct[]>(mergedCatalog);
  productsRef.current = mergedCatalog;
  const selectedSkuRef = useRef<string>(selectedSku);
  selectedSkuRef.current = selectedSku;
  const selectedOptionIdRef = useRef<string>(selectedOptionId);
  selectedOptionIdRef.current = selectedOptionId;
  const accessTokenRef = useRef<string | undefined>(accessToken);
  accessTokenRef.current = accessToken;
  const [purchaseToast, setPurchaseToast] = useState<PurchaseSuccessToast | null>(null);
  const toastSeqRef = useRef<number>(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onRefreshQuotaRef = useRef(onRefreshQuota);
  onRefreshQuotaRef.current = onRefreshQuota;
  const onGrantQuotaRef = useRef(onGrantQuota);
  onGrantQuotaRef.current = onGrantQuota;

  const showPurchaseToast = useCallback(
    (toast: Omit<PurchaseSuccessToast, "id">) => {
      toastSeqRef.current += 1;
      setPurchaseToast({
        id: toastSeqRef.current,
        ...toast,
      });
    },
    [],
  );

  useEffect(() => {
    if (!purchaseToast) return;
    const timer = window.setTimeout(() => {
      setPurchaseToast((current) => (current?.id === purchaseToast.id ? null : current));
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [purchaseToast]);

  const loadProducts = useCallback(async (targetSku?: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await getPublicIapProducts();
      const all = Array.isArray(res.products) ? res.products : [];
      const filtered = all.filter(isPurchasableProduct);
      setProducts(filtered);
      const preferredSku = targetSku || initialSku;
      setSelectedSku((prev) => {
        const preferredMatch = preferredSku
          ? filtered.find((item) => isSameIapKey(item.sku, preferredSku))
          : undefined;
        if (preferredMatch) {
          return preferredMatch.sku;
        }
        const prevMatch = prev
          ? filtered.find((item) => isSameIapKey(item.sku, prev))
          : undefined;
        if (prevMatch) {
          return prevMatch.sku;
        }
        return filtered[0]?.sku ?? "";
      });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "상품 목록을 불러오지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }, [initialSku]);

  useEffect(() => {
    if (!open) {
      setFailedGrant(null);
      setRawOpen(false);
      setEventRawOpen(false);
      if (purchasingSku === null && !granting) {
        initiatedPurchaseRef.current = false;
      }
      if (!SHOW_BILLING_DEBUG_PANEL) {
        setGrantFeedback(null);
      }
      return;
    }
    const { available } = refreshBillingStatus();
    void loadProducts(initialSku);
    if (available) {
      queryProductDetails();
    }
    if (accessToken) {
      void onRefreshQuota();
    }
  }, [
    accessToken,
    initialSku,
    loadProducts,
    onRefreshQuota,
    open,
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
      const nativeMatch = nativeProducts.find((item) => isSameIapKey(item.productId, product.sku));
      map[product.sku] = buildOptionsForProduct(product, nativeMatch?.purchaseOptions ?? []);
    }
    return map;
  }, [nativeProducts, products]);

  const selectedProduct = useMemo(
    () =>
      products.find((item) => item.sku === selectedSku) ??
      products.find((item) => isSameIapKey(item.sku, selectedSku)) ??
      null,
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
      if (initialOptionId) {
        const initMatch = selectedProductOptions.find(
          (opt) => isSameIapKey(opt.id, initialOptionId) || isSameIapKey(opt.purchaseOptionId, initialOptionId),
        );
        if (initMatch) return initMatch.id;
      }
      if (selectedProductOptions.some((opt) => opt.id === prev)) return prev;
      const defaultOpt = selectedProductOptions.find((opt) => opt.isDefault);
      return (defaultOpt ?? selectedProductOptions[0]).id;
    });
  }, [initialOptionId, selectedProductOptions]);

  const selectedOption = useMemo(
    () => selectedProductOptions.find((opt) => opt.id === selectedOptionId) ?? null,
    [selectedOptionId, selectedProductOptions],
  );

  const processTokenGrantAndConsume = useCallback(
    async (input: {
      sku?: string;
      productType?: "inapp" | "subscription" | "auto";
      purchaseToken: string;
      rawEvent: unknown;
      forceConsumeOnly?: boolean;
      traceFlags?: BillingTraceFlag[];
    }) => {
      const {
        sku,
        productType = "auto",
        purchaseToken: token,
        rawEvent,
        forceConsumeOnly,
        traceFlags,
      } = input;
      const resolvedSku = sku || selectedSkuRef.current || undefined;
      const resolvedFlags = (hasAccessToken: boolean): BillingTraceFlag[] =>
        traceFlags ??
        buildTraceFlags({
          eventName: "manual-retry",
          ok: true,
          purchaseToken: token,
          alreadyOwned: false,
          cancelled: false,
          hasAccessToken,
          alreadyHandled: handledTokensRef.current.has(token),
        });
      const runConsumeOrAck = (
        resolvedType: "inapp" | "subscription" | "auto",
        targetSku?: string,
      ) => {
        if (resolvedType === "subscription") {
          return acknowledgePurchaseToken(
            token,
            targetSku ?? resolvedSku,
            "subscription",
            accessTokenRef.current,
          );
        }
        return consumePurchaseToken(token, targetSku ?? resolvedSku, accessTokenRef.current);
      };

      if (forceConsumeOnly) {
        const consumed = runConsumeOrAck(productType);
        setGrantFeedback({
          tone: consumed ? "ok" : "warn",
          title: consumed
            ? productType === "subscription"
              ? "구독 승인 요청됨"
              : "소모 처리 요청됨"
            : "처리 불가",
          message: consumed
            ? productType === "subscription"
              ? "안드로이드에 구독 승인(acknowledge) 처리를 요청했습니다."
              : "안드로이드에 소모 처리를 요청했습니다. 잠시 후 다시 결제할 수 있습니다."
            : "안드로이드 결제 브리지가 연결되어 있지 않습니다.",
          rawPayload: safeStringify(rawEvent),
        });
        return;
      }

      const currentToken = accessTokenRef.current;
      if (!currentToken) {
        setBillingTrace({
          tone: "warn",
          title: "grant 호출 차단됨 · 로그인 토큰 누락",
          at: formatTraceTime(),
          message: "accessToken이 없어 POST /api/iap/quota/grant를 호출하지 않았습니다.",
          calledApi: "미호출",
          flags: resolvedFlags(false),
        });
        setGrantFeedback({
          tone: "warn",
          title: "로그인 필요",
          message: "결제 검증 및 횟수 지급을 위해 로그인이 필요합니다.",
          rawPayload: safeStringify(rawEvent),
        });
        return;
      }

      const grantReqPayload = { purchaseToken: token };
      setGranting(true);
      setFailedGrant(null);
      setRawOpen(false);
      setTraceRawOpen(true);
      setBillingTrace({
        tone: "info",
        title: "POST /api/iap/quota/grant 호출 중",
        at: formatTraceTime(),
        message: "서버로 grant 요청을 전송했습니다. 백엔드 응답을 기다리는 중입니다...",
        calledApi: "POST /api/iap/quota/grant",
        flags: resolvedFlags(true),
        requestPayload: safeStringify(grantReqPayload),
      });
      setGrantFeedback({
        tone: "info",
        title: "결제완료 · 지급 중...",
        message: "결제가 완료되어 이용권 지급을 처리하고 있습니다.",
      });

      try {
        console.log("[POST /api/iap/quota/grant request]", grantReqPayload);
        const res = await onGrantQuotaRef.current(grantReqPayload);
        console.log("[POST /api/iap/quota/grant response]", res);
        if (res.ok === false || (typeof res.error === "string" && res.error.trim())) {
          const errMessage =
            (typeof res.error === "string" && res.error.trim()) ||
            (typeof res.message === "string" && res.message.trim()) ||
            "구매 적용 응답이 정상이 아닙니다.";
          throw new ApiError(
            errMessage,
            200,
            typeof res.code === "string" ? res.code : undefined,
            res,
          );
        }
        const receipt = extractVerifiedReceipt(res, productsRef.current);
        const resolvedProductType: "inapp" | "subscription" =
          receipt?.productType ??
          (productType === "subscription" ? "subscription" : "inapp");
        const finalize = getPlayFinalizeState(res);
        const alreadyConsumedOnServer =
          finalize.consumed ||
          isStateConsumed(
            res.isConsumed ?? res.purchaseDetails?.isConsumed,
            res.consumptionState ?? res.purchaseDetails?.consumptionState,
          );
        const alreadyAckedOnServer =
          finalize.acknowledged ||
          isStateAcknowledged(
            res.isAcknowledged ?? res.purchaseDetails?.isAcknowledged,
            res.acknowledgementState ?? res.purchaseDetails?.acknowledgementState,
          );

        if (finalize.unprocessed || finalize.failed || finalize.needsRetry) {
          const reasonText = sanitizeUserErrorMessage(
            finalize.reason || finalize.error || undefined,
            "Google Play 소모·확정 요청이 아직 완료되지 않았습니다.",
          );
          const finalizeMsg = SHOW_BILLING_DEBUG_PANEL
            ? `${reasonText} 아래 응답 JSON에서 미처리 사유를 확인할 수 있으며, 지급된 횟수는 보존됩니다.`
            : `${reasonText} 지급된 횟수는 안전하게 보존됩니다.`;
          setFailedGrant({
            purchaseToken: token,
            sku: receipt?.sku ?? resolvedSku,
            productType: resolvedProductType,
            mode: "grant",
            rawEvent: res,
          });
          setRawOpen(true);
          setTraceRawOpen(true);
          setBillingTrace({
            tone: "warn",
            title: "POST /api/iap/quota/grant 응답 · 후처리 미완료/재시도 필요",
            at: formatTraceTime(),
            message: finalizeMsg,
            calledApi: "POST /api/iap/quota/grant",
            flags: resolvedFlags(true),
            requestPayload: safeStringify(grantReqPayload),
            responsePayload: safeStringify(res),
          });
          setGrantFeedback({
            tone: "warn",
            title: "이용 횟수 지급 완료 · 후처리 확인 필요",
            message: finalizeMsg,
            receipt,
            showHistoryLink: true,
            rawPayload: safeStringify(res),
          });
          return;
        }

        const finalizedOnServer =
          finalize.succeeded ||
          (resolvedProductType === "subscription" ? alreadyAckedOnServer : alreadyConsumedOnServer);

        const consumedOrAcked = finalizedOnServer
          ? true
          : !finalize.hasFinalize
            ? runConsumeOrAck(resolvedProductType, receipt?.sku ?? resolvedSku)
            : false;

        if (finalizedOnServer && bridgeAvailable) {
          queryOwnedPurchases();
        }

        handledTokensRef.current.add(token);
        const already = Boolean(res.alreadyProcessed);
        const msg =
          typeof res.message === "string" && res.message.trim()
            ? res.message.trim()
            : already
              ? "이미 지급된 결제로 확인되었습니다."
              : "결제 검증 및 이용 횟수 지급이 완료되었습니다.";
        const consumeNote = finalizedOnServer
          ? resolvedProductType === "subscription"
            ? " (구독 승인완료)"
            : " (지급완료)"
          : consumedOrAcked
            ? resolvedProductType === "subscription"
              ? " (구독 승인 요청됨 — 앱 응답 대기 중)"
              : " (소모 처리 요청됨 — 앱 응답 대기 중)"
            : "";
        if (already && !finalizedOnServer) {
          setRawOpen(true);
        }
        setFailedGrant(null);
        setTraceRawOpen(true);
        setBillingTrace({
          tone: already && !finalizedOnServer ? "warn" : "ok",
          title: already
            ? finalizedOnServer
              ? "POST /api/iap/quota/grant 응답 · 재시도 처리 완료"
              : "POST /api/iap/quota/grant 응답 · 중복 결제 확인됨"
            : finalizedOnServer
              ? "POST /api/iap/quota/grant 응답 · 지급 · 소모 완료"
              : "POST /api/iap/quota/grant 응답 · 서버 검증 · 지급 완료",
          at: formatTraceTime(),
          message: `${msg}${consumeNote}`,
          calledApi: "POST /api/iap/quota/grant",
          flags: resolvedFlags(true),
          requestPayload: safeStringify(grantReqPayload),
          responsePayload: safeStringify(res),
        });
        const isCleanSuccess = !(already && !finalizedOnServer);
        setGrantFeedback({
          tone: isCleanSuccess ? "ok" : "warn",
          title: already
            ? finalizedOnServer
              ? "지급완료"
              : "중복 결제 확인됨"
            : resolvedProductType === "subscription"
              ? "구독 승인완료"
              : "지급완료",
          message: isCleanSuccess ? (receipt ? "" : msg) : `${msg}${consumeNote}`,
          receipt,
          rawPayload: safeStringify(res),
        });
        clearLastPurchaseEvent();
        if (isCleanSuccess) {
          const productLabel = [
            receipt?.title,
            receipt?.optionLabel,
            receipt?.usageLabel,
            receipt?.price,
          ]
            .filter(Boolean)
            .join(" · ");
          showPurchaseToast({
            tone: "ok",
            title:
              resolvedProductType === "subscription"
                ? "구독 승인이 완료되었습니다"
                : "결제와 지급이 완료되었습니다",
            productLabel: productLabel || undefined,
            orderId: receipt?.orderId || undefined,
            message: "메뉴의 구매내역에서 언제든 확인하실 수 있습니다.",
          });
          if (!SHOW_BILLING_DEBUG_PANEL) {
            onCloseRef.current();
          }
        }
      } catch (caught) {
        const message = sanitizeUserErrorMessage(
          caught instanceof Error ? caught.message : undefined,
          "결제 검증 및 횟수 지급에 실패했습니다.",
        );
        const backendPayload =
          caught instanceof ApiError && caught.payload !== undefined
            ? caught.payload
            : {
                ok: false,
                ...(caught instanceof ApiError ? { status: caught.status, code: caught.code } : {}),
                error: message,
              };
        const backendReceipt =
          backendPayload && typeof backendPayload === "object"
            ? extractVerifiedReceipt(backendPayload as IapQuotaGrantResponse, productsRef.current)
            : null;
        setFailedGrant({
          purchaseToken: token,
          sku: backendReceipt?.sku ?? resolvedSku,
          productType,
          mode: "grant",
          rawEvent,
        });
        setRawOpen(true);
        setTraceRawOpen(true);
        setBillingTrace({
          tone: "err",
          title: "POST /api/iap/quota/grant 실패 응답",
          at: formatTraceTime(),
          message,
          calledApi: "POST /api/iap/quota/grant",
          flags: resolvedFlags(true),
          requestPayload: safeStringify(grantReqPayload),
          responsePayload: safeStringify(backendPayload),
        });
        setGrantFeedback({
          tone: "err",
          title: "결제 확인에 실패했습니다",
          message,
          receipt: backendReceipt,
          rawPayload: safeStringify(backendPayload),
        });
      } finally {
        setGranting(false);
      }
    },
    [acknowledgePurchaseToken, bridgeAvailable, clearLastPurchaseEvent, consumePurchaseToken, queryOwnedPurchases, showPurchaseToast],
  );

  const handleAlreadyOwnedRecovery = useCallback(
    async (input: {
      sku?: string;
      purchaseToken?: string;
      productType?: "inapp" | "subscription";
      purchaseOptionId?: string;
      purchases?: OwnedPurchaseItem[];
      hasPurchasesPayload: boolean;
      rawEvent: unknown;
      traceFlags?: BillingTraceFlag[];
    }) => {
      const targetSku = input.sku || selectedSkuRef.current || undefined;
      const optionHint = input.purchaseOptionId || selectedOptionIdRef.current || undefined;
      const candidates = input.purchases ?? ownedPurchasesRef.current;

      const matchedOwned =
        (input.purchaseToken
          ? candidates.find((c) => c.purchaseToken === input.purchaseToken)
          : undefined) ??
        (targetSku
          ? candidates.find(
              (c) =>
                isSameIapKey(c.sku, targetSku) &&
                (!optionHint || !c.purchaseOptionId || isSameIapKey(c.purchaseOptionId, optionHint)),
            ) ?? candidates.find((c) => isSameIapKey(c.sku, targetSku))
          : undefined) ??
        (candidates.length === 1 ? candidates[0] : undefined);

      const resolvedToken = input.purchaseToken || matchedOwned?.purchaseToken;
      const recoveryFlags = (hasAccessToken: boolean): BillingTraceFlag[] =>
        input.traceFlags ??
        buildTraceFlags({
          eventName: "auction-quiz-billing-purchases",
          ok: true,
          purchaseToken: resolvedToken,
          alreadyOwned: true,
          cancelled: false,
          reason: "item_already_owned",
          hasAccessToken,
          alreadyHandled: Boolean(resolvedToken && handledTokensRef.current.has(resolvedToken)),
        });
      const sig = `${targetSku ?? ""}|${optionHint ?? ""}|${resolvedToken ?? ""}|${candidates
        .map((c) => c.purchaseToken)
        .sort()
        .join(",")}`;
      const now = Date.now();
      const prev = handledAlreadyOwnedSigRef.current;
      if (prev && prev.sig === sig && now - prev.at < 1500) {
        setBillingTrace({
          tone: "warn",
          title: "grant 미호출 · alreadyOwned 중복 이벤트 무시",
          at: formatTraceTime(),
          message:
            "동일한 alreadyOwned 이벤트가 1.5초 내 재수신되어 sync 중복 호출이 억제되었습니다.",
          calledApi: "미호출 (중복 억제)",
          flags: recoveryFlags(Boolean(accessTokenRef.current)),
        });
        return;
      }
      handledAlreadyOwnedSigRef.current = { sig, at: now };

      const targetCatalogMatch = targetSku
        ? productsRef.current.find((p) => isSameIapKey(p.sku, targetSku))
        : undefined;
      if (targetCatalogMatch) {
        setSelectedSku(targetCatalogMatch.sku);
      }
      const ownedLookupSku = matchedOwned?.sku || targetSku;
      const matchedProduct = ownedLookupSku
        ? productsRef.current.find((item) => isSameIapKey(item.sku, ownedLookupSku))
        : undefined;
      const fallbackOptionName = resolveOptionDisplayName(
        matchedProduct,
        optionHint || matchedOwned?.purchaseOptionId || matchedOwned?.basePlanId,
      );
      const fallbackProductLabel = [
        matchedProduct?.title?.trim(),
        fallbackOptionName && fallbackOptionName !== matchedProduct?.title?.trim()
          ? fallbackOptionName
          : undefined,
      ]
        .filter(Boolean)
        .join(" · ") || undefined;
      const resolvedProductType: "inapp" | "subscription" | "auto" =
        input.productType ??
        matchedOwned?.productType ??
        (matchedProduct?.productType === "subscription"
          ? "subscription"
          : matchedProduct
            ? "inapp"
            : "auto");

      if (!resolvedToken) {
        // Only fall back to queryPurchases if Android did not already include a purchases array.
        if (!input.hasPurchasesPayload && bridgeAvailable) {
          queryOwnedPurchases();
        }
        setFailedGrant(null);
        setBillingTrace({
          tone: "warn",
          title: "grant 미호출 · alreadyOwned(purchaseToken 없음)",
          at: formatTraceTime(),
          message:
            "alreadyOwned 분기로 들어왔지만 purchaseToken을 찾지 못해 grant/sync 모두 호출하지 못했습니다.",
          calledApi: "미호출",
          flags: recoveryFlags(Boolean(accessTokenRef.current)),
        });
        showPurchaseToast({
          tone: "warn",
          title: "기존에 같은 상품이 결제 진행 중입니다.",
          productLabel: fallbackProductLabel,
          message: "메뉴의 결제 내역에서 기존 결제 상태를 확인해 주세요.",
        });
        setGrantFeedback({
          tone: "warn",
          title: "기존에 같은 상품이 결제 진행 중입니다.",
          message:
            "이전 결제가 아직 완료되지 않아 새 결제를 진행할 수 없습니다. 메뉴의 결제 내역에서 확인해 주세요.",
          showHistoryLink: true,
          rawPayload: safeStringify(input.rawEvent),
        });
        return;
      }

      const currentToken = accessTokenRef.current;
      if (!currentToken) {
        setFailedGrant({
          purchaseToken: resolvedToken,
          productType: resolvedProductType,
          rawEvent: input.rawEvent,
        });
        setBillingTrace({
          tone: "warn",
          title: "grant/sync 미호출 · 로그인 토큰 누락",
          at: formatTraceTime(),
          message:
            "alreadyOwned 상태에서 accessToken이 없어 sync API를 호출하지 못했습니다.",
          calledApi: "미호출",
          flags: recoveryFlags(false),
        });
        showPurchaseToast({
          tone: "warn",
          title: "기존에 같은 상품이 결제 진행 중입니다.",
          productLabel: fallbackProductLabel,
          message: "로그인 후 결제 내역에서 기존 결제를 확인하고 완료할 수 있습니다.",
        });
        setGrantFeedback({
          tone: "warn",
          title: "기존에 같은 상품이 결제 진행 중입니다.",
          message:
            "로그인 후 기존 결제 상태를 확인하고 이어서 완료할 수 있습니다.",
          showHistoryLink: true,
          rawPayload: safeStringify(input.rawEvent),
        });
        return;
      }

      const syncPayload = {
        purchaseToken: resolvedToken,
        ...(matchedOwned?.sku || targetSku
          ? { sku: matchedOwned?.sku || targetSku, productId: matchedOwned?.sku || targetSku }
          : {}),
        ...(matchedOwned?.orderId ? { orderId: matchedOwned.orderId } : {}),
        productType: resolvedProductType,
      };
      setGranting(true);
      setFailedGrant(null);
      if (SHOW_BILLING_DEBUG_PANEL) {
        setTraceRawOpen(true);
      }
      setBillingTrace({
        tone: "info",
        title: "grant 대신 POST /api/iap/purchases/sync 호출 중",
        at: formatTraceTime(),
        message:
          "alreadyOwned 감지 → grant가 아니라 Google Play 원장 동기화(sync) API를 호출합니다.",
        calledApi: "POST /api/iap/purchases/sync",
        flags: recoveryFlags(true),
        requestPayload: safeStringify(syncPayload),
      });
      setGrantFeedback({
        tone: "info",
        title: "기존 결제 상태 확인 중...",
        message: "진행 중인 결제가 있는지 확인하고 있습니다.",
      });

      try {
        const syncRes = await syncIapPurchase(currentToken, syncPayload);
        const receipt = extractVerifiedReceipt(syncRes, productsRef.current);
        const resolvedProductLabel =
          [receipt?.title, receipt?.optionLabel, receipt?.usageLabel, receipt?.price]
            .filter(Boolean)
            .join(" · ") || fallbackProductLabel;
        const resolvedOrderId = receipt?.orderId || matchedOwned?.orderId || undefined;

        if (isStateCanceled(syncRes)) {
          handledTokensRef.current.add(resolvedToken);
          setFailedGrant(null);
          setBillingTrace({
            tone: "warn",
            title: "POST /api/iap/purchases/sync 응답 · 취소·환불됨",
            at: formatTraceTime(),
            message:
              "alreadyOwned 분기로 sync 호출 완료 → 취소/환불(canceled) 상태로 확인되었습니다.",
            calledApi: "POST /api/iap/purchases/sync",
            flags: recoveryFlags(true),
            requestPayload: safeStringify(syncPayload),
            responsePayload: safeStringify(syncRes),
          });
          showPurchaseToast({
            tone: "warn",
            title: "이전 결제가 취소·환불 처리되었습니다.",
            productLabel: resolvedProductLabel,
            orderId: resolvedOrderId,
            message: "메뉴의 결제 내역에서 확인하거나 다시 결제를 진행해 주세요.",
          });
          setGrantFeedback({
            tone: "warn",
            title: "취소·환불된 결제 확인됨",
            message:
              "이전 결제가 취소 또는 환불 처리되어 종료되었습니다. 메뉴의 결제 내역에서 확인할 수 있습니다.",
            receipt,
            showHistoryLink: true,
            rawPayload: safeStringify(syncRes),
          });
          return;
        }

        const alreadyConsumed = isStateConsumed(
          syncRes.isConsumed ?? syncRes.purchaseDetails?.isConsumed,
          syncRes.consumptionState ?? syncRes.purchaseDetails?.consumptionState,
        );
        const alreadyAcked = isStateAcknowledged(
          syncRes.isAcknowledged ?? syncRes.purchaseDetails?.isAcknowledged,
          syncRes.acknowledgementState ?? syncRes.purchaseDetails?.acknowledgementState,
          syncRes.acknowledgementStatus,
        );

        if (
          (resolvedProductType === "subscription" && alreadyAcked) ||
          (resolvedProductType === "inapp" && alreadyConsumed)
        ) {
          handledTokensRef.current.add(resolvedToken);
          setFailedGrant(null);
          setBillingTrace({
            tone: "ok",
            title:
              resolvedProductType === "subscription"
                ? "POST /api/iap/purchases/sync 응답 · 구독 보유 확인됨"
                : "POST /api/iap/purchases/sync 응답 · 소모 완료 확인됨",
            at: formatTraceTime(),
            message:
              resolvedProductType === "subscription"
                ? "이미 활성·승인완료된 구독 상품입니다."
                : "서버에서 지급완료가 확인되었습니다.",
            calledApi: "POST /api/iap/purchases/sync",
            flags: recoveryFlags(true),
            requestPayload: safeStringify(syncPayload),
            responsePayload: safeStringify(syncRes),
          });
          if (resolvedProductType === "subscription") {
            showPurchaseToast({
              tone: "warn",
              title: "이미 이용 중인 구독 상품입니다.",
              productLabel: resolvedProductLabel,
              orderId: resolvedOrderId,
              message: "메뉴의 결제 내역에서 구독 상태를 확인하실 수 있습니다.",
            });
          } else {
            showPurchaseToast({
              tone: "warn",
              title: "기존에 같은 상품이 결제 진행 중입니다.",
              productLabel: resolvedProductLabel,
              orderId: resolvedOrderId,
              message: "스토어 반영까지 잠시 걸릴 수 있습니다. 메뉴의 결제 내역에서 확인해 주세요.",
            });
          }
          setGrantFeedback({
            tone: resolvedProductType === "subscription" ? "ok" : "warn",
            title:
              resolvedProductType === "subscription"
                ? "이미 이용 중인 구독 상품입니다."
                : "기존에 같은 상품이 결제 진행 중입니다.",
            message:
              resolvedProductType === "subscription"
                ? "이미 활성화된 구독 상품입니다."
                : "이전 결제의 스토어 반영이 진행 중일 수 있습니다. 잠시 후 다시 시도하거나 결제 내역에서 확인해 주세요.",
            receipt,
            showHistoryLink: true,
            rawPayload: safeStringify(syncRes),
          });
          return;
        }

        setFailedGrant({
          purchaseToken: resolvedToken,
          productType: resolvedProductType,
          rawEvent: syncRes,
        });
        setBillingTrace({
          tone: "warn",
          title: "POST /api/iap/purchases/sync 응답 · 미소비 보유 결제",
          at: formatTraceTime(),
          message:
            "alreadyOwned 분기로 sync 호출 완료 → 미소비/미처리 결제로 확인되었습니다. 아래 '소모·확정 재시도' 버튼으로 grant를 다시 시도할 수 있습니다.",
          calledApi: "POST /api/iap/purchases/sync",
          flags: recoveryFlags(true),
          requestPayload: safeStringify(syncPayload),
          responsePayload: safeStringify(syncRes),
        });
        showPurchaseToast({
          tone: "warn",
          title: "기존에 같은 상품이 결제 진행 중입니다.",
          productLabel: resolvedProductLabel,
          orderId: resolvedOrderId,
          message: "아래 '이어서 완료하기'를 누르거나 메뉴의 결제 내역에서 확인해 주세요.",
        });
        setGrantFeedback({
          tone: "warn",
          title: "기존에 같은 상품이 결제 진행 중입니다.",
          message:
            "이전 결제가 아직 완료되지 않았습니다. 아래 버튼으로 이어서 완료하거나 결제 내역에서 확인해 주세요.",
          receipt,
          showHistoryLink: true,
          rawPayload: safeStringify(syncRes),
        });
      } catch (caught) {
        const message = sanitizeUserErrorMessage(
          caught instanceof Error ? caught.message : undefined,
          "기존 결제를 확인하는 중 일시적인 문제가 발생했습니다.",
        );
        const syncErrPayload =
          caught instanceof ApiError && caught.payload !== undefined
            ? caught.payload
            : {
                ok: false,
                ...(caught instanceof ApiError ? { status: caught.status, code: caught.code } : {}),
                error: message,
              };
        setFailedGrant({
          purchaseToken: resolvedToken,
          productType: resolvedProductType,
          rawEvent: input.rawEvent,
        });
        if (SHOW_BILLING_DEBUG_PANEL) {
          setRawOpen(true);
          setTraceRawOpen(true);
        }
        setBillingTrace({
          tone: "err",
          title: "POST /api/iap/purchases/sync 실패 응답",
          at: formatTraceTime(),
          message,
          calledApi: "POST /api/iap/purchases/sync",
          flags: recoveryFlags(true),
          requestPayload: safeStringify(syncPayload),
          responsePayload: safeStringify(syncErrPayload),
        });
        showPurchaseToast({
          tone: "warn",
          title: "기존에 같은 상품이 결제 진행 중입니다.",
          productLabel: fallbackProductLabel,
          message: "아래 버튼으로 다시 시도하거나 메뉴의 결제 내역에서 확인해 주세요.",
        });
        setGrantFeedback({
          tone: "warn",
          title: "기존에 같은 상품이 결제 진행 중입니다.",
          message: `${message} 아래 버튼으로 이어서 완료하거나 결제 내역에서 확인해 주세요.`,
          showHistoryLink: true,
          rawPayload: safeStringify(input.rawEvent),
        });
      } finally {
        setGranting(false);
      }
    },
    [bridgeAvailable, queryOwnedPurchases, showPurchaseToast],
  );

  // Handle purchase results from Android bridge:
  // 1) requiresAccessToken -> pass latest token & call finalizePurchase()
  // 2) granted === true -> refresh quota (no duplicate grant), handle partial consume/ack failure or finish
  // 3) alreadyOwned -> sync existing purchase (legacy APK compatibility)
  // 4) legacy !granted -> call web grant + consume/ack fallback
  useEffect(() => {
    if (!lastPurchaseEvent) return;
    if (lastPurchaseEvent.seq === processedSeqRef.current) return;
    if (!openRef.current && !initiatedPurchaseRef.current) {
      processedSeqRef.current = lastPurchaseEvent.seq;
      return;
    }
    processedSeqRef.current = lastPurchaseEvent.seq;
    console.log("[auction-quiz-billing-event received]", lastPurchaseEvent);

    const hasAccessToken = Boolean(accessTokenRef.current);
    const alreadyHandled = Boolean(
      lastPurchaseEvent.purchaseToken &&
        handledTokensRef.current.has(lastPurchaseEvent.purchaseToken),
    );
    const flags = buildTraceFlags({
      eventName: lastPurchaseEvent.eventName,
      ok: lastPurchaseEvent.ok,
      purchaseToken: lastPurchaseEvent.purchaseToken,
      alreadyOwned: lastPurchaseEvent.alreadyOwned,
      cancelled: lastPurchaseEvent.cancelled,
      backendSynced: lastPurchaseEvent.backendSynced,
      granted: lastPurchaseEvent.granted,
      consumed: lastPurchaseEvent.consumed,
      acknowledged: lastPurchaseEvent.acknowledged,
      requiresAccessToken: lastPurchaseEvent.requiresAccessToken,
      status: lastPurchaseEvent.status,
      reason: lastPurchaseEvent.reason,
      responseCode: lastPurchaseEvent.responseCode,
      hasAccessToken,
      alreadyHandled,
    });

    if (lastPurchaseEvent.requiresAccessToken === true) {
      const token = lastPurchaseEvent.purchaseToken;
      const sku = lastPurchaseEvent.sku || selectedSkuRef.current || undefined;
      const matchedProduct = sku
        ? productsRef.current.find((item) => isSameIapKey(item.sku, sku))
        : undefined;
      const resolvedProductType: "inapp" | "subscription" | undefined =
        lastPurchaseEvent.productType ??
        (matchedProduct?.productType === "subscription"
          ? "subscription"
          : matchedProduct
            ? "inapp"
            : undefined);
      const currentToken = accessTokenRef.current;

      if (currentToken && token && !autoFinalizeTokensRef.current.has(token)) {
        autoFinalizeTokensRef.current.add(token);
        syncBillingAccessToken(currentToken);
        const sent = finalizePurchaseToken(token, sku, resolvedProductType, currentToken);
        if (sent) {
          setGranting(true);
          setFailedGrant(null);
          setBillingTrace({
            tone: "info",
            title: "토큰 동기화 후 finalizePurchase 호출",
            at: formatTraceTime(),
            message:
              "requiresAccessToken=true 수신 → setAccessToken 후 finalizePurchase()로 일괄 후처리를 요청했습니다.",
            calledApi: "window.AuctionQuizBilling.finalizePurchase",
            flags,
          });
          setGrantFeedback({
            tone: "info",
            title: "결제 확인 중...",
            message: "로그인 인증 정보를 동기화해 결제를 마무리하고 있습니다.",
          });
          return;
        }
        void processTokenGrantAndConsume({
          sku,
          productType: resolvedProductType ?? "auto",
          purchaseToken: token,
          rawEvent: lastPurchaseEvent.raw,
          traceFlags: flags,
        });
        return;
      }

      setGranting(false);
      initiatedPurchaseRef.current = false;
      if (token) {
        setFailedGrant({
          purchaseToken: token,
          sku,
          productType: resolvedProductType ?? "auto",
          mode: currentToken ? "finalize" : "grant",
          rawEvent: lastPurchaseEvent.raw,
        });
      }
      setBillingTrace({
        tone: "warn",
        title: currentToken
          ? "finalizePurchase 재시도 대기 · requiresAccessToken"
          : "결제 후처리 대기 · 로그인 토큰 누락",
        at: formatTraceTime(),
        message: currentToken
          ? "finalizePurchase 후에도 requiresAccessToken=true가 반환되어 수동 재시도를 대기합니다."
          : "accessToken이 없어 Android 결제 후처리를 완료할 수 없습니다.",
        calledApi: "미호출",
        flags,
      });
      setGrantFeedback({
        tone: "warn",
        title: currentToken ? "결제 마무리 필요" : "로그인 필요",
        message: currentToken
          ? sanitizeUserErrorMessage(
              lastPurchaseEvent.message,
              "인증 확인 후 아래 '이어서 완료하기' 버튼을 눌러 결제를 마무리해 주세요.",
            )
          : "결제 검증 및 이용권 지급을 완료하려면 로그인이 필요합니다.",
        showHistoryLink: true,
        rawPayload: safeStringify(lastPurchaseEvent.raw),
      });
      return;
    }

    if (lastPurchaseEvent.granted === true) {
      const token = lastPurchaseEvent.purchaseToken;
      const grantRes = (lastPurchaseEvent.grantResponse ?? null) as IapQuotaGrantResponse | null;
      const consumeRes = (lastPurchaseEvent.consumeResponse ?? null) as
        | Record<string, unknown>
        | null;
      const receipt = grantRes
        ? extractVerifiedReceipt(grantRes, productsRef.current)
        : null;
      const sku = lastPurchaseEvent.sku || receipt?.sku || selectedSkuRef.current || undefined;
      const matchedProduct = sku
        ? productsRef.current.find((item) => isSameIapKey(item.sku, sku))
        : undefined;
      const resolvedProductType: "inapp" | "subscription" =
        lastPurchaseEvent.productType ??
        receipt?.productType ??
        (matchedProduct?.productType === "subscription" ? "subscription" : "inapp");
      const isPartialConsumeFail =
        resolvedProductType === "subscription"
          ? lastPurchaseEvent.acknowledged === false
          : lastPurchaseEvent.consumed === false;

      if (token) {
        handledTokensRef.current.add(token);
      }
      void onRefreshQuotaRef.current();

      if (isPartialConsumeFail) {
        const mode =
          resolvedProductType === "subscription" ? "acknowledge_only" : "consume_only";
        const canAutoRetry = Boolean(
          token && !autoPartialRetryTokensRef.current.has(token),
        );
        let retrySent = false;
        if (canAutoRetry && token) {
          autoPartialRetryTokensRef.current.add(token);
          retrySent =
            resolvedProductType === "subscription"
              ? acknowledgePurchaseToken(token, sku, "subscription", accessTokenRef.current)
              : consumePurchaseToken(token, sku, accessTokenRef.current);
        }
        setGranting(retrySent);
        if (!retrySent) {
          initiatedPurchaseRef.current = false;
        }
        if (token) {
          setFailedGrant({
            purchaseToken: token,
            sku,
            productType: resolvedProductType,
            mode,
            rawEvent: lastPurchaseEvent.raw,
          });
        }
        setBillingTrace({
          tone: "warn",
          title:
            resolvedProductType === "subscription"
              ? "이용권 지급 완료 · 구독 확정만 미완료 (중복 grant 생략)"
              : "이용권 지급 완료 · 스토어 소모만 미완료 (중복 grant 생략)",
          at: formatTraceTime(),
          message: retrySent
            ? `granted=true 확인 → quota 새로고침 완료. ${
                resolvedProductType === "subscription"
                  ? "acknowledgePurchase"
                  : "consumePurchase"
              }만 재호출했습니다.`
            : "granted=true 확인 → quota 새로고침 완료. 아래 버튼으로 스토어 마무리만 재시도할 수 있습니다.",
          calledApi: retrySent
            ? resolvedProductType === "subscription"
              ? "window.AuctionQuizBilling.acknowledgePurchase"
              : "window.AuctionQuizBilling.consumePurchase"
            : "미호출 (부분 실패 대기)",
          flags,
          responsePayload: safeStringify(grantRes ?? consumeRes ?? lastPurchaseEvent.raw),
        });
        setGrantFeedback({
          tone: "warn",
          title: retrySent
            ? "이용 횟수 지급 완료 · 스토어 마무리 중..."
            : "이용 횟수 지급 완료 · 후처리 확인 필요",
          message: retrySent
            ? "이용 횟수 지급이 완료되어 스토어 확인 처리를 마무리하고 있습니다."
            : sanitizeUserErrorMessage(
                lastPurchaseEvent.message,
                "이용 횟수는 안전하게 지급되었습니다. 아래 버튼을 누르거나 결제 내역에서 마무리해 주세요.",
              ),
          receipt,
          showHistoryLink: true,
          rawPayload: safeStringify(grantRes ?? consumeRes ?? lastPurchaseEvent.raw),
        });
        return;
      }

      setGranting(false);
      setFailedGrant(null);
      initiatedPurchaseRef.current = false;
      clearLastPurchaseEvent();

      const fallbackOptionName = resolveOptionDisplayName(
        matchedProduct,
        lastPurchaseEvent.purchaseOptionId ||
          lastPurchaseEvent.basePlanId ||
          selectedOptionIdRef.current,
      );
      const receiptLabel = receipt
        ? [receipt.title, receipt.optionLabel, receipt.usageLabel, receipt.price]
            .filter(Boolean)
            .join(" · ")
        : "";
      const fallbackProductLabel = [
        matchedProduct?.title?.trim(),
        fallbackOptionName && fallbackOptionName !== matchedProduct?.title?.trim()
          ? fallbackOptionName
          : undefined,
      ]
        .filter(Boolean)
        .join(" · ");
      const productLabel = receiptLabel || fallbackProductLabel;
      const resolvedOrderId = receipt?.orderId || lastPurchaseEvent.orderId || undefined;
      const successTitle =
        resolvedProductType === "subscription" ? "구독 승인완료" : "지급완료";

      setBillingTrace({
        tone: "ok",
        title: lastPurchaseEvent.backendSynced
          ? "안드로이드 네이티브 결제·지급·소모 완료"
          : "안드로이드 결제 및 지급 완료 확인됨",
        at: formatTraceTime(),
        message:
          "granted=true 수신 → 웹 POST /api/iap/quota/grant 및 consume 중복 호출을 생략하고 이용 횟수만 새로고침했습니다.",
        calledApi: "안드로이드 백엔드 동기화 완료 (웹 중복 호출 생략)",
        flags,
        responsePayload: safeStringify(grantRes ?? consumeRes ?? lastPurchaseEvent.raw),
      });
      setGrantFeedback({
        tone: "ok",
        title: successTitle,
        message: receipt
          ? ""
          : sanitizeUserErrorMessage(
              lastPurchaseEvent.message,
              "결제 검증 및 이용 횟수 지급이 완료되었습니다.",
            ),
        receipt,
        rawPayload: safeStringify(grantRes ?? consumeRes ?? lastPurchaseEvent.raw),
      });
      showPurchaseToast({
        tone: "ok",
        title:
          resolvedProductType === "subscription"
            ? "구독 승인이 완료되었습니다"
            : "결제와 지급이 완료되었습니다",
        productLabel: productLabel || undefined,
        orderId: resolvedOrderId,
        message: "메뉴의 구매내역에서 언제든 확인하실 수 있습니다.",
      });
      if (!SHOW_BILLING_DEBUG_PANEL) {
        onCloseRef.current();
      }
      return;
    }

    if (lastPurchaseEvent.alreadyOwned) {
      initiatedPurchaseRef.current = false;
      setBillingTrace({
        tone: "warn",
        title: "grant 미호출 · alreadyOwned 분기",
        at: formatTraceTime(),
        message:
          "alreadyOwned(이미 보유) 감지 → grant 대신 POST /api/iap/purchases/sync 분기로 이동합니다.",
        calledApi: "POST /api/iap/purchases/sync (분기)",
        flags,
      });
      void handleAlreadyOwnedRecovery({
        sku: lastPurchaseEvent.sku,
        purchaseToken: lastPurchaseEvent.purchaseToken,
        productType: lastPurchaseEvent.productType,
        purchaseOptionId: lastPurchaseEvent.purchaseOptionId,
        purchases: lastPurchaseEvent.purchases,
        hasPurchasesPayload: Array.isArray(lastPurchaseEvent.purchases),
        rawEvent: lastPurchaseEvent.raw,
        traceFlags: flags,
      });
      return;
    }

    if (!lastPurchaseEvent.ok || !lastPurchaseEvent.purchaseToken) {
      setGranting(false);
      initiatedPurchaseRef.current = false;
      const reasons: string[] = [];
      if (lastPurchaseEvent.cancelled) reasons.push("cancelled=true (결제 취소)");
      if (!lastPurchaseEvent.ok) reasons.push(`ok=${String(lastPurchaseEvent.ok)}`);
      if (!lastPurchaseEvent.purchaseToken) reasons.push("purchaseToken 없음");
      setBillingTrace({
        tone: lastPurchaseEvent.cancelled ? "warn" : "err",
        title: "grant 호출 차단됨",
        at: formatTraceTime(),
        message: `차단 사유: ${reasons.join(", ")} → POST /api/iap/quota/grant를 호출하지 않았습니다.`,
        calledApi: "미호출",
        flags,
      });
      return;
    }

    const token = lastPurchaseEvent.purchaseToken;
    if (handledTokensRef.current.has(token)) {
      setGranting(false);
      initiatedPurchaseRef.current = false;
      setBillingTrace({
        tone: "warn",
        title: "grant 호출 차단됨 · 이미 처리된 토큰",
        at: formatTraceTime(),
        message:
          "현재 세션에서 이미 처리된 purchaseToken(handledTokensRef)이어서 중복 grant 호출이 차단되었습니다.",
        calledApi: "미호출",
        flags,
      });
      return;
    }
    const sku = lastPurchaseEvent.sku || undefined;
    const matchedProduct = sku
      ? productsRef.current.find((item) => isSameIapKey(item.sku, sku))
      : undefined;
    const productType: "inapp" | "subscription" | "auto" =
      lastPurchaseEvent.productType ??
      (matchedProduct?.productType === "subscription"
        ? "subscription"
        : matchedProduct
          ? "inapp"
          : "auto");

    void processTokenGrantAndConsume({
      sku,
      productType,
      purchaseToken: token,
      rawEvent: lastPurchaseEvent.raw,
      traceFlags: flags,
    });
  }, [
    acknowledgePurchaseToken,
    clearLastPurchaseEvent,
    consumePurchaseToken,
    finalizePurchaseToken,
    handleAlreadyOwnedRecovery,
    lastPurchaseEvent,
    processTokenGrantAndConsume,
    showPurchaseToast,
  ]);

  // Also handle standalone auction-quiz-billing-purchases events with reason: 'item_already_owned'.
  useEffect(() => {
    if (!lastOwnedPurchasesEvent) return;
    if (lastOwnedPurchasesEvent.seq === processedOwnedSeqRef.current) return;
    if (!openRef.current && !initiatedPurchaseRef.current) {
      processedOwnedSeqRef.current = lastOwnedPurchasesEvent.seq;
      return;
    }
    processedOwnedSeqRef.current = lastOwnedPurchasesEvent.seq;

    const flags = buildTraceFlags({
      eventName: lastOwnedPurchasesEvent.eventName,
      ok: lastOwnedPurchasesEvent.success,
      purchaseToken: lastOwnedPurchasesEvent.purchases[0]?.purchaseToken,
      alreadyOwned: lastOwnedPurchasesEvent.reason === "item_already_owned",
      cancelled: false,
      reason: lastOwnedPurchasesEvent.reason,
      responseCode: lastOwnedPurchasesEvent.responseCode,
      hasAccessToken: Boolean(accessTokenRef.current),
      alreadyHandled: Boolean(
        lastOwnedPurchasesEvent.purchases[0]?.purchaseToken &&
          handledTokensRef.current.has(lastOwnedPurchasesEvent.purchases[0].purchaseToken),
      ),
      isPurchasesList: true,
      purchasesCount: lastOwnedPurchasesEvent.purchases.length,
    });

    if (lastOwnedPurchasesEvent.reason !== "item_already_owned") {
      setBillingTrace({
        tone: "warn",
        title: "grant 미호출 · 목록 이벤트로 분류됨",
        at: formatTraceTime(),
        message:
          "status가 없거나 purchases 목록 이벤트(isPurchasesListEvent)로 분류되어 grant를 호출하지 않았습니다.",
        calledApi: "미호출",
        flags,
      });
      return;
    }

    setBillingTrace({
      tone: "warn",
      title: "grant 미호출 · alreadyOwned 목록 이벤트",
      at: formatTraceTime(),
      message:
        "reason=item_already_owned 목록 이벤트 수신 → grant 대신 sync 분기로 이동합니다.",
      calledApi: "POST /api/iap/purchases/sync (분기)",
      flags,
    });
    void handleAlreadyOwnedRecovery({
      sku: lastOwnedPurchasesEvent.productId,
      purchases: lastOwnedPurchasesEvent.purchases,
      hasPurchasesPayload: true,
      rawEvent: lastOwnedPurchasesEvent.raw,
      traceFlags: flags,
    });
  }, [handleAlreadyOwnedRecovery, lastOwnedPurchasesEvent]);

  // Reflect actual Android consume/acknowledge result instead of hiding async errors.
  useEffect(() => {
    if (!lastConsumeEvent) return;
    if (lastConsumeEvent.seq === processedConsumeSeqRef.current) return;
    if (!openRef.current && !initiatedPurchaseRef.current) {
      processedConsumeSeqRef.current = lastConsumeEvent.seq;
      return;
    }
    processedConsumeSeqRef.current = lastConsumeEvent.seq;

    const currentFailed = failedGrantRef.current;
    const isPartialRecovery =
      currentFailed?.mode === "consume_only" || currentFailed?.mode === "acknowledge_only";
    setGranting(false);

    if (lastConsumeEvent.ok) {
      setFailedGrant(null);
      void onRefreshQuotaRef.current();
      setGrantFeedback((prev) => {
        if (prev?.receipt) {
          return {
            ...prev,
            tone: "ok",
            title: lastConsumeEvent.kind === "acknowledge" ? "구독 승인완료" : "지급완료",
            message: "",
          };
        }
        return {
          tone: "ok",
          title: lastConsumeEvent.kind === "acknowledge" ? "구독 승인완료" : "지급완료",
          message:
            lastConsumeEvent.message ||
            (lastConsumeEvent.kind === "acknowledge"
              ? "Google Play 구독 승인이 완료되었습니다."
              : "지급이 완료되었습니다."),
          rawPayload: safeStringify(lastConsumeEvent.raw),
        };
      });
      if (isPartialRecovery) {
        initiatedPurchaseRef.current = false;
        clearLastPurchaseEvent();
        showPurchaseToast({
          tone: "ok",
          title:
            lastConsumeEvent.kind === "acknowledge"
              ? "구독 승인이 완료되었습니다"
              : "결제와 지급이 완료되었습니다",
          message: "메뉴의 구매내역에서 언제든 확인하실 수 있습니다.",
        });
        if (!SHOW_BILLING_DEBUG_PANEL) {
          onCloseRef.current();
        }
      }
    } else {
      initiatedPurchaseRef.current = false;
      if (lastConsumeEvent.purchaseToken && !currentFailed) {
        setFailedGrant({
          purchaseToken: lastConsumeEvent.purchaseToken,
          sku: lastConsumeEvent.sku || selectedSkuRef.current || undefined,
          productType:
            lastConsumeEvent.kind === "acknowledge" ? "subscription" : "inapp",
          mode:
            lastConsumeEvent.requiresAccessToken
              ? "finalize"
              : lastConsumeEvent.kind === "acknowledge"
                ? "acknowledge_only"
                : "consume_only",
          rawEvent: lastConsumeEvent.raw,
        });
      }
      setGrantFeedback({
        tone: isPartialRecovery ? "warn" : "err",
        title:
          lastConsumeEvent.kind === "acknowledge"
            ? "구독 승인에 실패했습니다"
            : "구매 처리에 실패했습니다",
        message: sanitizeUserErrorMessage(
          lastConsumeEvent.message,
          isPartialRecovery
            ? "이용 횟수는 지급되었으나 스토어 마무리 처리가 지연되었습니다. 아래 버튼을 누르거나 결제 내역에서 다시 시도해 주세요."
            : "처리가 완료되지 않았습니다. 결제 내역 화면에서 다시 시도해 주세요.",
        ),
        showHistoryLink: true,
        rawPayload: safeStringify(lastConsumeEvent.raw),
      });
    }
  }, [clearLastPurchaseEvent, lastConsumeEvent, showPurchaseToast]);

  const toastPortal =
    purchaseToast &&
    createPortal(
      <div
        className="fixed left-1/2 top-[calc(54px+var(--app-safe-top,0px)+10px)] z-[320] flex w-[min(460px,calc(100vw-24px))] -translate-x-1/2 justify-center pointer-events-none"
        role="status"
        aria-live="polite"
      >
        <div
          className={`pointer-events-auto flex w-full cursor-pointer items-start gap-3 rounded-2xl border bg-slate-900/95 px-4 py-3 text-slate-50 shadow-2xl backdrop-blur-md ${
            purchaseToast.tone === "warn"
              ? "border-amber-400/60"
              : "border-emerald-400/60"
          }`}
          onClick={() => setPurchaseToast(null)}
          title="터치하여 닫기"
        >
          <div
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              purchaseToast.tone === "warn"
                ? "bg-amber-500/20 text-amber-300"
                : "bg-emerald-500/20 text-emerald-300"
            }`}
          >
            {purchaseToast.tone === "warn" ? (
              <Info size={18} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={18} strokeWidth={2.4} aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div
              className={`text-[13.5px] font-bold leading-snug ${
                purchaseToast.tone === "warn" ? "text-amber-200" : "text-emerald-200"
              }`}
            >
              {purchaseToast.title}
            </div>
            {purchaseToast.productLabel && (
              <div className="truncate text-[12px] font-semibold text-white">
                {purchaseToast.productLabel}
              </div>
            )}
            {purchaseToast.orderId && (
              <div className="break-all text-[11px] font-medium text-slate-300">
                주문번호: {purchaseToast.orderId}
              </div>
            )}
            <div className="pt-0.5 text-[11.5px] leading-snug text-slate-200">
              {purchaseToast.message}
            </div>
          </div>
          <button
            type="button"
            className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white"
            onClick={(event) => {
              event.stopPropagation();
              setPurchaseToast(null);
            }}
            aria-label="알림 닫기"
          >
            <X size={14} strokeWidth={2.2} />
          </button>
        </div>
      </div>,
      document.body,
    );

  if (!open) return toastPortal;

  const badgeLabel = !bridgeAvailable ? "웹 브라우저" : billingReady ? "결제 가능" : "결제 대기";
  const badgeClass = bridgeAvailable && billingReady ? "is-current" : "is-old";
  const isBusy = purchasingSku !== null || granting;
  const activePriceLabel = selectedOption
    ? selectedOption.formattedPrice
    : selectedProduct
      ? formatProductPrice(selectedProduct)
      : "-";

  return (
    <>
      {toastPortal}
      {createPortal(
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
        aria-label="이용권 및 상품 구매"
      >
        <div className="glossary-sheet-header">
          <div className="glossary-sheet-title-wrap">
            <div className="glossary-sheet-heading">
              <div className="glossary-sheet-title-row magnifier-store-title-row">
                <CreditCard size={16} aria-hidden="true" />
                <h3>이용권 · 상품 구매</h3>
                <span className={`version-badge ${badgeClass}`}>{badgeLabel}</span>
              </div>
              <div className="glossary-sheet-meta">
                <span>Google Play 인앱 결제</span>
              </div>
            </div>
          </div>
          <div className="magnifier-store-header-actions">
            <button
              type="button"
              className="glossary-icon-btn"
              onClick={() => {
                void loadProducts(selectedSku);
                if (bridgeAvailable) {
                  queryProductDetails();
                }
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

          {quota?.isSubscribed && (
            <div
              className={`admin-intent-result ${quota.willCancelAtExpiry ? "is-warn" : "is-ok"}`}
              role="status"
            >
              <div className="admin-intent-result-meta">
                <strong>
                  {formatSubscriptionStatusLabel(
                    quota.subscriptionStatus,
                    quota.willCancelAtExpiry,
                  ) || "구독 이용 중"}
                </strong>
                {(() => {
                  const exp =
                    quota.unlimitedUntil ??
                    quota.subscription?.expiryTime ??
                    quota.subscription?.expiry_time;
                  if (!exp) return null;
                  const dt = new Date(exp);
                  if (Number.isNaN(dt.getTime())) return null;
                  return (
                    <span>
                      만료{" "}
                      {dt.toLocaleDateString("ko-KR", {
                        year: "numeric",
                        month: "2-digit",
                        day: "2-digit",
                      })}
                    </span>
                  );
                })()}
              </div>
              <p>구독 기간 동안 일회성 상품 횟수 차감 없이 무제한 이용할 수 있습니다.</p>
              {bridgeAvailable && (
                <div className="admin-intent-actions">
                  <button
                    type="button"
                    className="admin-intent-action-btn"
                    onClick={() =>
                      openPlayStoreSubscriptions(
                        quota.subscription?.sku ||
                          quota.subscription?.productId ||
                          "quiz_item_pass",
                      )
                    }
                  >
                    <span>구독 관리</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {loading && products.length === 0 ? (
            <div className="glossary-loading-box">
              <LoaderCircle className="spin" size={20} aria-hidden="true" />
              <div className="glossary-loading-copy">
                <strong>상품 목록을 불러오는 중...</strong>
                <span>백엔드에 동기화된 상품 정보를 확인합니다.</span>
              </div>
            </div>
          ) : error && products.length === 0 ? (
            <div className="glossary-error-box" role="alert">
              <p>{error}</p>
              <button
                type="button"
                className="glossary-retry-btn"
                onClick={() => void loadProducts(selectedSku)}
              >
                다시 시도
              </button>
            </div>
          ) : products.length === 0 ? (
            <div className="glossary-error-box" role="status">
              <p>현재 판매 중인 상품이 없습니다.</p>
            </div>
          ) : (
            <div className="magnifier-product-list" role="radiogroup" aria-label="이용권 및 상품 선택">
              {products.map((product) => {
                const isSelected = product.sku === selectedProduct?.sku;
                const count = parseMagnifierCountFromProductId(product.sku);
                const opts = optionsBySku[product.sku] ?? [];
                const showOptions = opts.length > 1;
                const currentOpt = isSelected
                  ? (opts.find((o) => o.id === selectedOptionId) ?? opts[0])
                  : (opts.find((o) => o.isDefault) ?? opts[0]);

                return (
                  <div key={product.sku} className="magnifier-product-group">
                    <div
                      role="radio"
                      aria-checked={isSelected}
                      tabIndex={0}
                      className={`magnifier-product-card${isSelected ? " is-selected" : ""}`}
                      onClick={() => {
                        setSelectedSku(product.sku);
                        if (currentOpt && (!selectedOptionId || !isSelected)) {
                          setSelectedOptionId(currentOpt.id);
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedSku(product.sku);
                          if (currentOpt && (!selectedOptionId || !isSelected)) {
                            setSelectedOptionId(currentOpt.id);
                          }
                        }
                      }}
                    >
                      <div className="magnifier-product-main">
                        <div className="magnifier-product-head">
                          <strong>{product.title || "결제 상품"}</strong>
                          {product.productType === "subscription" && (
                            <span className="admin-billing-state-tag">구독</span>
                          )}
                          {!showOptions && count !== null && (
                            <span className="admin-billing-count-tag">{count}회</span>
                          )}
                          {product.description && (
                            <button
                              type="button"
                              className={`magnifier-desc-toggle-btn${openDescSku === product.sku ? " is-open" : ""}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpenDescSku((cur) => (cur === product.sku ? null : product.sku));
                              }}
                              aria-label={`${product.title || "결제 상품"} 상품 설명 ${openDescSku === product.sku ? "닫기" : "보기"}`}
                              title="상품 설명 보기"
                              aria-expanded={openDescSku === product.sku}
                            >
                              <Info size={12} strokeWidth={2.4} aria-hidden="true" />
                              <span>설명</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="magnifier-product-right">
                        {showOptions ? (
                          <div
                            className="magnifier-option-pills"
                            onClick={(event) => event.stopPropagation()}
                            role="radiogroup"
                            aria-label={`${product.title || "결제 상품"} 옵션 선택`}
                          >
                            {opts.map((opt) => {
                              const isOptSelected = currentOpt?.id === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={isOptSelected}
                                  className={`magnifier-option-pill${isOptSelected ? " is-selected" : ""}`}
                                  onClick={() => {
                                    setSelectedSku(product.sku);
                                    setSelectedOptionId(opt.id);
                                  }}
                                >
                                  <span className="magnifier-option-pill-label">{opt.label}</span>
                                  <span className="magnifier-option-pill-price">{opt.formattedPrice}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <strong className="magnifier-product-price">
                            {formatProductPrice(product)}
                          </strong>
                        )}
                        {isSelected && (
                          <CheckCircle2
                            size={16}
                            className="magnifier-product-check"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>
                    {product.description && openDescSku === product.sku && (
                      <div
                        className="magnifier-desc-bubble"
                        role="tooltip"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="magnifier-desc-bubble-tail" aria-hidden="true" />
                        <p>{product.description}</p>
                      </div>
                    )}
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
                setBillingTrace(null);
                setFailedGrant(null);
                initiatedPurchaseRef.current = true;
                if (accessTokenRef.current) {
                  syncBillingAccessToken(accessTokenRef.current);
                }
                const started = purchaseProduct(selectedProduct.sku, {
                  productType:
                    selectedProduct.productType === "subscription" ? "subscription" : "inapp",
                  ...(selectedOption?.offerToken ? { offerToken: selectedOption.offerToken } : {}),
                  ...(selectedOption?.purchaseOptionId
                    ? { purchaseOptionId: selectedOption.purchaseOptionId }
                    : {}),
                });
                if (!started) {
                  initiatedPurchaseRef.current = false;
                }
              }}
            >
              {isBusy ? (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              ) : (
                <CreditCard size={16} aria-hidden="true" />
              )}
              <span>
                {granting
                  ? "결제완료 · 지급 중..."
                  : purchasingSku !== null
                    ? "결제 요청 중..."
                    : selectedOption && selectedProductOptions.length > 1
                      ? `${selectedOption.label} · ${activePriceLabel} 결제하기`
                      : `${selectedProduct.title || "결제 상품"} · ${activePriceLabel} 결제하기`}
              </span>
            </button>
          )}

          {/* [디버그용 — 별도 지시 없이 삭제 불가] auction-quiz-billing-event 및 백엔드 응답 진단 카드 */}
          {SHOW_BILLING_DEBUG_PANEL && lastResult && (
            <div className={`admin-intent-result is-${lastResult.tone}`} role="status">
              <div className="admin-intent-result-meta">
                <strong>{`${lastResult.eventName} · ${lastResult.at}`}</strong>
              </div>
              <p>{lastResult.message}</p>
              {lastResult.rawPayload && (
                <div className="admin-billing-raw-wrap">
                  <button
                    type="button"
                    className={`admin-billing-raw-toggle${eventRawOpen ? " is-open" : ""}`}
                    onClick={() => setEventRawOpen((v) => !v)}
                    aria-expanded={eventRawOpen}
                  >
                    <span>이벤트 원본 JSON {eventRawOpen ? "접기" : "보기"}</span>
                    <ChevronDown size={12} aria-hidden="true" />
                  </button>
                  {eventRawOpen && (
                    <pre className="admin-billing-raw-pre">{lastResult.rawPayload}</pre>
                  )}
                </div>
              )}
            </div>
          )}

          {/* [디버그용 — 별도 지시 없이 삭제 불가] grant/sync 호출 판별값 및 백엔드 응답 JSON 진단 카드 */}
          {SHOW_BILLING_DEBUG_PANEL && billingTrace && (
            <div className={`admin-intent-result is-${billingTrace.tone}`} role="status">
              <div className="admin-intent-result-meta">
                <strong>{billingTrace.title}</strong>
                <span>{billingTrace.at}</span>
              </div>
              <p>{billingTrace.message}</p>
              <div className="admin-billing-status-grid">
                <div className="admin-billing-stat">
                  <span>호출 API</span>
                  <strong title={billingTrace.calledApi}>{billingTrace.calledApi}</strong>
                </div>
                {billingTrace.flags.map((flag) => (
                  <div key={flag.label} className="admin-billing-stat">
                    <span>{flag.label}</span>
                    <strong title={flag.value}>{flag.value}</strong>
                  </div>
                ))}
              </div>
              {billingTrace.requestPayload && (
                <div className="admin-billing-raw-wrap">
                  <strong className="text-[11px]">요청 Payload</strong>
                  <pre className="admin-billing-raw-pre">{billingTrace.requestPayload}</pre>
                </div>
              )}
              {billingTrace.responsePayload && (
                <div className="admin-billing-raw-wrap">
                  <button
                    type="button"
                    className={`admin-billing-raw-toggle${traceRawOpen ? " is-open" : ""}`}
                    onClick={() => setTraceRawOpen((v) => !v)}
                    aria-expanded={traceRawOpen}
                  >
                    <span>백엔드 응답 JSON {traceRawOpen ? "접기" : "보기"}</span>
                    <ChevronDown size={12} aria-hidden="true" />
                  </button>
                  {traceRawOpen && (
                    <pre className="admin-billing-raw-pre">{billingTrace.responsePayload}</pre>
                  )}
                </div>
              )}
            </div>
          )}

          {grantFeedback && (
            <div className={`admin-intent-result is-${grantFeedback.tone}`} role="status">
              <div className="admin-intent-result-meta">
                <strong>{grantFeedback.title}</strong>
              </div>
              {grantFeedback.message && <p>{grantFeedback.message}</p>}
              {grantFeedback.receipt && (
                <div className="magnifier-verified-receipt">
                  <span>
                    구매 내역:{" "}
                    <strong>
                      {[
                        grantFeedback.receipt.title,
                        grantFeedback.receipt.optionLabel,
                        grantFeedback.receipt.usageLabel,
                        grantFeedback.receipt.price,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </strong>
                  </span>
                  {grantFeedback.receipt.orderId && (
                    <span className="admin-billing-product-id">
                      주문번호: {grantFeedback.receipt.orderId}
                    </span>
                  )}
                </div>
              )}
              {grantFeedback.showHistoryLink && onOpenHistory && (
                <div className="admin-intent-actions">
                  <button
                    type="button"
                    className="admin-intent-action-btn is-primary"
                    onClick={onOpenHistory}
                  >
                    <span>결제 내역 열기</span>
                  </button>
                </div>
              )}
              {failedGrant && (grantFeedback.tone === "err" || grantFeedback.tone === "warn") && (
                <div className="admin-intent-actions">
                  <button
                    type="button"
                    className="admin-intent-action-btn is-primary"
                    disabled={granting}
                    onClick={() => {
                      if (failedGrant.mode === "finalize") {
                        const currentToken = accessTokenRef.current;
                        if (currentToken) {
                          syncBillingAccessToken(currentToken);
                          const resolvedType =
                            failedGrant.productType === "subscription"
                              ? "subscription"
                              : failedGrant.productType === "inapp"
                                ? "inapp"
                                : undefined;
                          setGranting(true);
                          const sent = finalizePurchaseToken(
                            failedGrant.purchaseToken,
                            failedGrant.sku,
                            resolvedType,
                            currentToken,
                          );
                          if (sent) return;
                          setGranting(false);
                        }
                        void processTokenGrantAndConsume({
                          sku: failedGrant.sku,
                          purchaseToken: failedGrant.purchaseToken,
                          productType: failedGrant.productType,
                          rawEvent: failedGrant.rawEvent,
                        });
                        return;
                      }
                      if (failedGrant.mode === "consume_only") {
                        setGranting(true);
                        const sent = consumePurchaseToken(
                          failedGrant.purchaseToken,
                          failedGrant.sku,
                          accessTokenRef.current,
                        );
                        if (!sent) {
                          setGranting(false);
                          void processTokenGrantAndConsume({
                            sku: failedGrant.sku,
                            purchaseToken: failedGrant.purchaseToken,
                            productType: failedGrant.productType,
                            forceConsumeOnly: true,
                            rawEvent: failedGrant.rawEvent,
                          });
                        }
                        return;
                      }
                      if (failedGrant.mode === "acknowledge_only") {
                        setGranting(true);
                        const sent = acknowledgePurchaseToken(
                          failedGrant.purchaseToken,
                          failedGrant.sku,
                          "subscription",
                          accessTokenRef.current,
                        );
                        if (!sent) {
                          setGranting(false);
                          void processTokenGrantAndConsume({
                            sku: failedGrant.sku,
                            purchaseToken: failedGrant.purchaseToken,
                            productType: "subscription",
                            forceConsumeOnly: true,
                            rawEvent: failedGrant.rawEvent,
                          });
                        }
                        return;
                      }
                      void processTokenGrantAndConsume({
                        sku: failedGrant.sku,
                        purchaseToken: failedGrant.purchaseToken,
                        productType: failedGrant.productType,
                        rawEvent: failedGrant.rawEvent,
                      });
                    }}
                  >
                    {granting ? (
                      <LoaderCircle size={13} className="spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw size={13} aria-hidden="true" />
                    )}
                    <span>
                      {grantFeedback.tone === "warn" ? "이어서 완료하기" : "구매 적용 다시 시도"}
                    </span>
                  </button>
                </div>
              )}
              {SHOW_BILLING_DEBUG_PANEL &&
                grantFeedback.rawPayload &&
                grantFeedback.rawPayload !== billingTrace?.responsePayload && (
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
                    {rawOpen && (
                      <pre className="admin-billing-raw-pre">{grantFeedback.rawPayload}</pre>
                    )}
                  </div>
                )}
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body,
      )}
    </>
  );
}
