import { useState } from "react";
import { ChevronDown, LoaderCircle, RotateCcw, Shield, Trophy } from "lucide-react";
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
      <div className="page-head-card rank-heading">
        <p className="rank-eyebrow">
          <Trophy size={15} aria-hidden="true" />
          <span>전체 랭킹</span>
        </p>
        <h2>{isAdmin ? "사용자 활동 관리" : "랭크 · 활동 현황"}</h2>
      </div>

      {rules && (() => {
        const tierList = Array.isArray((rules as { tiers?: unknown[] }).tiers)
          ? ((rules as { tiers: Array<{ key?: string; label?: string; minPoints?: number; maxPoints?: number | null }> }).tiers)
          : [];
        const pointRules = ((rules as { rules?: Record<string, number> }).rules) || {};
        const currentTierKey = String(myRank?.tier?.key || "").toLowerCase();
        return (
          <details className="rank-rules">
            <summary className="rank-rules-summary">
              <span>랭크 티어 · 점수 규칙</span>
              <ChevronDown size={16} className="rank-rules-chevron" aria-hidden="true" />
            </summary>
            <div className="rank-rules-content">
              {tierList.length > 0 && (
                <div className="rank-tier-ladder">
                  {tierList.map((tier, index) => {
                    const key = String(tier.key || "").toLowerCase();
                    const lvMatch = key.match(/\d+/);
                    const lvNum = lvMatch ? Number(lvMatch[0]) : index + 1;
                    const isCurrent = Boolean(currentTierKey && key === currentTierKey);
                    const min = Number(tier.minPoints ?? 0).toLocaleString("ko-KR");
                    const range = tier.maxPoints !== null && tier.maxPoints !== undefined
                      ? `${min} ~ ${Number(tier.maxPoints).toLocaleString("ko-KR")}P`
                      : `${min}+ P`;
                    return (
                      <div className={`rank-tier-row${isCurrent ? " is-current" : ""}`} key={tier.key || tier.label}>
                        <span className={`rank-tier-emblem is-lv-${Math.min(Math.max(lvNum, 1), 6)}`} aria-hidden="true">
                          <Shield size={14} strokeWidth={2.2} />
                        </span>
                        <span className="rank-level-tag">Lv.{lvNum}</span>
                        <span className="rank-tier-name">
                          {String(tier.label || tier.key || "티어").replace(/^Lv\.?\s*\d+\s*/i, "")}
                          {isCurrent && <span className="rank-tier-current"> (현재)</span>}
                        </span>
                        <span className="rank-tier-range">{range}</span>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="rank-rules-box">
                <div className="rank-rules-box-title">점수 적립 규칙</div>
                <div className="rank-rule-item"><span>문제 정답</span><span className="rank-rule-pts">+{Number(pointRules.correctPoints ?? 20)}P</span></div>
                <div className="rank-rule-item"><span>문제 오답 (참여)</span><span className="rank-rule-pts">+{Number(pointRules.wrongPoints ?? 5)}P</span></div>
                <div className="rank-rule-item"><span>일일 {Number(pointRules.dailyGoalCount ?? 5)}문제 완료 보너스</span><span className="rank-rule-pts">+{Number(pointRules.dailyGoalBonus ?? 30)}P</span></div>
                <div className="rank-rule-item"><span>연속 학습 보너스 (하루당)</span><span className="rank-rule-pts">+{Number(pointRules.streakBonusPerDay ?? 10)}P (최대 +{Number(pointRules.maxStreakBonus ?? 100)}P)</span></div>
                <div className="rank-rule-item"><span>의견·답글 작성 (일 {Number(pointRules.maxDailyCommentRewardCount ?? 5)}회)</span><span className="rank-rule-pts">+{Number(pointRules.commentPoints ?? 10)}P</span></div>
              </div>
            </div>
          </details>
        );
      })()}

      {myRank && (
        <section className="rank-my-summary" aria-label="내 순위 요약">
          <div className="rank-my-left">
            <span className="rank-my-emblem" aria-hidden="true">
              <Shield size={18} strokeWidth={2.2} />
            </span>
            <div className="rank-my-info">
              <strong>내 순위 {myRank.position ? `${myRank.position}위` : "-"}</strong>
              <span>{myRank.displayName || "나"} · {myRank.tier?.label || myRank.tier?.key || "Lv1"}</span>
            </div>
          </div>
          <div className="rank-my-pts">
            <strong>{(myRank.totalPoints ?? 0).toLocaleString("ko-KR")}P</strong>
            <span>정답률 {myRank.accuracyRate ?? 0}%</span>
          </div>
        </section>
      )}

      {loading ? (
        <section className="q-card loading-card">
          <LoaderCircle className="spin" size={26} />
          <p>랭킹을 불러오는 중...</p>
        </section>
      ) : (
        <div className="rank-list">
          {users.map((user) => {
            const pos = user.position ?? 0;
            const posClass = pos === 1 ? " is-gold" : pos === 2 ? " is-silver" : pos === 3 ? " is-bronze" : "";
            const isSelf = user.userKey === currentUserId;
            return (
              <article className={`rank-row${isSelf ? " is-self" : ""}`} key={user.userKey}>
                <div className="rank-row-top">
                  <strong className={`rank-position${posClass}`}>{user.position ?? "-"}</strong>
                  <div className="rank-user">
                    <strong>
                      {user.displayName || user.userKey}
                      {isSelf && <span className="rank-self-badge">나</span>}
                    </strong>
                    <span>{user.tier?.label || user.tier?.key || "티어 없음"}</span>
                  </div>
                  {isAdmin && !isSelf && (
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
                        title="이 사용자의 활동 초기화"
                      >
                        {resettingUserKey === user.userKey ? (
                          <LoaderCircle className="spin" size={13} aria-hidden="true" />
                        ) : (
                          <RotateCcw size={13} aria-hidden="true" />
                        )}
                        <span>초기화</span>
                      </button>
                    )
                  )}
                </div>

                <div className="rank-stats-grid">
                  <div className="rank-stat">
                    <strong className="is-accent">{(user.totalPoints ?? 0).toLocaleString("ko-KR")}P</strong>
                    <span>누적 점수</span>
                  </div>
                  <div className="rank-stat">
                    <strong>{(user.totalAnswered ?? 0).toLocaleString("ko-KR")}</strong>
                    <span>답변 수</span>
                  </div>
                  <div className="rank-stat">
                    <strong>{user.accuracyRate ?? 0}%</strong>
                    <span>정답률</span>
                  </div>
                </div>
              </article>
            );
          })}
          {!users.length && (
            <section className="q-card empty-card">
              <p className="empty-card-msg">표시할 랭킹 사용자가 없습니다.</p>
            </section>
          )}
        </div>
      )}
    </section>
  );
}
