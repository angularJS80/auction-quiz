import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { getQuizDaysProgress, type DayProgressItem } from "../api";
import { getUserScopedStorageKey, QUIZ_STORAGE_KEYS } from "../auth";

export type DayProgressSummary = {
  days: Record<number, DayProgressItem>;
  solvedDayCount: number;
  completedDayCount: number;
  studyStartDate: string | null;
  todayDayNumber: number | null;
  loading: boolean;
};

function readLocalSolvedDays(userKey?: string): Record<number, DayProgressItem> {
  const result: Record<number, DayProgressItem> = {};
  const safeUser = (userKey || "").trim();
  if (!safeUser) return result;
  try {
    const raw = localStorage.getItem(getUserScopedStorageKey(QUIZ_STORAGE_KEYS.graded, safeUser));
    if (!raw) return result;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return result;

    const buckets = new Map<number, Set<string>>();
    for (const [key, value] of Object.entries(parsed)) {
      if (!value || key.startsWith("fav_")) continue;
      const match = /^(\d+)_(.+)$/.exec(key);
      if (!match) continue;
      const dayNumber = Number.parseInt(match[1], 10);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 365) continue;
      let set = buckets.get(dayNumber);
      if (!set) {
        set = new Set<string>();
        buckets.set(dayNumber, set);
      }
      set.add(match[2]);
    }

    for (const [dayNumber, questionSet] of buckets.entries()) {
      const answeredCount = questionSet.size;
      if (answeredCount <= 0) continue;
      result[dayNumber] = {
        answeredCount,
        correctCount: 0,
        totalCount: 5,
        completed: answeredCount >= 5,
      };
    }
  } catch {
    // Ignore malformed local storage records.
  }
  return result;
}

export function useDayProgress({
  session,
  userKey,
  category = "essential",
  enabled = true,
}: {
  session: Session | null;
  userKey: string;
  category?: "essential" | "practice" | "anyone" | "all";
  enabled?: boolean;
}): DayProgressSummary & { refreshProgress: () => void } {
  const useLocalFallback = category === "essential";
  const [serverDays, setServerDays] = useState<Record<number, DayProgressItem>>({});
  const [studyStartDate, setStudyStartDate] = useState<string | null>(null);
  const [todayDayNumber, setTodayDayNumber] = useState<number | null>(null);
  const [localDays, setLocalDays] = useState<Record<number, DayProgressItem>>(() =>
    useLocalFallback ? readLocalSolvedDays(userKey) : {},
  );
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const refreshProgress = useCallback(() => {
    setLocalDays(useLocalFallback ? readLocalSolvedDays(userKey) : {});
    setRefreshKey((current) => current + 1);
  }, [useLocalFallback, userKey]);

  useEffect(() => {
    if (!enabled) {
      setServerDays({});
      setStudyStartDate(null);
      setTodayDayNumber(null);
      setLocalDays({});
      setLoading(false);
      return;
    }
    let active = true;
    const hasAuth = Boolean(session?.access_token);
    const hasUserKey = Boolean(userKey && userKey.trim());
    setServerDays({});
    setLocalDays(useLocalFallback ? readLocalSolvedDays(userKey) : {});
    if (!hasAuth && !hasUserKey) {
      setServerDays({});
      setStudyStartDate(null);
      setTodayDayNumber(null);
      setLoading(false);
      return;
    }

    setLoading(true);

    getQuizDaysProgress({
      accessToken: session?.access_token,
      userKey: hasAuth ? undefined : userKey,
      category,
      limit: 5,
    })
      .then((data) => {
        if (!active || !data.ok) return;
        const next: Record<number, DayProgressItem> = {};
        if (data.days && typeof data.days === "object") {
          for (const [key, item] of Object.entries(data.days)) {
            const dayNumber = Number.parseInt(key, 10);
            if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 365 || !item) continue;
            next[dayNumber] = {
              answeredCount: Number(item.answeredCount) || 0,
              correctCount: Number(item.correctCount) || 0,
              totalCount: Number(item.totalCount) || 5,
              completed: Boolean(item.completed),
              scoreRate: typeof item.scoreRate === "number" ? item.scoreRate : undefined,
            };
          }
        }
        if (Array.isArray(data.solvedDays)) {
          for (const rawDay of data.solvedDays) {
            const dayNumber = Number(rawDay);
            if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 365) continue;
            if (!next[dayNumber]) {
              next[dayNumber] = {
                answeredCount: 1,
                correctCount: 0,
                totalCount: Number(data.totalQuestionsPerDay) || 5,
                completed: false,
              };
            }
          }
        }
        if (Array.isArray(data.completedDays)) {
          for (const rawDay of data.completedDays) {
            const dayNumber = Number(rawDay);
            if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 365) continue;
            next[dayNumber] = {
              ...(next[dayNumber] ?? {
                answeredCount: Number(data.totalQuestionsPerDay) || 5,
                correctCount: 0,
                totalCount: Number(data.totalQuestionsPerDay) || 5,
              }),
              completed: true,
            };
          }
        }
        setServerDays(next);
        const serverStart = data.studyStartDate || data.study_start_date;
        if (typeof serverStart === "string" && /^\d{4}-\d{2}-\d{2}$/.test(serverStart)) {
          setStudyStartDate(serverStart);
        }
        if (typeof data.todayDayNumber === "number" && Number.isFinite(data.todayDayNumber)) {
          setTodayDayNumber(data.todayDayNumber);
        }
      })
      .catch(() => {
        // Keep local progress and previous server snapshot if request fails.
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [enabled, session?.access_token, userKey, category, refreshKey]);

  const merged = useMemo(() => {
    const days: Record<number, DayProgressItem> = { ...localDays };
    for (const [rawKey, serverItem] of Object.entries(serverDays)) {
      const dayNumber = Number(rawKey);
      const localItem = days[dayNumber];
      if (!localItem) {
        days[dayNumber] = serverItem;
      } else {
        days[dayNumber] = {
          answeredCount: Math.max(serverItem.answeredCount, localItem.answeredCount),
          correctCount: serverItem.correctCount,
          totalCount: serverItem.totalCount || localItem.totalCount,
          completed: serverItem.completed || localItem.completed,
          scoreRate: serverItem.scoreRate,
        };
      }
    }
    let solvedDayCount = 0;
    let completedDayCount = 0;
    for (const item of Object.values(days)) {
      if (item.completed) {
        solvedDayCount += 1;
        completedDayCount += 1;
      } else if (item.answeredCount > 0) {
        solvedDayCount += 1;
      }
    }
    return { days, solvedDayCount, completedDayCount };
  }, [localDays, serverDays]);

  return {
    ...merged,
    studyStartDate,
    todayDayNumber,
    loading,
    refreshProgress,
  };
}
