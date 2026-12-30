import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  consumeIapQuota,
  getIapQuota,
  grantIapQuota,
  type IapQuotaGrantRequest,
  type IapQuotaGrantResponse,
} from "../api";

export type ParsedIapQuota = {
  quotaKey: string;
  remaining: number | null;
  unlimited: boolean;
  unlimitedUntil: string | null;
};

export type ConsumeQuotaResult =
  | { ok: true; unlimited: boolean; remaining: number | null }
  | { ok: false; insufficient: boolean; error: string };

export const DEFAULT_QUOTA_KEY = "default";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseQuotaSnapshot(raw: unknown, fallbackKey = DEFAULT_QUOTA_KEY): ParsedIapQuota {
  const root = asRecord(raw);
  const nested = asRecord(root?.quota) ?? asRecord(root?.data);
  const sources = [root, nested].filter((s): s is Record<string, unknown> => s !== null);

  let remaining: number | null = null;
  for (const src of sources) {
    for (const key of ["remaining", "balance", "remainingCount", "remaining_count", "count", "credits"]) {
      const value = src[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        remaining = Math.max(0, Math.floor(value));
        break;
      }
    }
    if (remaining !== null) break;
  }

  let unlimitedUntil: string | null = null;
  for (const src of sources) {
    for (const key of ["unlimitedUntil", "unlimited_until", "expiresAt", "expires_at"]) {
      const value = src[key];
      if (typeof value === "string" && value.trim()) {
        unlimitedUntil = value.trim();
        break;
      }
    }
    if (unlimitedUntil !== null) break;
  }

  let unlimited = false;
  for (const src of sources) {
    const u = src.unlimited ?? src.isUnlimited ?? src.is_unlimited;
    if (typeof u === "boolean") {
      unlimited = u;
      break;
    }
  }
  if (!unlimited && unlimitedUntil) {
    const exp = new Date(unlimitedUntil).getTime();
    if (!Number.isNaN(exp) && exp > Date.now()) {
      unlimited = true;
    }
  }

  const quotaKey =
    typeof root?.quotaKey === "string" && root.quotaKey.trim()
      ? root.quotaKey.trim()
      : typeof nested?.quotaKey === "string" && nested.quotaKey.trim()
        ? nested.quotaKey.trim()
        : fallbackKey;

  return { quotaKey, remaining, unlimited, unlimitedUntil };
}

function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}:${rand}`;
}

export function useIapQuota(accessToken?: string, quotaKey = DEFAULT_QUOTA_KEY) {
  const [quota, setQuota] = useState<ParsedIapQuota | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async (): Promise<ParsedIapQuota | null> => {
    if (!accessToken) {
      setQuota(null);
      setError("");
      return null;
    }
    setLoading(true);
    setError("");
    try {
      const res = await getIapQuota(accessToken, { quotaKey });
      const parsed = parseQuotaSnapshot(res, quotaKey);
      setQuota(parsed);
      return parsed;
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "잔여 돋보기 횟수를 조회하지 못했습니다.";
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  }, [accessToken, quotaKey]);

  useEffect(() => {
    if (!accessToken) {
      setQuota(null);
      setError("");
      return;
    }
    void refresh();
  }, [accessToken, refresh]);

  const consume = useCallback(
    async (options?: {
      amount?: number;
      reason?: string;
      meta?: Record<string, unknown>;
      idempotencyKey?: string;
    }): Promise<ConsumeQuotaResult> => {
      if (!accessToken) {
        return { ok: true, unlimited: false, remaining: null };
      }
      const amount = options?.amount ?? 1;
      try {
        const res = await consumeIapQuota(accessToken, {
          quotaKey,
          amount,
          reason: options?.reason ?? "glossary_lookup",
          meta: options?.meta,
          idempotencyKey: options?.idempotencyKey ?? makeIdempotencyKey("glossary"),
        });
        const parsed = parseQuotaSnapshot(res, quotaKey);
        setQuota((prev) => ({
          quotaKey: parsed.quotaKey || prev?.quotaKey || quotaKey,
          unlimited: parsed.unlimited || Boolean(res.unlimited),
          unlimitedUntil: parsed.unlimitedUntil ?? prev?.unlimitedUntil ?? null,
          remaining:
            parsed.remaining !== null
              ? parsed.remaining
              : res.unlimited
                ? (prev?.remaining ?? null)
                : prev?.remaining !== null && prev?.remaining !== undefined
                  ? Math.max(0, prev.remaining - amount)
                  : null,
        }));
        return {
          ok: true,
          unlimited: Boolean(res.unlimited) || parsed.unlimited,
          remaining: parsed.remaining,
        };
      } catch (caught) {
        const isInsufficient =
          caught instanceof ApiError &&
          (caught.status === 409 ||
            caught.code === "INSUFFICIENT_QUOTA" ||
            caught.message.includes("INSUFFICIENT_QUOTA") ||
            caught.message.includes("부족"));
        if (isInsufficient) {
          setQuota((prev) => ({
            quotaKey: prev?.quotaKey ?? quotaKey,
            unlimited: false,
            unlimitedUntil: null,
            remaining: 0,
          }));
        }
        return {
          ok: false,
          insufficient: isInsufficient,
          error:
            caught instanceof Error
              ? caught.message
              : "돋보기 횟수 차감에 실패했습니다.",
        };
      }
    },
    [accessToken, quotaKey],
  );

  const grant = useCallback(
    async (payload: IapQuotaGrantRequest): Promise<IapQuotaGrantResponse> => {
      if (!accessToken) {
        throw new Error("로그인이 필요합니다.");
      }
      const res = await grantIapQuota(accessToken, payload);
      const parsed = parseQuotaSnapshot(res, quotaKey);
      if (parsed.remaining !== null || parsed.unlimited) {
        setQuota(parsed);
      }
      void refresh();
      return res;
    },
    [accessToken, quotaKey, refresh],
  );

  return {
    quota,
    loading,
    error,
    refresh,
    consume,
    grant,
  };
}
