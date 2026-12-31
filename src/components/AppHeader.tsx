import type { Session } from "@supabase/supabase-js";
import { Activity, Check, FileText, Lock, LogOut, Plus, Shield, Sparkles, Star } from "lucide-react";
import type { QuizCategory } from "../types";
import { resolveRankTierState, type PointGainEventData, type RankSnapshot } from "../utils/rankTier";
import { AuthControls } from "./AuthControls";
import { MenuDrawer, type MenuFcmState, type MenuQuestionBankState } from "./MenuDrawer";

type AppView = "quiz" | "rank" | "diagnosis" | "admin" | "automation" | "version" | "create";
type QuizDifficulty = "rank" | "all" | "하" | "중" | "상";

type AppHeaderProps = {
  view: AppView;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  favoriteCount: number;
  wrongCount?: number;
  wrongAddedCount?: number;
  session: Session | null;
  isAdmin: boolean;
  guestNickname?: string;
  profileNickname?: string;
  needsNickname?: boolean;
  onNicknameUpdated?: (nickname: string) => void;
  onViewChange: (view: AppView) => void;
  onCategoryChange: (category: QuizCategory) => void;
  onDifficultyChange: (difficulty: QuizDifficulty) => void;
  onOpenWrongNotes?: () => void;
  rankDifficulty?: {
    applied?: boolean;
    description?: string;
    actualMix?: { easy?: number; medium?: number; hard?: number };
  };
  rankMe?: RankSnapshot | null;
  rankRules?: Record<string, unknown> | null;
  rankExpOverride?: {
    tierLabel?: string;
    pct: number;
    label: string;
    isMax?: boolean;
    isCelebrating100?: boolean;
  } | null;
  pointGainEvent?: PointGainEventData | null;
  fcm?: MenuFcmState;
  questionBank?: MenuQuestionBankState;
  authSyncing?: boolean;
  oauthError?: string;
  loginOpenSignal?: number;
  requireAuth?: boolean;
  requireNicknameEdit?: boolean;
  initialNickname?: string;
  onNicknameConfirmed?: (nickname: string, userId?: string) => void;
  onSignedOut?: () => void;
  onAdminAdModeChanged?: () => void;
  onOpenBillingRules?: () => void;
  onAccountWithdrawn?: (message: string) => void;
  isAuthenticated?: boolean;
  diagnosisLocked?: boolean;
};

export function AppHeader({
  view,
  category,
  difficulty,
  favoriteCount,
  wrongCount = 0,
  wrongAddedCount = 0,
  session,
  isAdmin,
  guestNickname,
  profileNickname,
  needsNickname,
  onNicknameUpdated,
  onViewChange,
  onCategoryChange,
  onDifficultyChange,
  onOpenWrongNotes,
  rankMe,
  rankRules,
  rankExpOverride,
  pointGainEvent,
  fcm,
  questionBank,
  authSyncing,
  oauthError,
  loginOpenSignal,
  requireAuth,
  requireNicknameEdit,
  initialNickname,
  onNicknameConfirmed,
  onSignedOut,
  onAdminAdModeChanged,
  onOpenBillingRules,
  onAccountWithdrawn,
  isAuthenticated = true,
  diagnosisLocked = false,
}: AppHeaderProps) {
  const resolvedRank = resolveRankTierState(rankMe, rankRules);
  const tierLabel =
    rankExpOverride?.tierLabel ||
    resolvedRank?.tierLabel ||
    rankMe?.tier?.label ||
    rankMe?.tier?.key ||
    "Lv1 임차인 (후순위)";
  const rankExp = rankExpOverride
    ? {
      pct: rankExpOverride.pct,
      isMax: Boolean(rankExpOverride.isMax),
      label: rankExpOverride.label,
      title: resolvedRank?.title || tierLabel,
    }
    : resolvedRank;
  const isLevelingUp = Boolean(rankExpOverride?.isCelebrating100);
  const isGainingPoints = Boolean(pointGainEvent && pointGainEvent.delta > 0);
  const pointBurstParticles = [
    { x: "-38px", y: "-14px", color: "#fbbf24", delay: "0ms" },
    { x: "-26px", y: "22px", color: "#34d399", delay: "35ms" },
    { x: "0px", y: "-22px", color: "#f59e0b", delay: "20ms" },
    { x: "28px", y: "-18px", color: "#38bdf8", delay: "40ms" },
    { x: "42px", y: "10px", color: "#fbbf24", delay: "15ms" },
    { x: "18px", y: "26px", color: "#fb7185", delay: "50ms" },
  ];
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
              className={`header-rank-btn${rankExp ? " has-exp" : ""}${isLevelingUp ? " is-leveling-up" : ""}${isGainingPoints ? " is-gaining-points" : ""}`}
              onClick={() => onViewChange(view === "rank" ? "quiz" : "rank")}
              title={rankExp?.title || "내 랭크 및 레벨 보기"}
              aria-label={rankExp?.title || "내 랭크 보기"}
            >
              {pointGainEvent && pointGainEvent.delta > 0 && (
                <span key={`shimmer-${pointGainEvent.id}`} className="header-rank-shimmer" aria-hidden="true" />
              )}
              <Shield size={14} className="header-rank-icon" aria-hidden="true" />
              <span className="header-rank-content">
                <span className="header-rank-label">{tierLabel}</span>
                {rankExp && (
                  <span className="header-rank-exp-row" aria-hidden="true">
                    <span className="header-rank-exp-track">
                      <span
                        className={`header-rank-exp-fill${rankExp.isMax ? " is-max" : ""}${isGainingPoints ? " is-gaining" : ""}`}
                        style={{ width: `${rankExp.pct}%` }}
                      />
                    </span>
                    <span className="header-rank-exp-pct">{rankExp.label}</span>
                  </span>
                )}
              </span>
              {pointGainEvent && pointGainEvent.delta > 0 && (
                <span key={`burst-${pointGainEvent.id}`} className="header-rank-burst" aria-hidden="true">
                  {pointBurstParticles.map((particle, index) => (
                    <span
                      key={index}
                      className="header-rank-burst-dot"
                      style={{
                        ["--px" as string]: particle.x,
                        ["--py" as string]: particle.y,
                        backgroundColor: particle.color,
                        animationDelay: particle.delay,
                      }}
                    />
                  ))}
                </span>
              )}
              {pointGainEvent && pointGainEvent.delta > 0 && (
                <span key={`gain-${pointGainEvent.id}`} className="header-rank-gain-pop" aria-live="polite">
                  <Sparkles size={11} strokeWidth={2.4} aria-hidden="true" />
                  <span>+{pointGainEvent.delta.toLocaleString("ko-KR")}P</span>
                </span>
              )}
            </button>
          )}
          <AuthControls
            session={session}
            authSyncing={authSyncing}
            oauthError={oauthError}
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
              onOpenBillingRules={onOpenBillingRules}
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
              <span>일일Q</span>
            </button>
            <button
              type="button"
              className={`category-seg-btn${category === "practice" ? " active" : ""}`}
              aria-pressed={category === "practice"}
              onClick={() => onCategoryChange("practice")}
            >
              {category === "practice" && (
                <Check size={12} strokeWidth={2.8} className="category-seg-check" aria-hidden="true" />
              )}
              <span>연습Q</span>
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
              <span>누구나Q</span>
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
            <button
              type="button"
              className={`category-seg-btn diagnosis-trigger-btn${diagnosisLocked ? " is-locked" : ""}`}
              onClick={() => onViewChange("diagnosis")}
              title={diagnosisLocked ? "레벨 3 이상부터 이용 가능합니다" : "권리별 학습진단 보기"}
              aria-label={diagnosisLocked ? "학습진단 (레벨 3 이상 이용 가능)" : "학습진단"}
            >
              {diagnosisLocked ? (
                <Lock size={12} strokeWidth={2.5} aria-hidden="true" />
              ) : (
                <Activity size={12} strokeWidth={2.5} aria-hidden="true" />
              )}
              <span>학습진단</span>
            </button>
            {onOpenWrongNotes && (
              <button
                type="button"
                className={`category-seg-btn header-wrong-btn${wrongCount > 0 || wrongAddedCount > 0 ? " has-items" : ""}${category === "wrong" ? " active" : ""}`}
                onClick={onOpenWrongNotes}
                title={
                  wrongAddedCount > 0
                    ? `오답노트 전체 ${wrongCount}건 (방금 +${wrongAddedCount}건 추가)`
                    : `오답노트 전체 ${wrongCount}건 보기`
                }
                aria-label={
                  wrongAddedCount > 0
                    ? `오답노트 전체 ${wrongCount}건, 방금 ${wrongAddedCount}건 추가됨`
                    : `오답노트 전체 ${wrongCount}건 보기`
                }
              >
                <FileText size={12} strokeWidth={2.3} aria-hidden="true" />
                <span>오답</span>
                <span className="wrong-note-count-badge">{wrongCount}</span>
                {wrongAddedCount > 0 && (
                  <span className="wrong-added-badge" aria-hidden="true">
                    +{wrongAddedCount}
                  </span>
                )}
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
              : view === "diagnosis"
                ? "학습진단"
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
