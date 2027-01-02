import type {
  IapPurchaseDetails,
  IapQuotaGrantResponse,
  IapUnconsumedPurchaseItem,
  IapVerifyResponse,
  PublicIapProduct,
  PublicIapPurchaseOption,
} from "../api";
import type {
  BillingProductDetail,
  BillingPurchaseOption,
} from "../hooks/useAndroidBilling";

export type VerifiedReceiptSummary = {
  sku?: string;
  productType?: "inapp" | "subscription";
  title?: string;
  optionLabel?: string;
  optionId?: string;
  price?: string;
  usageLabel?: string;
  orderId?: string;
};

export type OwnedVerifyData = IapVerifyResponse & {
  needsGrant?: boolean;
  alreadyGranted?: boolean;
  acknowledgementStatus?: string | null;
};

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Normalizes product / basePlan / option identifiers across hyphen, underscore,
 * whitespace, and case variations (e.g. `quiz-item-pass-monthly` vs `quiz_item_pass_monthly`).
 */
export function normalizeIapKey(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, "_")
    .replace(/_+/g, "_");
}

export function isSameIapKey(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (!a || !b) return false;
  const trimmedA = a.trim().toLowerCase();
  const trimmedB = b.trim().toLowerCase();
  if (!trimmedA || !trimmedB) return false;
  if (trimmedA === trimmedB) return true;
  return normalizeIapKey(trimmedA) === normalizeIapKey(trimmedB);
}

export function formatSubscriptionStatusLabel(
  status?: string | null,
  willCancelAtExpiry?: boolean,
): string {
  const norm = (status ?? "").trim().toLowerCase();
  if (norm === "canceled_active" || (norm === "active" && willCancelAtExpiry)) {
    return "해지 예정 (이용 가능)";
  }
  if (norm === "active") return "구독 이용 중";
  if (norm === "in_grace_period") return "결제 유예 (이용 가능)";
  if (norm === "on_hold") return "결제 보류";
  if (norm === "paused") return "구독 일시정지";
  if (norm === "pending") return "결제 대기 중";
  if (norm === "expired") return "구독 만료";
  return "";
}

export function isRtdnSourced(source: unknown): boolean {
  const rec = asObj(source);
  if (!rec) return false;
  const pd = asObj(rec.purchaseDetails);
  return (
    rec.isFromRtdn === true ||
    rec.rtdnProcessed === true ||
    String(rec.source ?? "").trim().toLowerCase() === "rtdn" ||
    pd?.isFromRtdn === true ||
    pd?.rtdnProcessed === true
  );
}

export function extractBasePlanOptions(
  basePlans: unknown,
): PublicIapPurchaseOption[] {
  if (!Array.isArray(basePlans)) return [];
  const results: PublicIapPurchaseOption[] = [];
  for (const rawPlan of basePlans) {
    const plan = asObj(rawPlan);
    if (!plan) continue;
    const basePlanId =
      typeof plan.basePlanId === "string" && plan.basePlanId.trim()
        ? plan.basePlanId.trim()
        : typeof plan.base_plan_id === "string" && plan.base_plan_id.trim()
          ? plan.base_plan_id.trim()
          : typeof plan.id === "string" && plan.id.trim()
            ? plan.id.trim()
            : undefined;
    const state =
      typeof plan.state === "string"
        ? plan.state
        : typeof plan.status === "string"
          ? plan.status
          : undefined;

    const regionalPricing = Array.isArray(plan.regionalConfigs)
      ? (plan.regionalConfigs
          .map((c) => asObj(c))
          .find((c) => String(c?.regionCode ?? "").toUpperCase() === "KR") ??
        asObj(plan.regionalConfigs[0]))
      : null;

    const nestedOffers = Array.isArray(plan.offers)
      ? plan.offers.map((o) => asObj(o)).filter((o): o is Record<string, unknown> => o !== null)
      : [];
    const activeNestedOffer =
      nestedOffers.find((o) => String(o.state ?? o.status ?? "ACTIVE").toUpperCase() === "ACTIVE") ??
      nestedOffers[0] ??
      null;

    const priceObj = asObj(plan.price) ?? asObj(regionalPricing?.price);
    const priceMicros =
      typeof plan.priceMicros === "number"
        ? plan.priceMicros
        : typeof plan.priceAmountMicros === "number"
          ? plan.priceAmountMicros
          : typeof activeNestedOffer?.priceMicros === "number"
            ? activeNestedOffer.priceMicros
            : typeof priceObj?.units === "string" || typeof priceObj?.units === "number"
              ? Number(priceObj.units) * 1_000_000 + Number(priceObj.nanos ?? 0) / 1_000
              : undefined;
    const currency =
      (typeof plan.currency === "string" && plan.currency) ||
      (typeof plan.priceCurrencyCode === "string" && plan.priceCurrencyCode) ||
      (typeof priceObj?.currencyCode === "string" && priceObj.currencyCode) ||
      undefined;
    const formattedPrice =
      (typeof plan.formattedPrice === "string" && plan.formattedPrice.trim()) ||
      (typeof plan.formatted_price === "string" && plan.formatted_price.trim()) ||
      (typeof activeNestedOffer?.formattedPrice === "string" && activeNestedOffer.formattedPrice.trim()) ||
      undefined;

    results.push({
      basePlanId,
      purchaseOptionId:
        (typeof plan.purchaseOptionId === "string" && plan.purchaseOptionId.trim()) || basePlanId,
      offerId:
        (typeof plan.offerId === "string" && plan.offerId.trim()) ||
        (typeof activeNestedOffer?.offerId === "string" && activeNestedOffer.offerId.trim()) ||
        undefined,
      offerToken:
        (typeof plan.offerToken === "string" && plan.offerToken.trim()) ||
        (typeof activeNestedOffer?.offerToken === "string" && activeNestedOffer.offerToken.trim()) ||
        undefined,
      title:
        (typeof plan.title === "string" && plan.title.trim()) ||
        (typeof plan.name === "string" && plan.name.trim()) ||
        (typeof plan.label === "string" && plan.label.trim()) ||
        undefined,
      state,
      availability:
        typeof plan.availability === "string" ? plan.availability : undefined,
      priceMicros:
        typeof priceMicros === "number" && Number.isFinite(priceMicros) ? priceMicros : undefined,
      currency,
      formattedPrice,
      offerTags: Array.isArray(plan.offerTags)
        ? plan.offerTags.map((t) => String(t))
        : undefined,
    });
  }
  return results;
}

export function isStateConsumed(
  isConsumed: unknown,
  consumptionState: unknown,
): boolean {
  if (isConsumed === true) return true;
  if (consumptionState === 1 || consumptionState === "1") return true;
  const text = String(consumptionState ?? "").trim().toUpperCase();
  return text === "CONSUMED" || text === "CONSUMPTION_STATE_CONSUMED";
}

export function isStateAcknowledged(
  isAcknowledged: unknown,
  acknowledgementState: unknown,
  acknowledgementStatus?: unknown,
): boolean {
  if (isAcknowledged === true) return true;
  if (acknowledgementState === 1 || acknowledgementState === "1") return true;
  const text = String(acknowledgementState ?? "").trim().toUpperCase();
  if (text === "ACKNOWLEDGED" || text === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED") return true;
  const status = String(acknowledgementStatus ?? "").trim().toUpperCase();
  return status === "ACKNOWLEDGED" || status === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";
}

export function isExplicitlyUnacknowledged(
  isAcknowledged: unknown,
  acknowledgementState: unknown,
  acknowledgementStatus?: unknown,
): boolean {
  if (isStateAcknowledged(isAcknowledged, acknowledgementState, acknowledgementStatus)) {
    return false;
  }
  if (isAcknowledged === false) return true;
  if (acknowledgementState === 0 || acknowledgementState === "0") return true;
  const state = String(acknowledgementState ?? "").trim().toUpperCase();
  if (
    state === "NOT_ACKNOWLEDGED" ||
    state === "UNACKNOWLEDGED" ||
    state === "PENDING" ||
    state === "ACKNOWLEDGEMENT_STATE_PENDING"
  ) {
    return true;
  }
  const status = String(acknowledgementStatus ?? "").trim().toUpperCase();
  return (
    status === "NOT_ACKNOWLEDGED" ||
    status === "UNACKNOWLEDGED" ||
    status === "PENDING" ||
    status === "ACKNOWLEDGEMENT_STATE_PENDING"
  );
}

export function isStateCanceled(source: unknown): boolean {
  const root = asObj(source);
  if (!root) return false;
  const pd = asObj(root.purchaseDetails);
  const candidates = [
    root.status,
    root.state,
    root.purchaseState,
    root.ledgerStatus,
    root.orderStatus,
    pd?.status,
    pd?.state,
    pd?.purchaseState,
  ];
  for (const val of candidates) {
    if (typeof val === "number") {
      // Google Play PurchaseState: 1 = CANCELED
      if (val === 1) return true;
      continue;
    }
    if (typeof val === "string") {
      const normalized = val.trim().toLowerCase();
      if (
        normalized === "canceled" ||
        normalized === "cancelled" ||
        normalized === "refunded" ||
        normalized === "revoked" ||
        normalized === "voided" ||
        normalized === "purchase_state_canceled" ||
        normalized === "purchase_state_cancelled"
      ) {
        return true;
      }
    }
  }
  if (
    root.canceled === true ||
    root.cancelled === true ||
    root.isCanceled === true ||
    root.isCancelled === true ||
    root.refunded === true ||
    pd?.canceled === true ||
    pd?.cancelled === true
  ) {
    return true;
  }
  return false;
}

export type PlayFinalizeState = {
  hasFinalize: boolean;
  succeeded: boolean;
  failed: boolean;
  needsRetry: boolean;
  unprocessed: boolean;
  consumed: boolean;
  acknowledged: boolean;
  status: string | null;
  error: string | null;
  reason: string | null;
  retryCount: number;
};

export function getPlayFinalizeState(source: unknown): PlayFinalizeState {
  const root = asObj(source);
  const pf = asObj(root?.playFinalize);
  const statusRaw =
    (typeof pf?.status === "string" && pf.status.trim()) ||
    (typeof root?.playFinalizeStatus === "string" && root.playFinalizeStatus.trim()) ||
    null;
  const statusUpper = (statusRaw ?? "").toUpperCase();
  const error =
    (typeof pf?.error === "string" && pf.error.trim()) ||
    (typeof root?.playFinalizeError === "string" && root.playFinalizeError.trim()) ||
    null;
  const reason =
    error ||
    (typeof pf?.reason === "string" && pf.reason.trim()) ||
    (typeof pf?.skipReason === "string" && pf.skipReason.trim()) ||
    (typeof root?.unprocessedReason === "string" && root.unprocessedReason.trim()) ||
    (typeof root?.pendingReason === "string" && root.pendingReason.trim()) ||
    (typeof root?.playFinalizeReason === "string" && root.playFinalizeReason.trim()) ||
    (typeof root?.reason === "string" && root.reason.trim()) ||
    (pf?.ok === false && typeof pf?.message === "string" && pf.message.trim() ? pf.message.trim() : null) ||
    null;
  const retryCountRaw =
    typeof pf?.retryCount === "number"
      ? pf.retryCount
      : typeof root?.playFinalizeRetryCount === "number"
        ? root.playFinalizeRetryCount
        : typeof root?.retryCount === "number"
          ? root.retryCount
          : 0;
  const needsRetry =
    pf?.needsRetry === true || root?.needsRetry === true || statusUpper === "FAILED";
  const failed =
    needsRetry || pf?.ok === false || statusUpper === "FAILED" || statusUpper === "ERROR";
  const consumed =
    pf?.consumed === true ||
    pf?.isConsumed === true ||
    statusUpper === "CONSUMED";
  const acknowledged =
    pf?.acknowledged === true ||
    pf?.isAcknowledged === true ||
    statusUpper === "ACKNOWLEDGED";
  const unprocessedStatus =
    statusUpper === "SKIPPED" ||
    statusUpper === "PENDING" ||
    statusUpper === "UNPROCESSED" ||
    statusUpper === "NOT_CONSUMED" ||
    statusUpper === "UNACKNOWLEDGED";
  const unprocessed = failed || needsRetry || unprocessedStatus;
  const succeeded =
    !unprocessed &&
    (pf?.ok === true ||
      consumed ||
      acknowledged ||
      statusUpper === "SUCCEEDED" ||
      statusUpper === "SUCCESS" ||
      statusUpper === "COMPLETED" ||
      statusUpper === "ALREADY_CONSUMED" ||
      statusUpper === "ALREADY_ACKNOWLEDGED");
  const hasFinalize = Boolean(pf || statusRaw || root?.needsRetry !== undefined || error || reason);
  return {
    hasFinalize,
    succeeded,
    failed,
    needsRetry,
    unprocessed,
    consumed,
    acknowledged,
    status: statusRaw,
    error,
    reason,
    retryCount: Number.isFinite(retryCountRaw) ? retryCountRaw : 0,
  };
}

export function extractUnconsumedItems(res: {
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

export function toOwnedVerifyData(item: IapUnconsumedPurchaseItem): OwnedVerifyData {
  const pd = item.purchaseDetails ?? null;
  const ackStatus =
    typeof item.acknowledgementStatus === "string" ? item.acknowledgementStatus : null;
  const consumed = isStateConsumed(
    item.isConsumed ?? pd?.isConsumed,
    item.consumptionState ?? pd?.consumptionState,
  );
  const acked = isStateAcknowledged(
    item.isAcknowledged ?? pd?.isAcknowledged,
    item.acknowledgementState ?? pd?.acknowledgementState,
    ackStatus,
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
    acknowledgementStatus: ackStatus,
    isConsumed: consumed,
    isAcknowledged:
      acked || (typeof item.isAcknowledged === "boolean" ? item.isAcknowledged : undefined),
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

function extractNativeOptionTitle(
  nativeOpt: BillingPurchaseOption | undefined,
): string | undefined {
  if (!nativeOpt) return undefined;
  const raw = asObj(nativeOpt.raw);
  const candidates = [
    nativeOpt.label,
    raw?.title,
    raw?.name,
    raw?.label,
    raw?.optionTitle,
    raw?.optionName,
    raw?.displayName,
    raw?.purchaseOptionTitle,
  ];
  const ids = new Set(
    [nativeOpt.purchaseOptionId, nativeOpt.offerId, nativeOpt.basePlanId]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase()),
  );
  for (const val of candidates) {
    if (typeof val !== "string") continue;
    const trimmed = val.trim();
    if (!trimmed) continue;
    if (ids.has(trimmed.toLowerCase())) continue;
    if (/^옵션\s*\d+$/.test(trimmed)) continue;
    return trimmed;
  }
  return undefined;
}

export function mergeCatalogWithNativeProducts(
  backendProducts: PublicIapProduct[],
  nativeProducts: BillingProductDetail[],
): PublicIapProduct[] {
  if (!nativeProducts || nativeProducts.length === 0) return backendProducts;
  const nativeById = new Map<string, BillingProductDetail>();
  const nativeByNormalizedId = new Map<string, BillingProductDetail>();
  for (const item of nativeProducts) {
    if (item.productId) {
      nativeById.set(item.productId, item);
      nativeByNormalizedId.set(normalizeIapKey(item.productId), item);
    }
  }

  const seenSkus = new Set<string>();
  const merged: PublicIapProduct[] = backendProducts.map((product) => {
    seenSkus.add(normalizeIapKey(product.sku));
    const nativeMatch =
      nativeById.get(product.sku) ?? nativeByNormalizedId.get(normalizeIapKey(product.sku));
    if (!nativeMatch) return product;

    const nativeTitle = [nativeMatch.title, nativeMatch.name].find(
      (v): v is string =>
        typeof v === "string" && v.trim().length > 0 && v.trim() !== product.sku,
    );
    const title =
      product.title && product.title.trim() && product.title.trim() !== product.sku
        ? product.title
        : nativeTitle ?? product.title;

    const nativeOpts = nativeMatch.purchaseOptions ?? [];
    const enrichOption = (opt: PublicIapPurchaseOption): PublicIapPurchaseOption => {
      const optRec = opt as Record<string, unknown>;
      const optId =
        opt.purchaseOptionId ||
        opt.purchase_option_id ||
        opt.offerId ||
        opt.offer_id ||
        opt.basePlanId;
      const optTarget = typeof optId === "string" ? optId.trim() : "";
      const nativeOpt = nativeOpts.find((n) => {
        if (optTarget) {
          const idMatches = [n.purchaseOptionId, n.offerId, n.basePlanId].some((id) =>
            isSameIapKey(id, optTarget),
          );
          if (idMatches) return true;
        }
        const priceMicros =
          typeof opt.priceMicros === "number"
            ? opt.priceMicros
            : typeof opt.priceAmountMicros === "number"
              ? opt.priceAmountMicros
              : undefined;
        if (typeof priceMicros === "number" && n.priceAmountMicros === priceMicros) {
          return true;
        }
        if (opt.formattedPrice && n.formattedPrice === opt.formattedPrice) {
          return true;
        }
        return false;
      });
      const existingLabel = [
        opt.title,
        opt.name,
        opt.label,
        optRec.optionTitle,
        optRec.optionName,
        optRec.displayName,
      ].find(
        (v): v is string =>
          typeof v === "string" &&
          v.trim().length > 0 &&
          (!optTarget || v.trim().toLowerCase() !== optTarget),
      );
      const nativeLabel = extractNativeOptionTitle(nativeOpt);
      if (!existingLabel && nativeLabel) {
        return {
          ...opt,
          title: nativeLabel,
          ...(opt.formattedPrice ? {} : nativeOpt?.formattedPrice ? { formattedPrice: nativeOpt.formattedPrice } : {}),
        };
      }
      return opt;
    };

    return {
      ...product,
      ...(title ? { title } : {}),
      ...(Array.isArray(product.purchaseOptions)
        ? { purchaseOptions: product.purchaseOptions.map(enrichOption) }
        : {}),
      ...(Array.isArray(product.offers)
        ? { offers: product.offers.map(enrichOption) }
        : {}),
    };
  });

  for (const nativeItem of nativeProducts) {
    if (!nativeItem.productId || seenSkus.has(normalizeIapKey(nativeItem.productId))) continue;
    const nativeTitle = [nativeItem.title, nativeItem.name].find(
      (v): v is string =>
        typeof v === "string" && v.trim().length > 0 && v.trim() !== nativeItem.productId,
    );
    merged.push({
      sku: nativeItem.productId,
      title: nativeTitle,
      productType: nativeItem.productType,
      formattedPrice: nativeItem.formattedPrice,
      priceMicros: nativeItem.priceAmountMicros,
      currency: nativeItem.priceCurrencyCode,
      purchaseOptions: (nativeItem.purchaseOptions ?? []).map((n) => ({
        purchaseOptionId: n.purchaseOptionId,
        offerId: n.offerId,
        basePlanId: n.basePlanId,
        offerToken: n.offerToken,
        formattedPrice: n.formattedPrice,
        priceMicros: n.priceAmountMicros,
        currency: n.priceCurrencyCode,
        title: extractNativeOptionTitle(n),
      })),
    });
  }

  return merged;
}

export function resolveOptionDisplayName(
  product: PublicIapProduct | null | undefined,
  optionId: string | null | undefined,
): string | undefined {
  if (!product || !optionId) return undefined;
  const target = optionId.trim().toLowerCase();
  if (!target) return undefined;
  const lists = [
    Array.isArray(product.purchaseOptions) ? product.purchaseOptions : [],
    Array.isArray(product.offers) ? product.offers : [],
    extractBasePlanOptions(product.basePlans),
  ];
  for (const list of lists) {
    for (const opt of list) {
      if (!opt || typeof opt !== "object") continue;
      const optRec = opt as Record<string, unknown>;
      const candidates = [
        opt.purchaseOptionId,
        opt.purchase_option_id,
        opt.offerId,
        opt.offer_id,
        opt.basePlanId,
      ];
      const matched = candidates.some((c) => isSameIapKey(c, target));
      if (!matched) continue;
      const grantRuleObj = asObj(optRec.grantRule);
      const usageLimitObj = asObj(optRec.usageLimit);
      const name = [
        opt.title,
        opt.name,
        opt.label,
        optRec.optionTitle,
        optRec.optionName,
        optRec.displayName,
        optRec.purchaseOptionTitle,
        grantRuleObj?.label,
        usageLimitObj?.label,
      ].find(
        (v): v is string =>
          typeof v === "string" && v.trim().length > 0 && !isSameIapKey(v, target),
      );
      if (name) return name.trim();
    }
  }
  return undefined;
}

export function extractVerifiedReceipt(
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

  const catalogMatch = sku
    ? catalog.find((p) => p.sku === sku) ?? catalog.find((p) => isSameIapKey(p.sku, sku))
    : undefined;
  const rawTitleCandidates = [
    typeof productObj?.title === "string" ? productObj.title.trim() : "",
    typeof pd?.productTitle === "string" ? pd.productTitle.trim() : "",
    catalogMatch?.title?.trim() ?? "",
  ];
  const title = rawTitleCandidates.find(
    (candidate) => candidate.length > 0 && (!sku || candidate !== sku),
  );

  const optionId =
    (typeof pd?.purchaseOptionId === "string" && pd.purchaseOptionId.trim()) ||
    (typeof selOpt?.purchaseOptionId === "string" && selOpt.purchaseOptionId.trim()) ||
    (typeof pd?.basePlanId === "string" && pd.basePlanId.trim()) ||
    (typeof pd?.offerId === "string" && pd.offerId.trim()) ||
    undefined;

  const explicitOptionLabel = [selOpt?.title, selOpt?.name, selOpt?.label].find(
    (v): v is string =>
      typeof v === "string" &&
      v.trim().length > 0 &&
      (!optionId || v.trim().toLowerCase() !== optionId.toLowerCase()),
  );
  const optionLabel =
    explicitOptionLabel?.trim() ||
    resolveOptionDisplayName(catalogMatch, optionId) ||
    resolveOptionDisplayName(productObj as PublicIapProduct | null, optionId);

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

export function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
