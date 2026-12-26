import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Check, LogOut, Plus, RotateCcw, Shield, Star } from "lucide-react";
import { AuthControls } from "./AuthControls";
import { MenuDrawer, type MenuFcmState, type MenuQuestionBankState } from "./MenuDrawer";

type AppView = "quiz" | "rank" | "admin" | "automation" | "version" | "create";
type QuizCategory = "essential" | "anyone" | "favorites";
type QuizDifficulty = "rank" | "all" | "하" | "중" | "상";

type AppHeaderProps = {
  view: AppView;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  favoriteCount: number;
  session: Session | null;
  isAdmin: boolean;
  guestNickname?: string;
  profileNickname?: string;
  needsNickname?: boolean;
  onNicknameUpdated?: (nickname: string) => void;
  onViewChange: (view: AppView) => void;
  onCategoryChange: (category: QuizCategory) => void;
  onDifficultyChange: (difficulty: QuizDifficulty) => void;
  onResetDay: () => void;
  rankDifficulty?: {
    applied?: boolean;
    description?: string;
    actualMix?: { easy?: number; medium?: number; hard?: number };
  };
  rankMe?: {
    totalPoints?: number;
    position?: number | null;
    tier?: { label?: string; key?: string };
  } | null;
  rankRules?: Record<string, unknown> | null;
  fcm?: MenuFcmState;
  questionBank?: MenuQuestionBankState;
  authSyncing?: boolean;
  loginOpenSignal?: number;
  requireAuth?: boolean;
  requireNicknameEdit?: boolean;
  initialNickname?: string;
  onNicknameConfirmed?: (nickname: string, userId?: string) => void;
  onSignedOut?: () => void;
  onAdminAdModeChanged?: () => void;
  onAccountWithdrawn?: (message: string) => void;
  isAuthenticated?: boolean;
};

type RankTierRule = {
  key?: string;
  label?: string;
  minPoints?: number;
  maxPoints?: number | null;
};

function computeRankExp(
  rankMe: AppHeaderProps["rankMe"],
  rankRules: AppHeaderProps["rankRules"],
): { pct: number; isMax: boolean; label: string; title: string } | null {
  const rawTiers = (rankRules as { tiers?: unknown[] } | null)?.tiers;
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) return null;

  const tiers = (rawTiers as RankTierRule[])
    .filter((item) => item && typeof item === "object")
    .slice()
    .sort((a, b) => Number(a.minPoints ?? 0) - Number(b.minPoints ?? 0));
  if (tiers.length === 0) return null;

  const points = Math.max(0, Number(rankMe?.totalPoints ?? 0));
  const currentKey = String(rankMe?.tier?.key || "").toLowerCase();
  let currentIndex = currentKey
    ? tiers.findIndex((tier) => String(tier.key || "").toLowerCase() === currentKey)
    : -1;
  if (currentIndex < 0) {
    currentIndex = 0;
    for (let i = 0; i < tiers.length; i += 1) {
      if (points >= Number(tiers[i].minPoints ?? 0)) {
        currentIndex = i;
      }
    }
  }

  const currentTier = tiers[currentIndex];
  const nextTier = tiers[currentIndex + 1];
  const currentLabel = String(
    rankMe?.tier?.label || currentTier?.label || currentTier?.key || "Lv1",
  );
  const formattedPoints = points.toLocaleString("ko-KR");

  if (!nextTier) {
    return {
      pct: 100,
      isMax: true,
      label: "MAX",
      title: `${currentLabel} · ${formattedPoints}P · 최고 레벨 달성`,
    };
  }

  const floor = Number(currentTier.minPoints ?? 0);
  const target = Number(
    nextTier.minPoints ?? (currentTier.maxPoints != null ? Number(currentTier.maxPoints) + 1 : points),
  );
  const span = Math.max(1, target - floor);
  const earned = Math.max(0, Math.min(span, points - floor));
  const pct = Math.max(0, Math.min(100, Math.round((earned / span) * 100)));
  const remaining = Math.max(0, target - points).toLocaleString("ko-KR");

  return {
    pct,
    isMax: false,
    label: `${pct}%`,
    title: `${currentLabel} · ${formattedPoints}P · 다음 레벨까지 ${remaining}P (${pct}%)`,
  };
}

export function AppHeader({
  view,
  category,
  difficulty,
  favoriteCount,
  session,
  isAdmin,
  guestNickname,
  profileNickname,
  needsNickname,
  onNicknameUpdated,
  onViewChange,
  onCategoryChange,
  onDifficultyChange,
  onResetDay,
  rankMe,
  rankRules,
  fcm,
  questionBank,
  authSyncing,
  loginOpenSignal,
  requireAuth,
  requireNicknameEdit,
  initialNickname,
  onNicknameConfirmed,
  onSignedOut,
  onAdminAdModeChanged,
  onAccountWithdrawn,
  isAuthenticated = true,
}: AppHeaderProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const tierLabel = rankMe?.tier?.label || rankMe?.tier?.key || "Lv1 임차인 (후순위)";
  const rankExp = computeRankExp(rankMe, rankRules);
  const canExitApp = typeof window !== "undefined" && typeof window.AuctionQuizApp?.exitApp === "function";

  function confirmExitApp() {
    if (!window.confirm("앱을 종료하시겠습니까?")) return;
    window.AuctionQuizApp?.exitApp?.();
  }

  return (
    <>
      <header className="app-header">
        <div className="header-brand-area">
          {canExitApp && (
            <button
              type="button"
              className="header-exit-btn"
              onClick={confirmExitApp}
              title="앱 종료"
              aria-label="앱 종료"
            >
              <LogOut className="header-exit-icon" size={17} strokeWidth={2.4} aria-hidden="true" />
            </button>
          )}
          <button type="button" className="brand-title-btn" onClick={() => onViewChange("quiz")}>
            <img className="brand-app-icon" src="/assets/app/auction-quiz-app-icon.png" alt="" aria-hidden="true" />
            <span>365 경매 퀴즈</span>
          </button>
        </div>
        <div className="header-actions">
          {isAuthenticated && (
            <button
              type="button"
              className={`header-rank-btn${rankExp ? " has-exp" : ""}`}
              onClick={() => onViewChange(view === "rank" ? "quiz" : "rank")}
              title={rankExp?.title || "내 랭크 및 레벨 보기"}
              aria-label={rankExp?.title || "내 랭크 보기"}
            >
              <Shield size={14} className="header-rank-icon" aria-hidden="true" />
              <span className="header-rank-content">
                <span className="header-rank-label">{tierLabel}</span>
                {rankExp && (
                  <span className="header-rank-exp-row" aria-hidden="true">
                    <span className="header-rank-exp-track">
                      <span
                        className={`header-rank-exp-fill${rankExp.isMax ? " is-max" : ""}`}
                        style={{ width: `${rankExp.pct}%` }}
                      />
                    </span>
                    <span className="header-rank-exp-pct">{rankExp.label}</span>
                  </span>
                )}
              </span>
            </button>
          )}
          <AuthControls
            session={session}
            authSyncing={authSyncing}
            openSignal={loginOpenSignal}
            requireAuth={requireAuth}
            requireNicknameEdit={requireNicknameEdit}
            initialNickname={initialNickname}
            onNicknameConfirmed={onNicknameConfirmed}
          />
          {isAuthenticated && (
            <MenuDrawer
              view={view}
              difficulty={difficulty}
              session={session}
              isAdmin={isAdmin}
              guestNickname={guestNickname}
              profileNickname={profileNickname}
              needsNickname={needsNickname}
              onNicknameUpdated={onNicknameUpdated}
              fcm={fcm}
              questionBank={questionBank}
              onViewChange={onViewChange}
              onDifficultyChange={onDifficultyChange}
              onSignedOut={onSignedOut}
              onAdminAdModeChanged={onAdminAdModeChanged}
              onAccountWithdrawn={onAccountWithdrawn}
            />
          )}
        </div>
      </header>

      {isAuthenticated && view === "quiz" && (
        <div className="quiz-top-controls">
          <div className="category-seg-group" role="group" aria-label="문제 분류">
            <button
              type="button"
              className={`category-seg-btn${category === "essential" ? " active" : ""}`}
              aria-pressed={category === "essential"}
              onClick={() => onCategoryChange("essential")}
            >
              {category === "essential" && (
                <Check size={12} strokeWidth={2.8} className="category-seg-check" aria-hidden="true" />
              )}
              <span>필수 문제</span>
            </button>
            <button
              type="button"
              className={`category-seg-btn${category === "anyone" ? " active" : ""}`}
              aria-pressed={category === "anyone"}
              onClick={() => onCategoryChange("anyone")}
            >
              {category === "anyone" && (
                <Check size={12} strokeWidth={2.8} className="category-seg-check" aria-hidden="true" />
              )}
              <span>누구나 문제</span>
            </button>
            {(favoriteCount > 0 || category === "favorites") && (
              <button
                type="button"
                className={`category-seg-btn${category === "favorites" ? " active" : ""}`}
                aria-pressed={category === "favorites"}
                onClick={() => onCategoryChange("favorites")}
              >
                <Star
                  size={12}
                  fill={category === "favorites" ? "currentColor" : "none"}
                  className={category === "favorites" ? "category-seg-star" : undefined}
                  aria-hidden="true"
                />
                <span>관심 {favoriteCount}</span>
                {category === "favorites" && (
                  <Check size={12} strokeWidth={2.8} className="category-seg-check" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
          <div className="quiz-top-right">
            {category === "anyone" && (
              <button
                type="button"
                className="anyone-create-trigger-btn"
                onClick={() => onViewChange("create")}
                title="누구나 문제 등록"
                aria-label="누구나 문제 등록"
              >
                <Plus size={14} strokeWidth={2.5} aria-hidden="true" />
                <span>문제 등록</span>
              </button>
            )}
            {confirmReset ? (
              <span className="inline-confirm">
                <button
                  type="button"
                  className="danger-btn"
                  onClick={() => {
                    setConfirmReset(false);
                    onResetDay();
                  }}
                >
                  확인
                </button>
                <button type="button" className="reset-day-btn" onClick={() => setConfirmReset(false)}>취소</button>
              </span>
            ) : (
              <button
                type="button"
                className="reset-day-btn"
                onClick={() => setConfirmReset(true)}
                title="현재 일차 다시풀기"
              >
                <RotateCcw size={12} strokeWidth={2.4} aria-hidden="true" />
                <span>다시풀기</span>
              </button>
            )}
          </div>
        </div>
      )}

      {isAuthenticated && view !== "quiz" && (
        <div className="subview-top-bar">
          <strong>
            {view === "rank"
              ? "랭킹"
              : view === "create"
                ? "누구나 문제 등록"
                : view === "automation"
                  ? "자동화 설정"
                  : view === "version"
                    ? "웹앱 버전 관리"
                    : "문제 관리"}
          </strong>
          <button type="button" className="reset-day-btn" onClick={() => onViewChange("quiz")}>← 돌아가기</button>
        </div>
      )}
    </>
  );
}
