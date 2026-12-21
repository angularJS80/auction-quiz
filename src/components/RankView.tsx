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
  return (
    <section className="rank-page">
      <div className="rank-heading">
        <div>
          <p className="rank-eyebrow"><Trophy size={16} /> 전체 랭킹</p>
          <h2>사용자 활동 관리</h2>
        </div>
      </div>
      {rules && (
        <details className="rank-rules">
          <summary>랭크 규칙</summary>
          <pre>{JSON.stringify(rules, null, 2)}</pre>
        </details>
      )}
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
                <button
                  type="button"
                  className="reset-user"
                  onClick={() => onResetUser(user.userKey)}
                  disabled={resettingUserKey === user.userKey}
                >
                  {resettingUserKey === user.userKey ? <LoaderCircle className="spin" size={16} /> : <RotateCcw size={16} />}
                  활동 초기화
                </button>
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
