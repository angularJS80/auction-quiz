import { useEffect, useState } from "react";
import { ChevronDown, LoaderCircle, Megaphone, RotateCcw, Shield, Trash2, Trophy } from "lucide-react";
import {
  getAdminUserAdMode,
  getHitMissStats,
  updateAdminUserAdMode,
  type UserAdModeResponse,
} from "../api";
import type { HitMissStats, LeaderboardUser, RankTodaySummary } from "../types";
import { getTierToneIndex } from "../utils/rankTier";

type RankViewProps = {
  loading: boolean;
  users: LeaderboardUser[];
  isAdmin: boolean;
  adminToken?: string;
  currentUserId?: string;
  resettingUserKey: string;
  deletingUserKey: string;
  includeInactive?: boolean;
  onToggleIncludeInactive?: (next: boolean) => void;
  onResetUser: (userKey: string) => void;
  onDeleteUser: (userKey: string, deleteAuthUser?: boolean) => void;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
  onAdModeChanged?: (userKey: string) => void;
  rules?: Record<string, unknown> | null;
  myRank?: LeaderboardUser | null;
  todaySummary?: RankTodaySummary | null;
  hitMiss?: HitMissStats | null;
  accessToken?: string;
  userKey?: string;
};

const PROVIDER_LABELS: Record<string, string> = {
  anonymous: "익명",
  guest: "게스트",
  google: "Google",
  kakao: "카카오",
  github: "GitHub",
  email: "이메일",
};

export function RankView({
  loading,
  users,
  isAdmin,
  adminToken,
  currentUserId,
  resettingUserKey,
  deletingUserKey,
  includeInactive = false,
  onToggleIncludeInactive,
  onResetUser,
  onDeleteUser,
  onNotice,
  onError,
  onAdModeChanged,
  rules,
  myRank,
  todaySummary,
  hitMiss,
  accessToken,
  userKey,
}: RankViewProps) {
  const [confirmAction, setConfirmAction] = useState<{ userKey: string; kind: "reset" | "delete"; deleteAuthUser?: boolean } | null>(null);
  const [userAdModes, setUserAdModes] = useState<Record<string, UserAdModeResponse>>({});
  const [adPanelUserKey, setAdPanelUserKey] = useState<string | null>(null);
  const [adBusyUserKey, setAdBusyUserKey] = useState<string | null>(null);
  const [fetchedHitMiss, setFetchedHitMiss] = useState<HitMissStats | null>(null);

  useEffect(() => {
    if (hitMiss) {
      setFetchedHitMiss(hitMiss);
      return;
    }
    if (!accessToken && !userKey) return;
    let active = true;
    getHitMissStats({ accessToken, userKey })
      .then((data) => {
        if (!active || !data.ok) return;
        setFetchedHitMiss(data);
      })
      .catch(() => {
        // Non-fatal: rank summary remains usable without hit/miss breakdown.
      });
    return () => {
      active = false;
    };
  }, [hitMiss, accessToken, userKey]);

  async function handleOpenUserAdMode(user: LeaderboardUser) {
    if (!adminToken) return;
    if (adPanelUserKey === user.userKey) {
      setAdPanelUserKey(null);
      return;
    }
    setAdPanelUserKey(user.userKey);
    if (userAdModes[user.userKey]) return;
    setAdBusyUserKey(user.userKey);
    onError?.("");
    try {
      const data = await getAdminUserAdMode(adminToken, user.userKey);
      setUserAdModes((current) => ({ ...current, [user.userKey]: data }));
    } catch (caught) {
      onError?.(caught instanceof Error ? caught.message : "사용자 광고 상태를 불러오지 못했습니다.");
      setAdPanelUserKey(null);
    } finally {
      setAdBusyUserKey(null);
    }
  }

  async function handleToggleUserAdMode(user: LeaderboardUser, nextEnabled: boolean) {
    if (!adminToken) return;
    setAdBusyUserKey(user.userKey);
    onError?.("");
    try {
      const updated = await updateAdminUserAdMode(adminToken, user.userKey, nextEnabled);
      setUserAdModes((current) => ({
        ...current,
        [user.userKey]: {
          ...current[user.userKey],
          ...updated,
          adModeEnabled: typeof updated.adModeEnabled === "boolean" ? updated.adModeEnabled : nextEnabled,
        },
      }));
      const targetName = user.displayName || user.userKey;
      onNotice?.(
        `${targetName}님의 개인 광고를 ${nextEnabled ? "ON" : "OFF"}으로 변경했습니다.${
          updated.globalAdModeEnabled === false ? " (현재 전체 광고 OFF 상태)" : ""
        }`,
      );
      onAdModeChanged?.(user.userKey);
    } catch (caught) {
      onError?.(caught instanceof Error ? caught.message : "사용자 광고 설정 변경에 실패했습니다.");
    } finally {
      setAdBusyUserKey(null);
    }
  }

  return (
    <section className="rank-page">
      <div className="page-head-card rank-heading">
        <div className="rank-heading-row">
          <div>
            <p className="rank-eyebrow">
              <Trophy size={15} aria-hidden="true" />
              <span>전체 랭킹</span>
            </p>
            <h2>{isAdmin ? "사용자 활동 관리" : "랭크 · 활동 현황"}</h2>
          </div>
          {isAdmin && onToggleIncludeInactive && (
            <label className="rank-inactive-toggle">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(event) => onToggleIncludeInactive(event.target.checked)}
              />
              <span>미활동 포함</span>
            </label>
          )}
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
                        <span className={`rank-tier-emblem is-lv-${getTierToneIndex(lvNum)}`} aria-hidden="true">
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
                <div className="rank-rule-item"><span>문제 정답 (첫 풀이)</span><span className="rank-rule-pts">+{Number(pointRules.correctPoints ?? 20)}P</span></div>
                <div className="rank-rule-item"><span>문제 오답 (첫 풀이 참여)</span><span className="rank-rule-pts">+{Number(pointRules.wrongPoints ?? 5)}P</span></div>
                <div className="rank-rule-item">
                  <span>복습 정답 (문항당 일 1회 · 일 최대 {Number(pointRules.maxDailyReviewRewardCount ?? 20)}회)</span>
                  <span className="rank-rule-pts">+{Number(pointRules.reviewCorrectPoints ?? 2)}P</span>
                </div>
                <div className="rank-rule-item">
                  <span>다시풀기 · 중복 제출 (점수 중복 제한)</span>
                  <span className="rank-rule-pts">+{Number(pointRules.retryPoints ?? 0)}P</span>
                </div>
                <div className="rank-rule-item"><span>일일 {Number(pointRules.dailyGoalCount ?? 5)}문제 완료 보너스</span><span className="rank-rule-pts">+{Number(pointRules.dailyGoalBonus ?? 30)}P</span></div>
                <div className="rank-rule-item"><span>연속 학습 보너스 (하루당)</span><span className="rank-rule-pts">+{Number(pointRules.streakBonusPerDay ?? 10)}P (최대 +{Number(pointRules.maxStreakBonus ?? 100)}P)</span></div>
                <div className="rank-rule-item"><span>의견·답글 작성 (일 {Number(pointRules.maxDailyCommentRewardCount ?? 5)}회)</span><span className="rank-rule-pts">+{Number(pointRules.commentPoints ?? 10)}P</span></div>
              </div>
            </div>
          </details>
        );
      })()}

      {myRank && (() => {
        const effectiveToday = todaySummary ?? myRank.today;
        const maxReview = Number(effectiveToday?.maxDailyReviewRewardCount ?? 20);
        const reviewCount = Number(effectiveToday?.reviewCount ?? 0);
        const reviewPoints = Number(effectiveToday?.reviewPoints ?? 0);
        const effectiveHitMiss = hitMiss ?? myRank.hitMiss ?? fetchedHitMiss;
        const essentialHitMiss = effectiveHitMiss?.byCategory?.essential;
        const hitCount = Number(essentialHitMiss?.hitCount ?? effectiveHitMiss?.totalHit ?? 0);
        const missCount = Number(essentialHitMiss?.missCount ?? effectiveHitMiss?.totalMiss ?? 0);
        const attemptCount = Number(essentialHitMiss?.totalCount ?? effectiveHitMiss?.totalAttempts ?? (hitCount + missCount));
        const hitRate = Number(essentialHitMiss?.hitRate ?? effectiveHitMiss?.hitRate ?? 0);
        return (
          <section className="rank-my-summary" aria-label="내 순위 요약">
            <div className="rank-my-top-row">
              <div className="rank-my-left">
                <span className="rank-my-emblem" aria-hidden="true">
                  <Shield size={18} strokeWidth={2.2} />
                </span>
                <div className="rank-my-info">
                  <strong>내 순위 {myRank.position ? `${myRank.position}위` : "-"}</strong>
                  <span>{myRank.displayName || "나"} · {myRank.tier?.label || myRank.tier?.key || "Lv1"}</span>
                  {effectiveToday && (
                    <span className="rank-my-today">
                      오늘 {effectiveToday.answeredCount ?? 0}/{effectiveToday.goalCount ?? 5}문제
                      {effectiveToday.goalCompleted ? " (목표 달성)" : ""}
                      {` · 복습 ${reviewCount}/${maxReview}회`}
                      {reviewPoints > 0 ? ` (+${reviewPoints}P)` : ""}
                    </span>
                  )}
                </div>
              </div>
              <div className="rank-my-pts">
                <strong>{(myRank.totalPoints ?? 0).toLocaleString("ko-KR")}P</strong>
                <span>정답률 {myRank.accuracyRate ?? 0}%</span>
              </div>
            </div>
            {effectiveHitMiss && (
              <div className="rank-hit-miss-bar" aria-label="일일 문제 최초 제출 정오답 통계">
                <div className="rank-hit-miss-label">
                  <strong>일일 문제 첫 풀이</strong>
                  <span>연습 · 누구나 · 복습 · 다시풀기 제외</span>
                </div>
                <div className="rank-hit-miss-values">
                  <span className="is-hit">HIT {hitCount.toLocaleString("ko-KR")}</span>
                  <span className="is-miss">MISS {missCount.toLocaleString("ko-KR")}</span>
                  <span className="is-rate">
                    {attemptCount > 0 ? `${hitRate}%` : "-"}
                  </span>
                </div>
              </div>
            )}
          </section>
        );
      })()}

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
            const isAnon = user.isAnonymous === true || user.provider === "anonymous" || user.provider === "guest";
            const anonBadgeLabel = user.provider === "guest" ? "게스트" : "익명";
            const providerText = user.provider ? (PROVIDER_LABELS[user.provider] || user.provider) : "";
            const isResetting = resettingUserKey === user.userKey;
            const isDeleting = deletingUserKey === user.userKey;
            const isAdBusy = adBusyUserKey === user.userKey;
            const isBusy = isResetting || isDeleting || isAdBusy;
            const adState = userAdModes[user.userKey];
            const knownAdEnabled = adState
              ? adState.adModeEnabled
              : typeof user.adModeEnabled === "boolean"
                ? user.adModeEnabled
                : null;
            const isAdPanelOpen = adPanelUserKey === user.userKey;
            const activeConfirm = confirmAction?.userKey === user.userKey ? confirmAction.kind : null;
            return (
              <article className={`rank-row${isSelf ? " is-self" : ""}`} key={user.userKey}>
                <div className="rank-row-top">
                  <strong className={`rank-position${posClass}`}>{user.position ?? "-"}</strong>
                  <div className="rank-user">
                    <strong>
                      <span className="rank-user-name">{user.displayName || user.userKey}</span>
                      {isAnon && <span className="rank-anon-badge">{anonBadgeLabel}</span>}
                      {isSelf && <span className="rank-self-badge">나</span>}
                    </strong>
                    <span>
                      {user.tier?.label || user.tier?.key || "티어 없음"}
                      {isAdmin && providerText && !isAnon ? ` · ${providerText}` : ""}
                    </span>
                  </div>
                  {isAdmin && (
                    activeConfirm ? (
                      <span className="inline-confirm flex flex-col gap-1 items-start">
                        {activeConfirm === "delete" && (
                          <label className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={confirmAction?.deleteAuthUser ?? false}
                              onChange={(e) => setConfirmAction((cur) => cur ? { ...cur, deleteAuthUser: e.target.checked } : null)}
                            />
                            <span>Supabase Auth 계정 함께 삭제</span>
                          </label>
                        )}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className="danger-btn"
                            onClick={() => {
                              const kind = activeConfirm;
                              const delAuth = confirmAction?.deleteAuthUser;
                              setConfirmAction(null);
                              if (kind === "delete") onDeleteUser(user.userKey, delAuth);
                              else onResetUser(user.userKey);
                            }}
                            disabled={isBusy}
                          >
                            {activeConfirm === "delete" ? "삭제 확인" : "초기화 확인"}
                          </button>
                          <button
                            type="button"
                            className="auth-button"
                            onClick={() => setConfirmAction(null)}
                          >
                            취소
                          </button>
                        </div>
                      </span>
                    ) : (
                      <div className="rank-row-actions">
                        {adminToken && (
                          <button
                            type="button"
                            className={`rank-ad-btn${knownAdEnabled === true ? " is-on" : ""}${isAdPanelOpen ? " is-open" : ""}`}
                            onClick={() => void handleOpenUserAdMode(user)}
                            disabled={isBusy}
                            title="개인 광고 ON/OFF 설정"
                          >
                            {isAdBusy ? (
                              <LoaderCircle className="spin" size={13} aria-hidden="true" />
                            ) : (
                              <Megaphone size={13} aria-hidden="true" />
                            )}
                            <span>
                              {knownAdEnabled === null
                                ? "광고"
                                : knownAdEnabled
                                  ? "광고 ON"
                                  : "광고 OFF"}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="reset-user"
                          onClick={() => setConfirmAction({ userKey: user.userKey, kind: "reset" })}
                          disabled={isBusy}
                          title="활동만 초기화 (닉네임·알림 유지)"
                        >
                          {isResetting ? (
                            <LoaderCircle className="spin" size={13} aria-hidden="true" />
                          ) : (
                            <RotateCcw size={13} aria-hidden="true" />
                          )}
                          <span>초기화</span>
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            className="delete-user"
                            onClick={() => setConfirmAction({ userKey: user.userKey, kind: "delete" })}
                            disabled={isBusy}
                            title="프로필·닉네임·활동·알림 전체 제거"
                          >
                            {isDeleting ? (
                              <LoaderCircle className="spin" size={13} aria-hidden="true" />
                            ) : (
                              <Trash2 size={13} aria-hidden="true" />
                            )}
                            <span>제거</span>
                          </button>
                        )}
                      </div>
                    )
                  )}
                </div>

                {isAdmin && isAdPanelOpen && (
                  <div className="rank-ad-panel" role="group" aria-label="개인 광고 설정">
                    {isAdBusy && !adState ? (
                      <span className="rank-ad-panel-info">광고 상태 조회 중...</span>
                    ) : (
                      <>
                        <div className="rank-ad-panel-info">
                          <span>개인: <strong>{knownAdEnabled ? "ON" : "OFF"}</strong></span>
                          {typeof adState?.globalAdModeEnabled === "boolean" && (
                            <span>전체: <strong>{adState.globalAdModeEnabled ? "ON" : "OFF"}</strong></span>
                          )}
                          {typeof adState?.effectiveAdModeEnabled === "boolean" && (
                            <span>실제: <strong>{adState.effectiveAdModeEnabled ? "ON" : "OFF"}</strong></span>
                          )}
                        </div>
                        <div className="rank-ad-panel-actions">
                          <button
                            type="button"
                            className={knownAdEnabled ? "reset-user" : "rank-ad-btn is-on"}
                            disabled={isAdBusy}
                            onClick={() => void handleToggleUserAdMode(user, !knownAdEnabled)}
                          >
                            {isAdBusy ? "저장 중..." : knownAdEnabled ? "광고 끄기" : "광고 켜기"}
                          </button>
                          <button
                            type="button"
                            className="auth-button"
                            disabled={isAdBusy}
                            onClick={() => setAdPanelUserKey(null)}
                          >
                            닫기
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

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
