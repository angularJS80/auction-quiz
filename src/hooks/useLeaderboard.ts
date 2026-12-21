import { useEffect, useState } from "react";
import { apiRequest } from "../api";
import type { LeaderboardUser } from "../types";

type LeaderboardResponse = {
  ok: boolean;
  leaderboard?: LeaderboardUser[];
  error?: string;
};

type UseLeaderboardOptions = {
  enabled: boolean;
  onError: (message: string) => void;
};

export function useLeaderboard({ enabled, onError }: UseLeaderboardOptions) {
  const [leaderboard, setLeaderboard] = useState<LeaderboardUser[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();

    async function loadLeaderboard() {
      setLoading(true);
      onError("");

      try {
        const data = await apiRequest<LeaderboardResponse>("/api/rank/leaderboard?limit=100", {
          signal: controller.signal,
        });
        if (!data.ok) {
          throw new Error(data.error || "랭킹을 불러오지 못했습니다.");
        }
        setLeaderboard(data.leaderboard ?? []);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        const message = caught instanceof Error ? caught.message : "랭킹을 불러오지 못했습니다.";
        onError(message);
        setLeaderboard([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadLeaderboard();
    return () => controller.abort();
  }, [enabled, onError]);

  return { leaderboard, setLeaderboard, loading };
}
