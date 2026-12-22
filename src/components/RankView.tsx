import { useState } from "react";
import { LoaderCircle, RotateCcw, Trophy } from "lucide-react";
import type { LeaderboardUser } from "../types";

type RankViewProps = {
  loading: boolean;
  users: LeaderboardUser[];
  isAdmin: boolean;
  currentUserId?: string;
  resettingUserKey: string;
  onResetUser: (userKey: string) => void;
  rules?: Record<string, unknown> | null;
  myRank?: LeaderboardUser | null;
};

export function RankView({
  loading,
  users,
  isAdmin,
  currentUserId,
  resettingUserKey,
  onResetUser,
  rules,
  myRank,
}: RankViewProps) {
  const [confirmUserKey, setConfirmUserKey] = useState<string | null>(null);
  return (
    <section className="rank-page">
      <div className="rank-heading">
        <div>
          <p className="rank-eyebrow"><Trophy size={16} /> 전체 랭킹</p>
          <h2>사용자 활동 관리</h2>
        </div>
      </div>
      {rules && (() => {
        const tierList = Array.isArray((rules as { tiers?: unknown[] }).tiers)
          ? ((rules as { tiers: Array<{ key?: string; label?: string; minPoints?: number; maxPoints?: number | null }> }).tiers)
          : [];
        const pointRules = ((rules as { rules?: Record<string, number> }).rules) || {};
        const currentTierKey = String(myRank?.tier?.key || "").toLowerCase();
        return (
          <details className="rank-rules">
            <summary>랭크 티어 · 점수 규칙</summary>
            {tierList.length > 0 && (
              <div className="rank-tier-ladder">
                {tierList.map((tier) => {
                  const key = String(tier.key || "").toLowerCase();
                  const isCurrent = Boolean(currentTierKey && key === currentTierKey);
                  const min = Number(tier.minPoints ?? 0).toLocaleString("ko-KR");
                  const range = tier.maxPoints !== null && tier.maxPoints !== undefined
                    ? `${min} ~ ${Number(tier.maxPoints).toLocaleString("ko-KR")}P`
                    : `${min}+ P`;
                  return (
                    <div className={`rank-tier-row${isCurrent ? " is-current" : ""}`} key={tier.key || tier.label}>
                      <span className="rank-tier-name">
                        {tier.label || tier.key || "티어"}
                        {isCurrent && <span className="rank-tier-current"> (현재)</span>}
                      </span>
                      <span className="rank-tier-range">{range}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="rank-rules-box">
              <div className="rank-rule-item"><span>문제 정답</span><span className="rank-rule-pts">+{Number(pointRules.correctPoints ?? 20)}P</span></div>
              <div className="rank-rule-item"><span>문제 오답 (참여)</span><span className="rank-rule-pts">+{Number(pointRules.wrongPoints ?? 5)}P</span></div>
              <div className="rank-rule-item"><span>일일 {Number(pointRules.dailyGoalCount ?? 5)}문제 완료 보너스</span><span className="rank-rule-pts">+{Number(pointRules.dailyGoalBonus ?? 30)}P</span></div>
              <div className="rank-rule-item"><span>연속 학습 보너스 (하루당)</span><span className="rank-rule-pts">+{Number(pointRules.streakBonusPerDay ?? 10)}P (최대 +{Number(pointRules.maxStreakBonus ?? 100)}P)</span></div>
              <div className="rank-rule-item"><span>의견·답글 작성 (일 {Number(pointRules.maxDailyCommentRewardCount ?? 5)}회)</span><span className="rank-rule-pts">+{Number(pointRules.commentPoints ?? 10)}P</span></div>
            </div>
          </details>
        );
      })()}
      {myRank && (
        <section className="rank-my-summary">
          <strong>내 순위 {myRank.position ?? "-"}</strong>
          <span>{myRank.displayName || "나"} · {myRank.totalPoints ?? 0}P</span>
        </section>
      )}

      {loading ? (
        <section className="loading">
          <LoaderCircle className="spin" size={28} />
          <p>랭킹을 불러오는 중...</p>
        </section>
      ) : (
        <div className="rank-list">
          {users.map((user) => (
            <article className="rank-row" key={user.userKey}>
              <strong className="rank-position">{user.position}</strong>
              <div className="rank-user">
                <strong>{user.displayName || user.userKey}</strong>
                <span>{user.tier?.label || user.tier?.key || "티어 없음"}</span>
              </div>
              <div className="rank-stat"><strong>{user.totalPoints ?? 0}P</strong><span>누적 점수</span></div>
              <div className="rank-stat"><strong>{user.totalAnswered ?? 0}</strong><span>답변 수</span></div>
              <div className="rank-stat"><strong>{user.accuracyRate ?? 0}%</strong><span>정답률</span></div>
              {isAdmin && user.userKey !== currentUserId && (
                confirmUserKey === user.userKey ? (
                  <span className="inline-confirm">
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => {
                        setConfirmUserKey(null);
                        onResetUser(user.userKey);
                      }}
                      disabled={resettingUserKey === user.userKey}
                    >
                      초기화 확인
                    </button>
                    <button
                      type="button"
                      className="auth-button"
                      onClick={() => setConfirmUserKey(null)}
                    >
                      취소
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="reset-user"
                    onClick={() => setConfirmUserKey(user.userKey)}
                    disabled={resettingUserKey === user.userKey}
                  >
                    {resettingUserKey === user.userKey ? <LoaderCircle className="spin" size={16} /> : <RotateCcw size={16} />}
                    활동 초기화
                  </button>
                )
              )}
            </article>
          ))}
          {!users.length && (
            <section className="empty"><p>표시할 랭킹 사용자가 없습니다.</p></section>
          )}
        </div>
      )}
    </section>
  );
}
