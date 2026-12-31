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
  getUnconsumedIapPurchases,
  verifyUnconsumedIapPurchases,
  type IapPurchaseDetails,
  type IapQuotaGrantRequest,
  type IapQuotaGrantResponse,
  type IapUnconsumedPurchaseItem,
  type IapVerifyResponse,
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
  initialSku?: string;
  initialOptionId?: string;
  onRefreshQuota: () => Promise<ParsedIapQuota | null>;
  onGrantQuota: (payload: IapQuotaGrantRequest) => Promise<IapQuotaGrantResponse>;
};

type VerifiedReceiptSummary = {
  sku?: string;
  productType?: "inapp" | "subscription";
  title?: string;
  optionLabel?: string;
  optionId?: string;
  price?: string;
  usageLabel?: string;
  orderId?: string;
};

type GrantFeedback = {
  tone: "info" | "ok" | "warn" | "err";
  title: string;
  message: string;
  receipt?: VerifiedReceiptSummary | null;
  rawPayload?: string;
};

type OwnedVerifyState = {
  loading: boolean;
  data?: IapVerifyResponse & { needsGrant?: boolean; alreadyGranted?: boolean };
  error?: string;
};

type StuckPurchaseEntry = {
  key: string;
  purchaseToken?: string;
  sku?: string;
  productType?: "inapp" | "subscription";
  orderId?: string;
  isAcknowledged?: boolean;
  isConsumed?: boolean;
  source: "android" | "server" | "both";
  serverItem?: IapUnconsumedPurchaseItem;
  raw: unknown;
};

function isStateConsumed(
  isConsumed: unknown,
  consumptionState: unknown,
): boolean {
  if (isConsumed === true) return true;
  if (consumptionState === 1 || consumptionState === "1") return true;
  const text = String(consumptionState ?? "").trim().toUpperCase();
  return text === "CONSUMED" || text === "CONSUMPTION_STATE_CONSUMED";
}

function isStateAcknowledged(
  isAcknowledged: unknown,
  acknowledgementState: unknown,
): boolean {
  if (isAcknowledged === true) return true;
  if (acknowledgementState === 1 || acknowledgementState === "1") return true;
  const text = String(acknowledgementState ?? "").trim().toUpperCase();
  return text === "ACKNOWLEDGED" || text === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
}

function extractUnconsumedItems(res: {
  purchases?: IapUnconsumedPurchaseItem[];
  unconsumed?: IapUnconsumedPurchaseItem[];
  items?: IapUnconsumedPurchaseItem[];
  results?: IapUnconsumedPurchaseItem[];
}): IapUnconsumedPurchaseItem[] {
  if (Array.isArray(res.purchases)) return res.purchases;
  if (Array.isArray(res.unconsumed)) return res.unconsumed;
  if (Array.isArray(res.items)) return res.items;
  if (Array.isArray(res.results)) return res.results;
  return [];
}

function toOwnedVerifyData(
  item: IapUnconsumedPurchaseItem,
): IapVerifyResponse & { needsGrant?: boolean; alreadyGranted?: boolean } {
  const pd = item.purchaseDetails ?? null;
  const consumed = isStateConsumed(
    item.isConsumed ?? pd?.isConsumed,
    item.consumptionState ?? pd?.consumptionState,
  );
  const acked = isStateAcknowledged(
    item.isAcknowledged ?? pd?.isAcknowledged,
    item.acknowledgementState ?? pd?.acknowledgementState,
  );
  const alreadyGranted =
    typeof item.alreadyGranted === "boolean"
      ? item.alreadyGranted
      : typeof item.alreadyProcessed === "boolean"
        ? item.alreadyProcessed
        : typeof item.needsGrant === "boolean"
          ? !item.needsGrant
          : false;
  return {
    ...item,
    ok: item.ok !== false && !item.error,
    sku: item.sku ?? pd?.sku ?? item.productId ?? pd?.productId,
    productId: item.productId ?? pd?.productId ?? item.sku ?? pd?.sku,
    productType: item.productType ?? pd?.productType,
    orderId: item.orderId ?? pd?.orderId,
    consumptionState: item.consumptionState ?? pd?.consumptionState,
    acknowledgementState: item.acknowledgementState ?? pd?.acknowledgementState,
    isConsumed: consumed,
    isAcknowledged: acked,
    alreadyProcessed: alreadyGranted,
    alreadyGranted,
    needsGrant: typeof item.needsGrant === "boolean" ? item.needsGrant : !alreadyGranted,
    usageLimit: item.usageLimit ?? pd?.usageLimit ?? null,
    selectedOption: item.selectedOption ?? pd?.selectedOption ?? null,
    purchaseDetails: pd ?? item,
    error: typeof item.error === "string" ? item.error : undefined,
    message: typeof item.message === "string" ? item.message : undefined,
  };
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

function isPurchasableProduct(product: PublicIapProduct): boolean {
  const status = String(product.status ?? "").trim().toLowerCase();
  if (status && status !== "active") return false;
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

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractVerifiedReceipt(
  source: IapVerifyResponse | IapQuotaGrantResponse | null | undefined,
  catalog: PublicIapProduct[],
): VerifiedReceiptSummary | null {
  if (!source) return null;
  const root = asObj(source);
  const pd = asObj((source as { purchaseDetails?: IapPurchaseDetails | null }).purchaseDetails) ?? root;
  const selOpt =
    asObj((source as { selectedOption?: PublicIapPurchaseOption | null }).selectedOption) ??
    asObj(pd?.selectedOption);
  const usageLimit =
    asObj((source as { usageLimit?: Record<string, unknown> | null }).usageLimit) ??
    asObj(pd?.usageLimit);
  const productObj = asObj((source as { product?: PublicIapProduct | null }).product);

  const sku =
    (typeof source.sku === "string" && source.sku.trim()) ||
    (typeof source.productId === "string" && source.productId.trim()) ||
    (typeof pd?.sku === "string" && pd.sku.trim()) ||
    (typeof pd?.productId === "string" && pd.productId.trim()) ||
    undefined;

  const rawType = String(pd?.productType ?? source.productType ?? "").toLowerCase();
  const productType: "inapp" | "subscription" | undefined =
    rawType === "subscription" || rawType === "subs"
      ? "subscription"
      : rawType === "inapp"
        ? "inapp"
        : undefined;

  const catalogMatch = sku ? catalog.find((p) => p.sku === sku) : undefined;
  const title =
    (typeof productObj?.title === "string" && productObj.title.trim()) ||
    (typeof pd?.productTitle === "string" && pd.productTitle.trim()) ||
    catalogMatch?.title ||
    sku;

  const optionId =
    (typeof pd?.purchaseOptionId === "string" && pd.purchaseOptionId.trim()) ||
    (typeof selOpt?.purchaseOptionId === "string" && selOpt.purchaseOptionId.trim()) ||
    (typeof pd?.basePlanId === "string" && pd.basePlanId.trim()) ||
    (typeof pd?.offerId === "string" && pd.offerId.trim()) ||
    undefined;

  const optionLabel =
    (typeof selOpt?.title === "string" && selOpt.title.trim()) ||
    (typeof selOpt?.name === "string" && selOpt.name.trim()) ||
    (typeof selOpt?.label === "string" && selOpt.label.trim()) ||
    optionId;

  const price =
    (typeof selOpt?.formattedPrice === "string" && selOpt.formattedPrice.trim()) ||
    (typeof productObj?.formattedPrice === "string" && productObj.formattedPrice.trim()) ||
    undefined;

  const grantCountVal =
    typeof (source as IapQuotaGrantResponse).grantedCount === "number"
      ? (source as IapQuotaGrantResponse).grantedCount
      : typeof (source as IapQuotaGrantResponse).granted === "number"
        ? (source as IapQuotaGrantResponse).granted
        : typeof usageLimit?.grantCount === "number"
          ? usageLimit.grantCount
          : typeof usageLimit?.limitCount === "number"
            ? usageLimit.limitCount
            : null;

  const usageLabel =
    (typeof usageLimit?.label === "string" && usageLimit.label.trim()) ||
    (typeof grantCountVal === "number" && grantCountVal > 0 ? `${grantCountVal}회 이용` : undefined);

  const orderId =
    (typeof pd?.orderId === "string" && pd.orderId.trim()) ||
    (typeof (source as IapVerifyResponse).orderId === "string" &&
      (source as IapVerifyResponse).orderId?.trim()) ||
    undefined;

  if (!sku && !title && !optionId && !orderId && !usageLabel) return null;
  return {
    sku,
    productType,
    title,
    optionLabel,
    optionId,
    price,
    usageLabel,
    orderId,
  };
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
  const [openDescSku, setOpenDescSku] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rawOpen, setRawOpen] = useState(false);
  const [granting, setGranting] = useState(false);
  const [grantFeedback, setGrantFeedback] = useState<GrantFeedback | null>(null);
  const [failedGrant, setFailedGrant] = useState<{
    purchaseToken: string;
    productType: "inapp" | "subscription" | "auto";
    rawEvent: unknown;
  } | null>(null);
  const [ownedVerifyMap, setOwnedVerifyMap] = useState<Record<string, OwnedVerifyState>>({});
  const [serverUnconsumed, setServerUnconsumed] = useState<IapUnconsumedPurchaseItem[]>([]);
  const processedSeqRef = useRef<number>(0);
  const consumedTokensRef = useRef<Set<string>>(new Set());
  const handledTokensRef = useRef<Set<string>>(new Set());
  const verifiedTokensStartedRef = useRef<Set<string>>(new Set());
  const productsRef = useRef<PublicIapProduct[]>(products);
  productsRef.current = products;
  const selectedSkuRef = useRef<string>(selectedSku);
  selectedSkuRef.current = selectedSku;
  const accessTokenRef = useRef<string | undefined>(accessToken);
  accessTokenRef.current = accessToken;
  const onGrantQuotaRef = useRef(onGrantQuota);
  onGrantQuotaRef.current = onGrantQuota;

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
        if (preferredSku && filtered.some((item) => item.sku === preferredSku)) {
          return preferredSku;
        }
        if (prev && filtered.some((item) => item.sku === prev)) {
          return prev;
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
      verifiedTokensStartedRef.current.clear();
      setOwnedVerifyMap({});
      setServerUnconsumed([]);
      setFailedGrant(null);
      return;
    }
    const { available } = refreshBillingStatus();
    void loadProducts(initialSku);
    if (available) {
      queryProductDetails();
      queryOwnedPurchases();
    }
    if (accessToken) {
      void onRefreshQuota();
      void getUnconsumedIapPurchases(accessToken, {
        refreshPlay: true,
        includeToken: true,
        limit: 20,
      })
        .then((res) => {
          const items = extractUnconsumedItems(res);
          setServerUnconsumed(items);
          setOwnedVerifyMap((prev) => {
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
        })
        .catch(() => {
          // Non-fatal: Android ownedPurchases batch check remains available.
        });
    }
  }, [
    accessToken,
    initialSku,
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
      if (initialOptionId && selectedProductOptions.some((opt) => opt.id === initialOptionId)) {
        return initialOptionId;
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
      productType?: "inapp" | "subscription" | "auto";
      purchaseToken: string;
      rawEvent: unknown;
      forceConsumeOnly?: boolean;
    }) => {
      const { productType = "auto", purchaseToken: token, rawEvent, forceConsumeOnly } = input;
      const runConsumeOrAck = (resolvedType: "inapp" | "subscription" | "auto") => {
        if (resolvedType === "subscription") {
          const ok = acknowledgePurchaseToken(token);
          if (ok) {
            consumedTokensRef.current.add(token);
          }
          return ok;
        }
        const ok = consumePurchaseToken(token);
        if (ok) {
          consumedTokensRef.current.add(token);
        }
        return ok;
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
        setGrantFeedback({
          tone: "warn",
          title: "로그인 필요",
          message: "결제 검증 및 횟수 지급을 위해 로그인이 필요합니다.",
          rawPayload: safeStringify(rawEvent),
        });
        return;
      }

      setGranting(true);
      setFailedGrant(null);
      setGrantFeedback({
        tone: "info",
        title: "POST /api/iap/quota/grant",
        message: "purchaseToken만으로 Google Play 결제 검증 및 상품 확인 중...",
      });

      try {
        const res = await onGrantQuotaRef.current({
          purchaseToken: token,
        });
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
        const alreadyConsumedOnServer = isStateConsumed(
          res.isConsumed ?? res.purchaseDetails?.isConsumed,
          res.consumptionState ?? res.purchaseDetails?.consumptionState,
        );
        const alreadyAckedOnServer = isStateAcknowledged(
          res.isAcknowledged ?? res.purchaseDetails?.isAcknowledged,
          res.acknowledgementState ?? res.purchaseDetails?.acknowledgementState,
        );
        const consumedOrAcked =
          resolvedProductType === "subscription"
            ? alreadyAckedOnServer || runConsumeOrAck(resolvedProductType)
            : alreadyConsumedOnServer || runConsumeOrAck(resolvedProductType);
        if (alreadyConsumedOnServer || alreadyAckedOnServer) {
          consumedTokensRef.current.add(token);
        }
        handledTokensRef.current.add(token);
        setServerUnconsumed((prev) =>
          prev.filter((row) => {
            const rowToken = typeof row.purchaseToken === "string" ? row.purchaseToken.trim() : "";
            return rowToken !== token;
          }),
        );
        const already = Boolean(res.alreadyProcessed);
        const msg =
          typeof res.message === "string" && res.message.trim()
            ? res.message.trim()
            : already
              ? "이미 지급 처리된 결제입니다."
              : "결제 검증 및 이용 횟수 지급이 완료되었습니다.";
        const consumeNote = consumedOrAcked
          ? resolvedProductType === "subscription"
            ? alreadyAckedOnServer
              ? " (구독 승인 완료 확인됨)"
              : " (구독 승인 호출 완료)"
            : alreadyConsumedOnServer
              ? " (소비 완료 확인됨 — 재구매 가능)"
              : " (소모 처리 완료 — 재구매 가능)"
          : "";
        setFailedGrant(null);
        setGrantFeedback({
          tone: already ? "warn" : "ok",
          title: already ? "중복 결제 확인됨" : "서버 검증 · 지급 완료",
          message: `${msg}${consumeNote}`,
          receipt,
          rawPayload: safeStringify(res),
        });
        clearLastPurchaseEvent();
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "결제 검증 및 횟수 지급에 실패했습니다.";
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
          productType,
          rawEvent,
        });
        setGrantFeedback({
          tone: "err",
          title: "서버 검증 실패",
          message,
          receipt: backendReceipt,
          rawPayload: safeStringify(backendPayload),
        });
      } finally {
        setGranting(false);
      }
    },
    [acknowledgePurchaseToken, clearLastPurchaseEvent, consumePurchaseToken],
  );

  // Batch-verify owned purchases via POST /api/iap/purchases/unconsumed (max 20 per request).
  useEffect(() => {
    if (!open || !accessToken || ownedPurchases.length === 0) return;
    const pending = ownedPurchases.filter(
      (item) =>
        !consumedTokensRef.current.has(item.purchaseToken) &&
        !verifiedTokensStartedRef.current.has(item.purchaseToken),
    );
    if (pending.length === 0) return;

    for (const item of pending) {
      verifiedTokensStartedRef.current.add(item.purchaseToken);
    }
    setOwnedVerifyMap((prev) => {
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
          setOwnedVerifyMap((prev) => {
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
          setOwnedVerifyMap((prev) => {
            const next = { ...prev };
            for (const orig of chunk) {
              next[orig.purchaseToken] = {
                loading: false,
                error: errMsg,
              };
            }
            return next;
          });
        });
    }
  }, [accessToken, open, ownedPurchases]);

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
          "이전 결제가 소모(consume)되지 않아 재구매가 막혀 있습니다. 보유 내역을 서버에서 검증 중이니 아래 복구 버튼으로 지급·소모 처리해 주세요.",
        rawPayload: safeStringify(lastPurchaseEvent.raw),
      });
      return;
    }

    if (!lastPurchaseEvent.ok || !lastPurchaseEvent.purchaseToken) {
      return;
    }

    const token = lastPurchaseEvent.purchaseToken;
    if (handledTokensRef.current.has(token)) {
      return;
    }
    const sku = lastPurchaseEvent.sku || undefined;
    const matchedProduct = sku ? productsRef.current.find((item) => item.sku === sku) : undefined;
    const productType: "inapp" | "subscription" | "auto" =
      lastPurchaseEvent.productType ??
      (matchedProduct?.productType === "subscription"
        ? "subscription"
        : matchedProduct
          ? "inapp"
          : "auto");

    void processTokenGrantAndConsume({
      productType,
      purchaseToken: token,
      rawEvent: lastPurchaseEvent.raw,
    });
  }, [lastPurchaseEvent, processTokenGrantAndConsume, queryOwnedPurchases]);

  const stuckOwnedPurchases = useMemo<StuckPurchaseEntry[]>(() => {
    const map = new Map<string, StuckPurchaseEntry>();
    for (const item of ownedPurchases) {
      const token = item.purchaseToken;
      if (!token || consumedTokensRef.current.has(token)) continue;
      const verified = ownedVerifyMap[token]?.data;
      if (
        isStateConsumed(verified?.isConsumed, verified?.consumptionState) ||
        (item.productType === "subscription" &&
          isStateAcknowledged(
            verified?.isAcknowledged ?? item.isAcknowledged,
            verified?.acknowledgementState,
          ))
      ) {
        continue;
      }
      if (verified?.isAcknowledged === true) continue;
      map.set(token, {
        key: token,
        purchaseToken: token,
        sku: item.sku,
        productType: item.productType,
        orderId: item.orderId,
        isAcknowledged: item.isAcknowledged,
        source: "android",
        raw: item.raw,
      });
    }
    for (const sItem of serverUnconsumed) {
      const token = typeof sItem.purchaseToken === "string" ? sItem.purchaseToken.trim() : "";
      const key = token || (typeof sItem.orderId === "string" && sItem.orderId.trim() ? `order:${sItem.orderId.trim()}` : "");
      if (!key) continue;
      if (token && consumedTokensRef.current.has(token)) continue;
      const pd = sItem.purchaseDetails ?? null;
      const verified = token ? ownedVerifyMap[token]?.data : undefined;
      if (
        isStateConsumed(
          verified?.isConsumed ?? sItem.isConsumed ?? pd?.isConsumed,
          verified?.consumptionState ?? sItem.consumptionState ?? pd?.consumptionState,
        )
      ) {
        continue;
      }
      const rawType = String(sItem.productType ?? pd?.productType ?? "").toLowerCase();
      const productType: "inapp" | "subscription" | undefined =
        rawType === "subscription" || rawType === "subs"
          ? "subscription"
          : rawType === "inapp"
            ? "inapp"
            : undefined;
      if (
        productType === "subscription" &&
        isStateAcknowledged(
          verified?.isAcknowledged ?? sItem.isAcknowledged ?? pd?.isAcknowledged,
          verified?.acknowledgementState ?? sItem.acknowledgementState ?? pd?.acknowledgementState,
        )
      ) {
        continue;
      }
      const existing = token ? map.get(token) : undefined;
      if (existing) {
        existing.source = "both";
        existing.serverItem = sItem;
      } else {
        map.set(key, {
          key,
          purchaseToken: token || undefined,
          sku: sItem.sku ?? pd?.sku ?? sItem.productId ?? pd?.productId,
          productType,
          orderId: sItem.orderId ?? pd?.orderId ?? undefined,
          source: "server",
          serverItem: sItem,
          raw: sItem,
        });
      }
    }
    return Array.from(map.values());
  }, [ownedPurchases, ownedVerifyMap, serverUnconsumed]);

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
                verifiedTokensStartedRef.current.clear();
                setOwnedVerifyMap({});
                void loadProducts(selectedSku);
                if (bridgeAvailable) {
                  queryProductDetails();
                  queryOwnedPurchases();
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
                          <strong>{product.title || product.sku}</strong>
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
                              aria-label={`${product.title || product.sku} 상품 설명 ${openDescSku === product.sku ? "닫기" : "보기"}`}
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
                            aria-label={`${product.title || product.sku} 옵션 선택`}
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

          {stuckOwnedPurchases.length > 0 && (
            <div className="magnifier-stuck-box" role="status">
              <div className="magnifier-stuck-head">
                <strong>미처리 · 보유 결제 {stuckOwnedPurchases.length}건 확인됨</strong>
                <span>백엔드 Google Play 검증으로 실제 구매 옵션과 처리 상태를 확인합니다.</span>
              </div>
              {stuckOwnedPurchases.map((item) => {
                const token = item.purchaseToken;
                const verifyState = token ? ownedVerifyMap[token] : undefined;
                const fallbackData = item.serverItem ? toOwnedVerifyData(item.serverItem) : undefined;
                const verifiedData = verifyState?.data ?? fallbackData;
                const receipt = extractVerifiedReceipt(verifiedData, products);
                const verifiedType: "inapp" | "subscription" =
                  receipt?.productType ??
                  (item.productType === "subscription" ? "subscription" : "inapp");
                const resolvedSku = receipt?.sku || item.sku || undefined;
                const displayTitle = receipt?.title || resolvedSku || "결제 상품 확인 중";
                const optionSummary = [
                  receipt?.optionLabel,
                  receipt?.usageLabel,
                  receipt?.price,
                ]
                  .filter(Boolean)
                  .join(" · ");
                const orderLabel = receipt?.orderId || item.orderId;
                const alreadyGranted = Boolean(
                  verifiedData?.alreadyGranted ?? verifiedData?.alreadyProcessed,
                );
                const isSub = verifiedType === "subscription";

                return (
                  <div key={item.key} className="magnifier-stuck-item">
                    <div className="magnifier-stuck-info">
                      <div className="magnifier-product-head">
                        <strong>{displayTitle}</strong>
                        {verifyState?.loading ? (
                          <span className="admin-billing-state-tag">서버 검증 중...</span>
                        ) : alreadyGranted ? (
                          <span className="admin-billing-count-tag">서버 지급 완료</span>
                        ) : verifiedData ? (
                          <span className="admin-billing-state-tag">
                            {isSub ? "구독 보유" : "미소비 결제"}
                          </span>
                        ) : null}
                      </div>
                      {optionSummary && (
                        <span className="magnifier-verified-summary">{optionSummary}</span>
                      )}
                      <span className="admin-billing-product-id">
                        {resolvedSku ?? "상품 자동 판별"}
                        {receipt?.optionId && receipt.optionId !== receipt.optionLabel
                          ? ` (${receipt.optionId})`
                          : ""}
                        {orderLabel ? ` · ${orderLabel}` : ""}
                      </span>
                      {verifyState?.error && (
                        <span className="magnifier-verify-err">{verifyState.error}</span>
                      )}
                    </div>
                    {token && (
                      <div className="admin-intent-actions">
                        {!alreadyGranted ? (
                          <button
                            type="button"
                            className="admin-intent-action-btn is-primary"
                            disabled={granting || Boolean(verifyState?.loading)}
                            onClick={() =>
                              void processTokenGrantAndConsume({
                                productType: receipt?.productType ?? item.productType ?? "auto",
                                purchaseToken: token,
                                rawEvent: verifiedData ?? item.raw,
                              })
                            }
                          >
                            {verifyState?.error || verifiedData?.ok === false
                              ? "구매 적용 다시 시도"
                              : isSub
                                ? "구매 적용 + 구독 승인"
                                : "구매 적용 + 소모 처리"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="admin-intent-action-btn is-primary"
                            disabled={granting}
                            onClick={() =>
                              void processTokenGrantAndConsume({
                                productType: verifiedType,
                                purchaseToken: token,
                                rawEvent: verifiedData ?? item.raw,
                                forceConsumeOnly: true,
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

          {selectedProduct && (
            <button
              type="button"
              className="magnifier-buy-btn"
              disabled={isBusy || loading}
              onClick={() => {
                setGrantFeedback(null);
                setFailedGrant(null);
                purchaseProduct(selectedProduct.sku, {
                  productType:
                    selectedProduct.productType === "subscription" ? "subscription" : "inapp",
                  ...(selectedOption?.offerToken ? { offerToken: selectedOption.offerToken } : {}),
                  ...(selectedOption?.purchaseOptionId
                    ? { purchaseOptionId: selectedOption.purchaseOptionId }
                    : {}),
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
                  ? "서버 검증 · 지급 중..."
                  : purchasingSku !== null
                    ? "결제 요청 중..."
                    : selectedOption && selectedProductOptions.length > 1
                      ? `${selectedOption.label} · ${activePriceLabel} 결제하기`
                      : `${selectedProduct.title || selectedProduct.sku} · ${activePriceLabel} 결제하기`}
              </span>
            </button>
          )}

          {activeFeedback && (
            <div className={`admin-intent-result is-${activeFeedback.tone}`} role="status">
              <div className="admin-intent-result-meta">
                <strong>{activeFeedback.title}</strong>
              </div>
              <p>{activeFeedback.message}</p>
              {activeFeedback.receipt && (
                <div className="magnifier-verified-receipt">
                  <span>
                    구매 내역:{" "}
                    <strong>
                      {[
                        activeFeedback.receipt.title,
                        activeFeedback.receipt.optionLabel,
                        activeFeedback.receipt.usageLabel,
                        activeFeedback.receipt.price,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </strong>
                  </span>
                  {activeFeedback.receipt.orderId && (
                    <span className="admin-billing-product-id">
                      주문번호: {activeFeedback.receipt.orderId}
                    </span>
                  )}
                </div>
              )}
              {failedGrant && activeFeedback.tone === "err" && (
                <div className="admin-intent-actions">
                  <button
                    type="button"
                    className="admin-intent-action-btn is-primary"
                    disabled={granting}
                    onClick={() =>
                      void processTokenGrantAndConsume({
                        purchaseToken: failedGrant.purchaseToken,
                        productType: failedGrant.productType,
                        rawEvent: failedGrant.rawEvent,
                      })
                    }
                  >
                    {granting ? (
                      <LoaderCircle size={13} className="spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw size={13} aria-hidden="true" />
                    )}
                    <span>구매 적용 다시 시도</span>
                  </button>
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
