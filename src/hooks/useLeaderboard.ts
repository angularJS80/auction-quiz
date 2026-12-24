import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "../api";
import type { LeaderboardUser } from "../types";

type LeaderboardResponse = {
  ok: boolean;
  leaderboard?: LeaderboardUser[];
  myRank?: LeaderboardUser | null;
  error?: string;
};

type UseLeaderboardOptions = {
  enabled: boolean;
  session: Session | null;
  userKey: string;
  includeInactive?: boolean;
  onError: (message: string) => void;
};

export function useLeaderboard({ enabled, session, userKey, includeInactive = false, onError }: UseLeaderboardOptions) {
  const [leaderboard, setLeaderboard] = useState<LeaderboardUser[]>([]);
  const [myRank, setMyRank] = useState<LeaderboardUser | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();

    async function loadLeaderboard() {
      setLoading(true);
      onError("");

      try {
        const params = new URLSearchParams({ limit: "100" });
        if (!session?.access_token && userKey) params.set("userKey", userKey);
        if (includeInactive) params.set("includeInactive", "true");
        const path = `/api/rank/leaderboard?${params.toString()}`;
        const data = await apiRequest<LeaderboardResponse>(
          path,
          {
            signal: controller.signal,
            headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : undefined,
          },
        );
        if (!data.ok) {
          throw new Error(data.error || "랭킹을 불러오지 못했습니다.");
        }
        setLeaderboard(data.leaderboard ?? []);
        setMyRank(data.myRank ?? null);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        const message = caught instanceof Error ? caught.message : "랭킹을 불러오지 못했습니다.";
        onError(message);
        setLeaderboard([]);
        setMyRank(null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadLeaderboard();
    return () => controller.abort();
  }, [enabled, includeInactive, onError, session?.access_token, userKey]);

  return { leaderboard, setLeaderboard, myRank, setMyRank, loading };
}
