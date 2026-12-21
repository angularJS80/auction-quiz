import { useState } from "react";
import { apiRequest } from "../api";
import type { LeaderboardUser } from "../types";

type UseResetUserActivityOptions = {
  adminToken?: string;
  setLeaderboard: (updater: (users: LeaderboardUser[]) => LeaderboardUser[]) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
};

export function useResetUserActivity({
  adminToken,
  setLeaderboard,
  onError,
  onNotice,
}: UseResetUserActivityOptions) {
  const [resettingUserKey, setResettingUserKey] = useState("");

  async function resetUserActivity(targetUserKey: string) {
    if (!adminToken) {
      onError("관리자 인증 토큰을 입력해 주세요.");
      return;
    }
    if (!window.confirm("이 사용자의 모든 활동을 회원가입 직후 상태로 초기화할까요?")) return;

    setResettingUserKey(targetUserKey);
    onError("");
    onNotice("");

    try {
      const data = await apiRequest<{ ok?: boolean; error?: string; message?: string }>("/api/admin/users/reset-activity", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ userKey: targetUserKey }),
      });
      if (!data.ok) {
        throw new Error(data.error || data.message || "사용자 활동 초기화에 실패했습니다.");
      }

      onNotice(data.message || "사용자 활동이 초기화되었습니다.");
      setLeaderboard((users) => users.map((user) => (
        user.userKey === targetUserKey
          ? { ...user, totalPoints: 0, currentStreak: 0, longestStreak: 0, totalAnswered: 0, totalCorrect: 0, accuracyRate: 0 }
          : user
      )));
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "사용자 활동 초기화에 실패했습니다.");
    } finally {
      setResettingUserKey("");
    }
  }

  return { resettingUserKey, resetUserActivity };
}
