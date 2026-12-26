import { useState } from "react";
import { apiRequest, deleteUserByAdmin } from "../api";
import type { LeaderboardUser } from "../types";

type UseResetUserActivityOptions = {
  adminToken?: string;
  setLeaderboard: (updater: (users: LeaderboardUser[]) => LeaderboardUser[]) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  onResetSuccess?: (targetUserKey: string) => void;
};

export function useResetUserActivity({
  adminToken,
  setLeaderboard,
  onError,
  onNotice,
  onResetSuccess,
}: UseResetUserActivityOptions) {
  const [resettingUserKey, setResettingUserKey] = useState("");
  const [deletingUserKey, setDeletingUserKey] = useState("");

  async function resetUserActivity(targetUserKey: string) {
    if (!adminToken) {
      onError("관리자 인증 토큰을 입력해 주세요.");
      return;
    }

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
      onResetSuccess?.(targetUserKey);
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "사용자 활동 초기화에 실패했습니다.");
    } finally {
      setResettingUserKey("");
    }
  }

  async function deleteUser(targetUserKey: string, deleteAuthUser = false) {
    if (!adminToken) {
      onError("관리자 인증 토큰을 입력해 주세요.");
      return;
    }

    setDeletingUserKey(targetUserKey);
    onError("");
    onNotice("");

    try {
      const data = await deleteUserByAdmin(adminToken, targetUserKey, deleteAuthUser);
      const countText = typeof data.deletedCount === "number" ? ` (총 ${data.deletedCount}건 삭제)` : "";
      const authDelText = data.supabaseAccountDeleted ? " (Supabase Auth 계정 삭제됨)" : "";
      onNotice(
        data.message ||
          `사용자의 프로필·닉네임·랭킹·풀이 이력·알림 정보가 제거되었습니다.${countText}${authDelText}`,
      );
      setLeaderboard((users) => users.filter((user) => user.userKey !== targetUserKey));
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "사용자 제거에 실패했습니다.");
    } finally {
      setDeletingUserKey("");
    }
  }

  return { resettingUserKey, resetUserActivity, deletingUserKey, deleteUser };
}
