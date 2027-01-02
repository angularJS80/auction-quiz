import type { DiagnosisApiResponse, HitMissStats } from "./types";

export const API_BASE = "https://auction-quiz-api.unbone80.workers.dev";

export class ApiError extends Error {
  status: number;
  code?: string;
  payload?: unknown;

  constructor(message: string, status: number, code?: string, payload?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export async function apiRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
  const rawText = await response.text();
  let parsed: unknown = {};
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { rawText };
    }
  }
  const data = (
    parsed && typeof parsed === "object" ? parsed : { value: parsed }
  ) as T & {
    ok?: boolean;
    error?: string;
    message?: string;
    code?: string;
  };
  if (!response.ok || data.ok === false) {
    throw new ApiError(
      data.error || data.message || `HTTP ${response.status}`,
      response.status,
      typeof data.code === "string" ? data.code : undefined,
      parsed,
    );
  }
  return data;
}

export type KvCacheMeta = {
  version?: string | null;
  etag?: string | null;
  updatedAt?: string;
  serverUpdatedAt?: string | null;
  questionsServerUpdatedAt?: string | null;
  glossaryServerUpdatedAt?: string | null;
  lastDeletedAt?: string | null;
  questionsCount?: number;
  glossaryCount?: number;
  syncedBy?: string;
  trigger?: string;
  bindingName?: string;
};

export type KvCacheStatusResponse = {
  ok: boolean;
  kvBound?: boolean;
  bindingName?: string;
  synced?: boolean;
  keys?: string[];
  meta?: KvCacheMeta | null;
  error?: string;
};

export type KvCacheSyncResponse = {
  ok: boolean;
  message?: string;
  kvBound?: boolean;
  bindingName?: string;
  kvPutCount?: number;
  version?: string | null;
  etag?: string | null;
  syncedAt?: string;
  serverUpdatedAt?: string | null;
  questionsServerUpdatedAt?: string | null;
  glossaryServerUpdatedAt?: string | null;
  lastDeletedAt?: string | null;
  questionsCount?: number;
  glossaryCount?: number;
  syncedBy?: string;
  trigger?: string;
  error?: string;
};

export function getKvCacheStatus(accessToken: string): Promise<KvCacheStatusResponse> {
  return apiRequest<KvCacheStatusResponse>("/api/admin/cache/status", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function syncKvCache(accessToken: string): Promise<KvCacheSyncResponse> {
  return apiRequest<KvCacheSyncResponse>("/api/admin/cache/sync-kv", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function formatKvSyncSummary(data: KvCacheSyncResponse): string {
  const counts: string[] = [];
  if (typeof data.questionsCount === "number") {
    counts.push(`문제 ${data.questionsCount.toLocaleString("ko-KR")}건`);
  }
  if (typeof data.glossaryCount === "number") {
    counts.push(`용어 ${data.glossaryCount.toLocaleString("ko-KR")}건`);
  }
  const base = data.message || "KV 캐시 적재가 완료되었습니다.";
  return counts.length > 0 ? `${base} (${counts.join(" · ")})` : base;
}

export type AdminIapStatusResponse = {
  ok?: boolean;
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export type AdminIapProductRecord = {
  productId?: string;
  product_id?: string;
  id?: string;
  sku?: string;
  title?: string;
  name?: string;
  description?: string;
  productType?: string;
  product_type?: string;
  formattedPrice?: string;
  formatted_price?: string;
  price?: string | number;
  priceAmountMicros?: number;
  price_amount_micros?: number;
  priceCurrencyCode?: string;
  price_currency_code?: string;
  active?: boolean;
  isActive?: boolean;
  is_active?: boolean;
  status?: string;
  purchaseOptions?: PublicIapPurchaseOption[];
  defaultPurchaseOptionId?: string | null;
  basePlans?: Record<string, unknown>[];
  [key: string]: unknown;
};

export type AdminIapProductsResponse = {
  ok?: boolean;
  source?: string;
  products?: AdminIapProductRecord[];
  items?: AdminIapProductRecord[];
  data?: AdminIapProductRecord[];
  count?: number;
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export type AdminIapProductsQuery = {
  source?: "memory" | "db";
  includeInactive?: boolean;
  includeRaw?: boolean;
};

export type AdminIapMutationResponse = {
  ok?: boolean;
  message?: string;
  error?: string;
  syncedCount?: number;
  count?: number;
  [key: string]: unknown;
};

export function getAdminIapStatus(accessToken: string): Promise<AdminIapStatusResponse> {
  return apiRequest<AdminIapStatusResponse>("/api/admin/iap/status", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function getAdminIapProducts(
  accessToken: string,
  options: AdminIapProductsQuery = {},
): Promise<AdminIapProductsResponse> {
  const params = new URLSearchParams();
  if (options.source) params.set("source", options.source);
  if (options.includeInactive) params.set("includeInactive", "true");
  if (options.includeRaw) params.set("includeRaw", "true");
  const query = params.toString();
  const path = query ? `/api/admin/iap/products?${query}` : "/api/admin/iap/products";
  return apiRequest<AdminIapProductsResponse>(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function syncAdminIapProducts(accessToken: string): Promise<AdminIapMutationResponse> {
  return apiRequest<AdminIapMutationResponse>("/api/admin/iap/sync", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function reloadAdminIapCache(accessToken: string): Promise<AdminIapMutationResponse> {
  return apiRequest<AdminIapMutationResponse>("/api/admin/iap/cache/reload", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export type PublicIapPurchaseOption = {
  purchaseOptionId?: string;
  purchase_option_id?: string;
  offerId?: string;
  offer_id?: string;
  basePlanId?: string;
  offerToken?: string;
  offer_token?: string;
  title?: string;
  name?: string;
  label?: string;
  description?: string;
  state?: string;
  type?: string;
  availability?: string;
  regionCode?: string;
  legacyCompatible?: boolean;
  multiQuantityEnabled?: boolean;
  offerTags?: string[];
  status?: string;
  priceMicros?: number;
  priceAmountMicros?: number;
  currency?: string;
  priceCurrencyCode?: string;
  formattedPrice?: string;
  formatted_price?: string;
  [key: string]: unknown;
};

export type PublicIapDefaultInitialQuota = {
  quotaKey?: string;
  count?: number;
  limitCount?: number;
  matchedSku?: string | null;
  source?: string | null;
};

export type PublicIapRuleItem = {
  sku: string;
  productType?: string | null;
  title?: string | null;
  formattedPrice?: string | null;
  priceMicros?: number | null;
  currency?: string | null;
  productSynced?: boolean;
  quotaKey?: string;
  grantType?: "count" | "unlimited_days" | "unlimited_forever" | string;
  limitCount?: number | null;
  grantCount?: number | null;
  unlimitedDays?: number | null;
  isUnlimited?: boolean;
  label?: string | null;
  ruleSource?: string | null;
  [key: string]: unknown;
};

export type PublicIapRulesResponse = {
  ok?: boolean;
  syncedAt?: string;
  count?: number;
  defaultInitialQuota?: PublicIapDefaultInitialQuota | null;
  rules?: PublicIapRuleItem[];
  error?: string;
};

export type PublicIapProduct = {
  sku: string;
  productType?: string;
  status?: string;
  title?: string;
  description?: string;
  priceMicros?: number;
  currency?: string;
  formattedPrice?: string;
  purchaseType?: string;
  defaultLanguage?: string;
  syncedAt?: string;
  purchaseOptions?: PublicIapPurchaseOption[];
  defaultPurchaseOptionId?: string | null;
  basePlans?: Record<string, unknown>[];
  offers?: PublicIapPurchaseOption[];
  grantRule?: Record<string, unknown> | null;
  usageLimit?: number | Record<string, unknown> | null;
  [key: string]: unknown;
};

export type PublicIapProductsResponse = {
  ok?: boolean;
  source?: string;
  syncedAt?: string;
  count?: number;
  defaultInitialQuota?: PublicIapDefaultInitialQuota | null;
  products?: PublicIapProduct[];
  error?: string;
};

export function getPublicIapProducts(): Promise<PublicIapProductsResponse> {
  return apiRequest<PublicIapProductsResponse>("/api/iap/products");
}

export function getPublicIapRules(
  options: { quotaKey?: string; lang?: string } = {},
): Promise<PublicIapRulesResponse> {
  const params = new URLSearchParams();
  if (options.quotaKey) params.set("quotaKey", options.quotaKey);
  if (options.lang) params.set("lang", options.lang);
  const query = params.toString();
  const path = query ? `/api/iap/rules?${query}` : "/api/iap/rules";
  return apiRequest<PublicIapRulesResponse>(path);
}

export type IapQuotaResponse = {
  ok?: boolean;
  quotaKey?: string;
  remaining?: number;
  balance?: number;
  count?: number;
  remainingCount?: number;
  initialLimitCount?: number;
  defaultInitialQuota?: PublicIapDefaultInitialQuota | null;
  unlimited?: boolean;
  isUnlimited?: boolean;
  unlimitedUntil?: string | null;
  unlimited_until?: string | null;
  isSubscribed?: boolean;
  subscriptionStatus?:
    | "none"
    | "active"
    | "canceled_active"
    | "in_grace_period"
    | "on_hold"
    | "paused"
    | "pending"
    | "expired"
    | (string & {});
  willCancelAtExpiry?: boolean;
  autoRenewEnabled?: boolean | null;
  subscription?: IapSubscriptionItem | null;
  subscriptions?: IapSubscriptionItem[];
  subscriptionLastSyncedAt?: string | null;
  quota?: Record<string, unknown>;
  quotas?: Array<Record<string, unknown>>;
  products?: PublicIapProduct[];
  availableProducts?: PublicIapProduct[];
  rules?: PublicIapRuleItem[];
  logs?: Array<Record<string, unknown>>;
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export type IapPurchaseDetails = {
  sku?: string;
  productId?: string;
  productTitle?: string | null;
  productType?: "inapp" | "subscription" | string;
  purchaseOptionId?: string | null;
  basePlanId?: string | null;
  offerId?: string | null;
  offerTags?: string[];
  quantity?: number | null;
  orderId?: string | null;
  expiryTime?: string | null;
  purchaseState?: string | number | null;
  consumptionState?: string | number | null;
  acknowledgementState?: string | number | null;
  isConsumed?: boolean;
  isAcknowledged?: boolean;
  isActive?: boolean;
  selectedOption?: PublicIapPurchaseOption | null;
  usageLimit?: Record<string, unknown> | null;
  [key: string]: unknown;
};

export type IapVerifyRequest = {
  purchaseToken: string;
  sku?: string;
  productId?: string;
  productType?: "auto" | "inapp" | "subscription";
  strict?: boolean;
};

export type IapVerifyResponse = IapPurchaseDetails & {
  ok?: boolean;
  alreadyProcessed?: boolean;
  product?: PublicIapProduct | null;
  purchaseDetails?: IapPurchaseDetails | null;
  message?: string;
  error?: string;
};

export type IapPlayFinalizeResult = {
  ok?: boolean;
  status?: string | null;
  action?: string | null;
  consumed?: boolean;
  acknowledged?: boolean;
  isConsumed?: boolean;
  isAcknowledged?: boolean;
  needsRetry?: boolean;
  retryCount?: number | null;
  error?: string | null;
  message?: string | null;
  [key: string]: unknown;
};

export type IapQuotaGrantRequest = {
  sku?: string;
  productId?: string;
  productType?: "inapp" | "subscription" | "auto";
  purchaseToken: string;
  orderId?: string;
  idempotencyKey?: string;
  autoFinalize?: boolean;
};

export type IapQuotaGrantResponse = {
  ok?: boolean;
  sku?: string;
  productId?: string;
  productType?: "inapp" | "subscription" | string;
  alreadyProcessed?: boolean;
  granted?: number;
  grantedCount?: number;
  grantType?: string;
  remaining?: number;
  unlimited?: boolean;
  unlimitedUntil?: string | null;
  quota?: Record<string, unknown>;
  purchaseDetails?: IapPurchaseDetails | null;
  selectedOption?: PublicIapPurchaseOption | null;
  usageLimit?: Record<string, unknown> | null;
  consumptionState?: string | number | null;
  acknowledgementState?: string | number | null;
  isConsumed?: boolean;
  isAcknowledged?: boolean;
  playFinalize?: IapPlayFinalizeResult | null;
  playFinalizeStatus?: string | null;
  playFinalizeError?: string | null;
  playFinalizeRetryCount?: number | null;
  needsRetry?: boolean;
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export type IapQuotaConsumeRequest = {
  quotaKey?: string;
  amount?: number;
  idempotencyKey?: string;
  reason?: string;
  meta?: Record<string, unknown>;
};

export type IapQuotaConsumeResponse = {
  ok?: boolean;
  unlimited?: boolean;
  isSubscribed?: boolean;
  subscriptionStatus?: string;
  exemptedBySubscription?: boolean;
  deducted?: number;
  remaining?: number;
  quota?: Record<string, unknown>;
  message?: string;
  error?: string;
  code?: string;
  [key: string]: unknown;
};

export function verifyIapPurchase(
  accessToken: string,
  payload: IapVerifyRequest,
): Promise<IapVerifyResponse> {
  return apiRequest<IapVerifyResponse>("/api/iap/verify", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export function getIapQuota(
  accessToken: string,
  options: {
    quotaKey?: string;
    includeProducts?: boolean;
    includeLogs?: boolean;
    lang?: string;
    limit?: number;
  } = {},
): Promise<IapQuotaResponse> {
  const params = new URLSearchParams();
  if (options.quotaKey) params.set("quotaKey", options.quotaKey);
  if (typeof options.includeProducts === "boolean") {
    params.set("includeProducts", String(options.includeProducts));
  }
  if (typeof options.includeLogs === "boolean") {
    params.set("includeLogs", String(options.includeLogs));
  }
  if (options.lang) params.set("lang", options.lang);
  if (typeof options.limit === "number") params.set("limit", String(options.limit));
  const query = params.toString();
  const path = query ? `/api/iap/quota?${query}` : "/api/iap/quota";
  return apiRequest<IapQuotaResponse>(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function grantIapQuota(
  accessToken: string,
  payload: IapQuotaGrantRequest,
): Promise<IapQuotaGrantResponse> {
  return apiRequest<IapQuotaGrantResponse>("/api/iap/quota/grant", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export function consumeIapQuota(
  accessToken: string,
  payload: IapQuotaConsumeRequest = {},
): Promise<IapQuotaConsumeResponse> {
  return apiRequest<IapQuotaConsumeResponse>("/api/iap/quota/consume", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export type IapUnconsumedPurchaseItem = IapPurchaseDetails & {
  id?: number | null;
  logId?: number | null;
  pendingId?: number | null;
  recordType?: "grant" | "pending_grant" | string;
  purchaseToken?: string | null;
  maskedPurchaseToken?: string | null;
  userKey?: string | null;
  quotaKey?: string | null;
  alreadyGranted?: boolean;
  grantedToCurrentUser?: boolean;
  alreadyProcessed?: boolean;
  needsGrant?: boolean;
  isConsumed?: boolean;
  isAcknowledged?: boolean;
  consumptionState?: string | number | null;
  consumptionStatus?: string | null;
  acknowledgementState?: string | number | null;
  acknowledgementStatus?: string | null;
  playFinalize?: IapPlayFinalizeResult | null;
  playFinalizeStatus?: string | null;
  playFinalizeError?: string | null;
  playFinalizeRetryCount?: number | null;
  retryCount?: number | null;
  needsRetry?: boolean;
  product?: PublicIapProduct | null;
  purchaseDetails?: IapPurchaseDetails | null;
  selectedOption?: PublicIapPurchaseOption | null;
  usageLimit?: Record<string, unknown> | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  grantedAt?: string | null;
  refundEligible?: boolean;
  canRefund?: boolean;
  isUsed?: boolean;
  usedCountAfterPurchase?: number | null;
  refundStatus?: string | null;
  refundIneligibleReason?: string | null;
  refundMessage?: string | null;
  isFromRtdn?: boolean;
  rtdnProcessed?: boolean;
  rtdnEventType?: string | null;
  rtdnReceivedAt?: string | null;
  source?: string | null;
  ok?: boolean;
  error?: string | null;
  message?: string | null;
  [key: string]: unknown;
};

export type IapUnconsumedSummary = {
  total?: number;
  unconsumedCount?: number;
  consumedCount?: number;
  unacknowledgedCount?: number;
  acknowledgedCount?: number;
  failedCount?: number;
  needsRetryCount?: number;
  needsGrantCount?: number;
  pendingGrantCount?: number;
  alreadyGrantedCount?: number;
  refreshedCount?: number;
  refundableCount?: number;
  [key: string]: unknown;
};

export type IapRefundPayload = {
  purchaseId?: number;
  purchaseToken?: string;
  orderId?: string;
  productType?: "inapp" | "subscription" | "auto";
  sku?: string;
  [key: string]: unknown;
};

export type IapRefundResponse = IapPurchaseActionResponse & {
  ok?: boolean;
  refunded?: boolean;
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export function refundIapPurchase(
  accessToken: string,
  payload: IapRefundPayload,
): Promise<IapRefundResponse> {
  return apiRequest<IapRefundResponse>("/api/iap/purchases/refund", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export type IapUnconsumedPurchasesResponse = {
  ok?: boolean;
  purchases?: IapUnconsumedPurchaseItem[];
  items?: IapUnconsumedPurchaseItem[];
  results?: IapUnconsumedPurchaseItem[];
  unconsumed?: IapUnconsumedPurchaseItem[];
  summary?: IapUnconsumedSummary | null;
  quotas?: Array<Record<string, unknown>>;
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export type IapUnconsumedQueryOptions = {
  refreshPlay?: boolean;
  includeConsumed?: boolean;
  includeToken?: boolean;
  productType?: "inapp" | "subscription" | "all";
  quotaKey?: string;
  limit?: number;
};

export type IapUnconsumedBatchVerifyPayload = {
  purchaseTokens?: string[];
  purchases?: Array<{
    purchaseToken: string;
    sku?: string;
    productId?: string;
    productType?: "inapp" | "subscription" | "auto";
    orderId?: string;
    [key: string]: unknown;
  }>;
  productType?: "inapp" | "subscription" | "auto";
  includeConsumed?: boolean;
  includeRule?: boolean;
};

export type IapPurchaseActionPayload = {
  purchaseToken: string;
  sku?: string;
  productId?: string;
  productType?: "inapp" | "subscription" | "auto";
  developerPayload?: string;
  orderId?: string;
  [key: string]: unknown;
};

export type IapPurchaseActionResponse = {
  ok?: boolean;
  purchaseToken?: string;
  sku?: string;
  productId?: string;
  orderId?: string;
  isConsumed?: boolean;
  isAcknowledged?: boolean;
  consumptionState?: string | number | null;
  consumptionStatus?: string | null;
  acknowledgementState?: string | number | null;
  acknowledgementStatus?: string | null;
  message?: string;
  error?: string;
  code?: string;
  [key: string]: unknown;
};

export type AdminBatchConsumePayload = {
  mode?: "consume" | "acknowledge" | "both";
  dryRun?: boolean;
  grantPending?: boolean;
  consumeOnly?: boolean;
  consumeCanceled?: boolean;
  userKey?: string;
  logIds?: number[];
  pendingIds?: number[];
  purchaseIds?: number[];
  purchaseTokens?: string[];
  limit?: number;
  [key: string]: unknown;
};

export type AdminBatchConsumeResponse = {
  ok?: boolean;
  mode?: string;
  dryRun?: boolean;
  summary?: Record<string, unknown> | null;
  items?: Array<Record<string, unknown>>;
  results?: Array<Record<string, unknown>>;
  targets?: Array<Record<string, unknown>>;
  processed?: number;
  consumed?: number;
  acknowledged?: number;
  skipped?: number;
  failed?: number;
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export type IapPurchaseLedgerStatus =
  | "all"
  | "completed"
  | "pending_payment"
  | "pending_grant"
  | "grant_failed"
  | "canceled"
  | (string & {});

export type IapPurchasesQueryOptions = {
  status?: IapPurchaseLedgerStatus;
  productType?: "all" | "inapp" | "subscription";
  includeToken?: boolean;
  limit?: number;
  offset?: number;
};

export type IapPurchasesResponse = IapUnconsumedPurchasesResponse & {
  total?: number;
  count?: number;
};

export function getIapPurchases(
  accessToken: string,
  options: IapPurchasesQueryOptions = {},
): Promise<IapPurchasesResponse> {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.productType) params.set("productType", options.productType);
  if (typeof options.includeToken === "boolean") {
    params.set("includeToken", String(options.includeToken));
  }
  if (typeof options.limit === "number") params.set("limit", String(options.limit));
  if (typeof options.offset === "number") params.set("offset", String(options.offset));
  const query = params.toString();
  const path = query ? `/api/iap/purchases?${query}` : "/api/iap/purchases";
  return apiRequest<IapPurchasesResponse>(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function getUnconsumedIapPurchases(
  accessToken: string,
  options: IapUnconsumedQueryOptions = {},
): Promise<IapUnconsumedPurchasesResponse> {
  const params = new URLSearchParams();
  if (typeof options.refreshPlay === "boolean") {
    params.set("refreshPlay", String(options.refreshPlay));
  }
  if (typeof options.includeConsumed === "boolean") {
    params.set("includeConsumed", String(options.includeConsumed));
  }
  if (typeof options.includeToken === "boolean") {
    params.set("includeToken", String(options.includeToken));
  }
  if (options.productType) params.set("productType", options.productType);
  if (options.quotaKey) params.set("quotaKey", options.quotaKey);
  if (typeof options.limit === "number") params.set("limit", String(options.limit));
  const query = params.toString();
  const path = query ? `/api/iap/purchases/unconsumed?${query}` : "/api/iap/purchases/unconsumed";
  return apiRequest<IapUnconsumedPurchasesResponse>(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function verifyUnconsumedIapPurchases(
  accessToken: string,
  payload: IapUnconsumedBatchVerifyPayload,
): Promise<IapUnconsumedPurchasesResponse> {
  return apiRequest<IapUnconsumedPurchasesResponse>("/api/iap/purchases/unconsumed", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export function consumeIapPurchase(
  accessToken: string,
  payload: IapPurchaseActionPayload,
): Promise<IapPurchaseActionResponse> {
  return apiRequest<IapPurchaseActionResponse>("/api/iap/purchases/consume", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export function acknowledgeIapPurchase(
  accessToken: string,
  payload: IapPurchaseActionPayload,
): Promise<IapPurchaseActionResponse> {
  return apiRequest<IapPurchaseActionResponse>("/api/iap/purchases/acknowledge", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export type IapSubscriptionItem = {
  purchaseToken?: string;
  sku?: string;
  productId?: string;
  orderId?: string;
  productType?: string;
  basePlanId?: string;
  offerId?: string;
  autoRenewing?: boolean;
  autoRenewEnabled?: boolean;
  willCancelAtExpiry?: boolean;
  expiryTime?: string;
  expiry_time?: string;
  status?: string;
  subscriptionStatus?: string;
  isSubscribed?: boolean;
  isFromRtdn?: boolean;
  rtdnProcessed?: boolean;
  rtdnEventType?: string | null;
  rtdnReceivedAt?: string | null;
  source?: string | null;
  lastSyncedAt?: string | null;
  [key: string]: unknown;
};

export type IapSubscriptionsResponse = {
  ok?: boolean;
  isSubscribed?: boolean;
  subscriptionStatus?: string;
  willCancelAtExpiry?: boolean;
  autoRenewEnabled?: boolean | null;
  subscriptionLastSyncedAt?: string | null;
  subscription?: IapSubscriptionItem | null;
  subscriptions?: IapSubscriptionItem[];
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export type IapSubscriptionSyncPayload = {
  purchases?: Array<{
    purchaseToken?: string;
    sku?: string;
    productId?: string;
    orderId?: string;
    productType?: string;
    [key: string]: unknown;
  }>;
  reconcileMissing?: boolean;
  autoAcknowledge?: boolean;
  source?: string;
  reason?: string;
  [key: string]: unknown;
};

export function getIapSubscriptions(accessToken: string): Promise<IapSubscriptionsResponse> {
  return apiRequest<IapSubscriptionsResponse>("/api/iap/subscriptions", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function syncIapSubscriptions(
  accessToken: string,
  payload: IapSubscriptionSyncPayload,
): Promise<IapSubscriptionsResponse> {
  return apiRequest<IapSubscriptionsResponse>("/api/iap/subscriptions/sync", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export type IapPurchaseSyncPayload = {
  purchaseToken: string;
  purchase_token?: string;
  sku?: string;
  productId?: string;
  product_id?: string;
  productType?: "inapp" | "subscription" | "auto";
  orderId?: string;
  [key: string]: unknown;
};

export type IapPurchaseSyncResponse = IapPurchaseActionResponse & {
  ok?: boolean;
  purchaseToken?: string;
  purchaseDetails?: IapPurchaseDetails | null;
  status?: string;
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export function syncIapPurchase(
  accessToken: string,
  payload: IapPurchaseSyncPayload,
): Promise<IapPurchaseSyncResponse> {
  return apiRequest<IapPurchaseSyncResponse>("/api/iap/purchases/sync", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export function getAdminUnconsumedIapPurchases(
  accessToken: string,
  options: IapUnconsumedQueryOptions & { userKey?: string } = {},
): Promise<IapUnconsumedPurchasesResponse> {
  const params = new URLSearchParams();
  if (options.userKey?.trim()) params.set("userKey", options.userKey.trim());
  if (typeof options.refreshPlay === "boolean") {
    params.set("refreshPlay", String(options.refreshPlay));
  }
  if (typeof options.includeConsumed === "boolean") {
    params.set("includeConsumed", String(options.includeConsumed));
  }
  if (typeof options.includeToken === "boolean") {
    params.set("includeToken", String(options.includeToken));
  }
  if (options.productType) params.set("productType", options.productType);
  if (options.quotaKey) params.set("quotaKey", options.quotaKey);
  if (typeof options.limit === "number") params.set("limit", String(options.limit));
  const query = params.toString();
  const path = query
    ? `/api/admin/iap/purchases/unconsumed?${query}`
    : "/api/admin/iap/purchases/unconsumed";
  return apiRequest<IapUnconsumedPurchasesResponse>(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export type AdminPurchaseStatusFilter =
  | "all"
  | "unconsumed"
  | "consumed"
  | "unacknowledged"
  | "failed"
  | "pending_grant"
  | "pending_payment"
  | "completed"
  | "canceled";

export type AdminPurchasesQueryOptions = {
  userKey?: string;
  quotaKey?: string;
  productType?: "inapp" | "subscription" | "all";
  status?: AdminPurchaseStatusFilter;
  includePendingGrant?: boolean;
  includeToken?: boolean;
  refreshPlay?: boolean;
  limit?: number;
  offset?: number;
};

export type AdminDeletePurchasesPayload = {
  logIds?: number[];
  logId?: number;
  pendingIds?: number[];
  purchaseIds?: number[];
  purchaseId?: number;
  purchaseTokens?: string[];
  purchaseToken?: string;
  orderId?: string;
  userKey?: string;
  adjustQuota?: boolean;
  consumeOnPlay?: boolean;
  consumeCanceled?: boolean;
  [key: string]: unknown;
};

export type AdminDeletePurchasesResponse = {
  ok?: boolean;
  deletedCount?: number;
  deletedIds?: number[];
  deletedPurchases?: Array<Record<string, unknown>>;
  playConsumeResults?: Array<Record<string, unknown>>;
  stillUnconsumedCount?: number;
  unconsumedWarning?: string;
  quotaAdjusted?: boolean;
  adjustedQuotas?: Array<Record<string, unknown>>;
  message?: string;
  error?: string;
  code?: string;
  [key: string]: unknown;
};

export function getAdminIapPurchases(
  accessToken: string,
  options: AdminPurchasesQueryOptions = {},
): Promise<IapUnconsumedPurchasesResponse & { hasMore?: boolean }> {
  const params = new URLSearchParams();
  if (options.userKey?.trim()) params.set("userKey", options.userKey.trim());
  if (options.quotaKey?.trim()) params.set("quotaKey", options.quotaKey.trim());
  if (options.productType) params.set("productType", options.productType);
  if (options.status) params.set("status", options.status);
  if (typeof options.includePendingGrant === "boolean") {
    params.set("includePendingGrant", String(options.includePendingGrant));
  }
  if (typeof options.includeToken === "boolean") {
    params.set("includeToken", String(options.includeToken));
  }
  if (typeof options.refreshPlay === "boolean") {
    params.set("refreshPlay", String(options.refreshPlay));
  }
  if (typeof options.limit === "number") params.set("limit", String(options.limit));
  if (typeof options.offset === "number") params.set("offset", String(options.offset));
  const query = params.toString();
  const path = query ? `/api/admin/iap/purchases?${query}` : "/api/admin/iap/purchases";
  return apiRequest<IapUnconsumedPurchasesResponse & { hasMore?: boolean }>(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function deleteAdminIapPurchaseById(
  accessToken: string,
  logId: number,
  adjustQuota = false,
  consumeOnPlay = false,
  consumeCanceled = true,
): Promise<AdminDeletePurchasesResponse> {
  const params = new URLSearchParams();
  if (adjustQuota) params.set("adjustQuota", "true");
  if (consumeOnPlay) params.set("consumeOnPlay", "true");
  if (!consumeCanceled) params.set("consumeCanceled", "false");
  const query = params.toString();
  const path = query
    ? `/api/admin/iap/purchases/${logId}?${query}`
    : `/api/admin/iap/purchases/${logId}`;
  return apiRequest<AdminDeletePurchasesResponse>(path, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function deleteAdminIapPurchases(
  accessToken: string,
  payload: AdminDeletePurchasesPayload,
): Promise<AdminDeletePurchasesResponse> {
  return apiRequest<AdminDeletePurchasesResponse>("/api/admin/iap/purchases", {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export function adminBatchConsumeIapPurchases(
  accessToken: string,
  payload: AdminBatchConsumePayload,
): Promise<AdminBatchConsumeResponse> {
  return apiRequest<AdminBatchConsumeResponse>("/api/admin/iap/purchases/consume", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export type AdminPurchasesCleanupPayload = {
  logIds?: number[];
  pendingIds?: number[];
  purchaseIds?: number[];
  purchaseTokens?: string[];
  orderId?: string;
  userKey?: string;
  statusFilter?: "all" | "unconsumed" | "pending_grant" | "canceled";
  consumeOnly?: boolean;
  consumeCanceled?: boolean;
  deleteOnPlaySuccess?: boolean;
  dbActionOnCanceledFail?: "delete" | "mark_canceled";
  adjustQuota?: boolean;
  limit?: number;
  dryRun?: boolean;
  [key: string]: unknown;
};

export type AdminPurchasesCleanupResponse = {
  ok?: boolean;
  message?: string;
  error?: string;
  code?: string;
  summary?: {
    total?: number;
    attempted?: number;
    consumedCount?: number;
    deletedCount?: number;
    markedCanceledCount?: number;
    skippedCount?: number;
    failedCount?: number;
    quotaAdjustedCount?: number;
    [key: string]: unknown;
  };
  results?: Array<Record<string, unknown>>;
  playErrors?: Array<Record<string, unknown>>;
  deletedCount?: number;
  deletedIds?: number[];
  quotaAdjusted?: boolean;
  [key: string]: unknown;
};

export function adminCleanupIapPurchases(
  accessToken: string,
  payload: AdminPurchasesCleanupPayload,
): Promise<AdminPurchasesCleanupResponse> {
  return apiRequest<AdminPurchasesCleanupResponse>("/api/admin/iap/purchases/cleanup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export type AdminIapRuleRecord = {
  sku: string;
  quotaKey?: string;
  quota_key?: string;
  grantType?: "count" | "unlimited_days" | "unlimited_forever";
  grant_type?: "count" | "unlimited_days" | "unlimited_forever";
  grantCount?: number | null;
  grant_count?: number | null;
  unlimitedDays?: number | null;
  unlimited_days?: number | null;
  isActive?: boolean;
  is_active?: boolean | number;
  description?: string | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  [key: string]: unknown;
};

export type AdminIapRulesResponse = {
  ok?: boolean;
  rules?: AdminIapRuleRecord[];
  items?: AdminIapRuleRecord[];
  message?: string;
  error?: string;
  [key: string]: unknown;
};

export type AdminIapRuleUpsertPayload = {
  quotaKey?: string;
  grantType: "count" | "unlimited_days" | "unlimited_forever";
  grantCount?: number;
  unlimitedDays?: number;
  isActive?: boolean;
  description?: string;
};

export function getAdminIapRules(accessToken: string): Promise<AdminIapRulesResponse> {
  return apiRequest<AdminIapRulesResponse>("/api/admin/iap/rules", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function upsertAdminIapRule(
  accessToken: string,
  sku: string,
  payload: AdminIapRuleUpsertPayload,
): Promise<{ ok?: boolean; rule?: AdminIapRuleRecord; message?: string; error?: string }> {
  return apiRequest(`/api/admin/iap/rules/${encodeURIComponent(sku)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminIapRule(
  accessToken: string,
  sku: string,
): Promise<{ ok?: boolean; deleted?: boolean; message?: string; error?: string }> {
  return apiRequest(`/api/admin/iap/rules/${encodeURIComponent(sku)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export type DayProgressItem = {
  answeredCount: number;
  correctCount: number;
  totalCount: number;
  completed: boolean;
  scoreRate?: number;
};

export type QuizDaysProgressResponse = {
  ok: boolean;
  userKey?: string;
  studyStartDate?: string;
  study_start_date?: string;
  todayDayNumber?: number;
  todayDate?: string;
  category?: string;
  categoryLabel?: string;
  totalQuestionsPerDay?: number;
  solvedDays?: number[];
  completedDays?: number[];
  solvedDayCount?: number;
  completedDayCount?: number;
  days?: Record<string, DayProgressItem>;
  error?: string;
};

export function getQuizDaysProgress(options: {
  accessToken?: string;
  userKey?: string;
  category?: "essential" | "practice" | "anyone" | "all";
  limit?: number;
}): Promise<QuizDaysProgressResponse> {
  const params = new URLSearchParams({
    category: options.category ?? "essential",
    limit: String(options.limit ?? 5),
  });
  const headers: HeadersInit = {};
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  } else if (options.userKey) {
    params.set("userKey", options.userKey);
  }
  return apiRequest<QuizDaysProgressResponse>(
    `/api/quiz/days/progress?${params.toString()}`,
    { headers },
  );
}

export type CalendarDayEntry = {
  date?: string;
  day?: number;
  dayNumber?: number;
  curriculumDay?: number;
  answeredCount?: number;
  correctCount?: number;
  totalCount?: number;
  completed?: boolean;
  scoreRate?: number;
  isToday?: boolean;
};

export type ProgressCalendarResponse = {
  ok: boolean;
  userKey?: string;
  year?: number;
  month?: number;
  studyStartDate?: string;
  study_start_date?: string;
  todayDate?: string;
  todayDayNumber?: number;
  todayDay?: number;
  calendar?: Record<string, CalendarDayEntry> | CalendarDayEntry[];
  days?: Record<string, CalendarDayEntry> | CalendarDayEntry[];
  dates?: Record<string, CalendarDayEntry> | CalendarDayEntry[];
  error?: string;
};

export function getProgressCalendar(options: {
  year: number;
  month: number;
  accessToken?: string;
  userKey?: string;
  category?: "essential" | "practice" | "anyone" | "all";
  limit?: number;
}): Promise<ProgressCalendarResponse> {
  const params = new URLSearchParams({
    year: String(options.year),
    month: String(options.month),
    category: options.category ?? "essential",
    limit: String(options.limit ?? 5),
  });
  const headers: HeadersInit = {};
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  } else if (options.userKey) {
    params.set("userKey", options.userKey);
  }
  return apiRequest<ProgressCalendarResponse>(
    `/api/progress/calendar?${params.toString()}`,
    { headers },
  );
}

export type UpdateMeStartDateResponse = {
  ok: boolean;
  studyStartDate?: string;
  study_start_date?: string;
  todayDayNumber?: number;
  todayDate?: string;
  message?: string;
  error?: string;
};

export function updateStudyStartDate(
  accessToken: string,
  studyStartDate: string,
): Promise<UpdateMeStartDateResponse> {
  return apiRequest<UpdateMeStartDateResponse>("/api/me", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      studyStartDate,
      study_start_date: studyStartDate,
    }),
  });
}

export type AdminDeleteUserResponse = {
  ok: boolean;
  deleted?: boolean;
  userKey?: string;
  deletedCount?: number;
  deletedByTable?: Record<string, number>;
  supabaseAccountDeleted?: boolean;
  message?: string;
  error?: string;
};

export function deleteUserByAdmin(
  adminToken: string,
  userKey: string,
  deleteAuthUser = false,
): Promise<AdminDeleteUserResponse> {
  return apiRequest<AdminDeleteUserResponse>("/api/admin/users/delete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ userKey, deleteAuthUser }),
  });
}

export type DeleteCurrentUserResponse = {
  ok: boolean;
  deleted?: boolean;
  withdrawn?: boolean;
  userKey?: string;
  sub?: string;
  deletedCount?: number;
  deletedByTable?: Record<string, number>;
  supabaseAccountDeleted?: boolean;
  message?: string;
  error?: string;
};

export function deleteCurrentUser(accessToken: string): Promise<DeleteCurrentUserResponse> {
  return apiRequest<DeleteCurrentUserResponse>("/api/me", {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
}

export type MergeGuestResponse = {
  ok: boolean;
  fromUserKey?: string;
  toUserKey?: string;
  merged?: {
    submissions?: number;
    favorites?: number;
    reactions?: number;
    comments?: number;
    rank?: boolean;
    dailyProgressDays?: number;
    transferredNickname?: string | null;
  };
  error?: string;
  message?: string;
};

export function mergeGuestAccount(
  accessToken: string,
  fromUserKey: string,
): Promise<MergeGuestResponse> {
  return apiRequest<MergeGuestResponse>("/api/account/merge-guest", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ fromUserKey }),
  });
}

export type AdTypeKey =
  | "banner"
  | "interstitial"
  | "rewarded"
  | "rewarded_interstitial"
  | "native"
  | "app_open";

export type AdTypesMap = Partial<Record<AdTypeKey, boolean>> & Record<string, boolean | undefined>;

export type SupportedAdTypeItem = {
  code: string;
  label?: string;
  defaultEnabled?: boolean;
};

export type AdModeResponse = {
  ok: boolean;
  apiVersion?: string;
  source?: string;
  userSource?: string;
  userKey?: string;
  enabled: boolean;
  globalEnabled?: boolean;
  userAdModeEnabled?: boolean;
  effectiveEnabled?: boolean;
  testMode?: boolean;
  adTypes?: AdTypesMap;
  effectiveAdTypes?: AdTypesMap;
  supportedAdTypes?: Array<string | SupportedAdTypeItem>;
  updatedBy?: string | null;
  updatedAt?: string | null;
  message?: string;
  error?: string;
};

export type UpdateAdModePayload = {
  enabled?: boolean;
  testMode?: boolean;
  adTypes?: AdTypesMap;
};

export function getAdMode(
  forceFresh = false,
  options?: { accessToken?: string; userKey?: string },
): Promise<AdModeResponse> {
  const params = new URLSearchParams();
  if (forceFresh) params.set("fresh", "true");
  if (options?.userKey) params.set("userKey", options.userKey);
  const query = params.toString();
  const path = query ? `/api/ad-mode?${query}` : "/api/ad-mode";
  const init = options?.accessToken
    ? { headers: { Authorization: `Bearer ${options.accessToken}` } }
    : undefined;
  return apiRequest<AdModeResponse>(path, init);
}

export function getAdminAdMode(accessToken: string, forceFresh = false): Promise<AdModeResponse> {
  const path = forceFresh ? "/api/admin/ad-mode?fresh=true" : "/api/admin/ad-mode";
  return apiRequest<AdModeResponse>(path, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function updateAdminAdMode(
  accessToken: string,
  payload: UpdateAdModePayload,
): Promise<AdModeResponse> {
  return apiRequest<AdModeResponse>("/api/admin/ad-mode", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });
}

export type UserAdModeResponse = {
  ok: boolean;
  userKey?: string;
  source?: string;
  adModeEnabled: boolean;
  globalAdModeEnabled?: boolean;
  effectiveAdModeEnabled?: boolean;
  message?: string;
  error?: string;
};

export function getAdminUserAdMode(
  accessToken: string,
  userKey: string,
  forceFresh = false,
): Promise<UserAdModeResponse> {
  const suffix = forceFresh ? "?fresh=true" : "";
  return apiRequest<UserAdModeResponse>(
    `/api/admin/users/${encodeURIComponent(userKey)}/ad-mode${suffix}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
}

export function updateAdminUserAdMode(
  accessToken: string,
  userKey: string,
  adModeEnabled: boolean,
): Promise<UserAdModeResponse> {
  return apiRequest<UserAdModeResponse>(
    `/api/admin/users/${encodeURIComponent(userKey)}/ad-mode`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ adModeEnabled }),
    },
  );
}

export type DeleteWrongSubmissionsResponse = {
  ok: boolean;
  deletedCount?: number;
  questionIds?: string[];
  error?: string;
  message?: string;
};

export function deleteWrongSubmission(options: {
  questionId: string;
  accessToken?: string;
  userKey?: string;
}): Promise<DeleteWrongSubmissionsResponse> {
  const { questionId, accessToken, userKey } = options;
  if (!accessToken) {
    return deleteWrongSubmissions({ questionIds: [questionId], userKey });
  }
  return apiRequest<DeleteWrongSubmissionsResponse>(
    `/api/submissions/${encodeURIComponent(questionId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
}

export function deleteWrongSubmissions(options: {
  questionIds: string[];
  accessToken?: string;
  userKey?: string;
}): Promise<DeleteWrongSubmissionsResponse> {
  const { questionIds, accessToken, userKey } = options;
  const headers: HeadersInit = { "Content-Type": "application/json" };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return apiRequest<DeleteWrongSubmissionsResponse>("/api/submissions", {
    method: "DELETE",
    headers,
    body: JSON.stringify({
      questionIds,
      ...(!accessToken && userKey ? { userKey } : {}),
    }),
  });
}

export type ResetSubmissionsPayload = {
  day?: number;
  category?: "essential" | "practice" | "anyone" | "all";
  questionIds?: string[];
  userKey?: string;
};

export type ResetSubmissionsResponse = {
  ok: boolean;
  reset?: boolean;
  userKey?: string;
  day?: number;
  deletedCount?: number;
  questionIds?: string[];
  message?: string;
  error?: string;
};

export function resetOwnSubmissions(options: {
  accessToken?: string;
  payload: ResetSubmissionsPayload;
}): Promise<ResetSubmissionsResponse> {
  const headers: HeadersInit = { "Content-Type": "application/json" };
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  return apiRequest<ResetSubmissionsResponse>("/api/submissions/reset", {
    method: "POST",
    headers,
    body: JSON.stringify(options.payload),
  });
}

export type UserSubmissionItem = {
  questionId: string;
  day: number;
  category?: string;
  selectedOptionIndex?: number;
  isCorrect?: boolean;
  submittedAt?: string;
};

export type GetUserSubmissionsResponse = {
  ok: boolean;
  submissions?: UserSubmissionItem[];
  error?: string;
  message?: string;
};

export function getUserSubmissions(options: {
  accessToken: string;
  day?: number;
  category?: "essential" | "practice" | "anyone" | "all";
  onlyWrong?: boolean;
}): Promise<GetUserSubmissionsResponse> {
  const params = new URLSearchParams();
  if (typeof options.day === "number") params.set("day", String(options.day));
  if (options.category) params.set("category", options.category);
  if (typeof options.onlyWrong === "boolean") params.set("onlyWrong", String(options.onlyWrong));
  const query = params.toString();
  const path = query ? `/api/submissions?${query}` : "/api/submissions";
  return apiRequest<GetUserSubmissionsResponse>(path, {
    headers: { Authorization: `Bearer ${options.accessToken}` },
  });
}

export type HitMissStatsResponse = HitMissStats & {
  ok: boolean;
  error?: string;
};

export function getHitMissStats(options: {
  accessToken?: string;
  userKey?: string;
}): Promise<HitMissStatsResponse> {
  const params = new URLSearchParams();
  const headers: HeadersInit = {};
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  } else if (options.userKey) {
    params.set("userKey", options.userKey);
  }
  const query = params.toString();
  const path = query ? `/api/stats/hit-miss?${query}` : "/api/stats/hit-miss";
  return apiRequest<HitMissStatsResponse>(path, { headers });
}

export function getDiagnosisStats(options: {
  accessToken?: string;
  userKey?: string;
}): Promise<DiagnosisApiResponse> {
  const params = new URLSearchParams();
  const headers: HeadersInit = {};
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  } else if (options.userKey) {
    params.set("userKey", options.userKey);
  }
  const query = params.toString();
  const path = query ? `/api/stats/diagnosis?${query}` : "/api/stats/diagnosis";
  return apiRequest<DiagnosisApiResponse>(path, { headers });
}

