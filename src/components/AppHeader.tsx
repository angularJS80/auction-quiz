import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { AuthControls } from "./AuthControls";
import { ThemeControls } from "./ThemeControls";
import { MenuDrawer } from "./MenuDrawer";

type AppView = "quiz" | "rank" | "admin" | "create";
type QuizCategory = "essential" | "anyone" | "favorites";
type QuizDifficulty = "rank" | "all" | "하" | "중" | "상";

type AppHeaderProps = {
  view: AppView;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  favoriteCount: number;
  session: Session | null;
  isAdmin: boolean;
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
};

export function AppHeader({
  view,
  category,
  difficulty,
  favoriteCount,
  session,
  isAdmin,
  profileNickname,
  needsNickname,
  onNicknameUpdated,
  onViewChange,
  onCategoryChange,
  onDifficultyChange,
  onResetDay,
  rankDifficulty,
  rankMe,
}: AppHeaderProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-main-row">
          <div className="topbar-brand">
            <p className="eyebrow">AUCTION QUIZ</p>
            <h1>일일 권리분석 퀴즈</h1>
            {rankMe && (
              <p className="header-rank-summary">
                {rankMe.tier?.label || rankMe.tier?.key || "Lv1"} · {rankMe.totalPoints ?? 0}P
                {rankMe.position ? ` · ${rankMe.position}위` : ""}
              </p>
            )}
          </div>
          <div className="topbar-utility">
            <AuthControls
              session={session}
              profileNickname={profileNickname}
              needsNickname={needsNickname}
              onNicknameUpdated={onNicknameUpdated}
            />
            <ThemeControls />
            <MenuDrawer view={view} session={session} isAdmin={isAdmin} rankMe={rankMe} onViewChange={onViewChange} />
          </div>
        </div>
        <div className="topbar-controls-row">
          <nav className="view-tabs" aria-label="앱 화면">
            <button type="button" className={view === "quiz" ? "active" : ""} onClick={() => onViewChange("quiz")}>퀴즈</button>
            <button type="button" className={view === "rank" ? "active" : ""} onClick={() => onViewChange("rank")}>랭킹</button>
            <button type="button" className={view === "create" ? "active" : ""} onClick={() => onViewChange("create")}>문제 등록</button>
            {isAdmin && <button type="button" className={view === "admin" ? "active" : ""} onClick={() => onViewChange("admin")}>관리자</button>}
          </nav>
          {view === "quiz" && (
            <div className="topbar-quiz-controls">
              <div className="category-tabs" aria-label="문제 분류">
                <button type="button" className={category === "essential" ? "active" : ""} onClick={() => onCategoryChange("essential")}>필수 문제</button>
                <button type="button" className={category === "anyone" ? "active" : ""} onClick={() => onCategoryChange("anyone")}>누구나 문제</button>
                <button type="button" className={category === "favorites" ? "active" : ""} onClick={() => onCategoryChange("favorites")}>
                  ★ 관심 <span>{favoriteCount}</span>
                </button>
              </div>
              <label className="difficulty-picker" aria-label="난이도 선택">
                <span>난이도</span>
                <select value={difficulty} onChange={(event) => onDifficultyChange(event.target.value as QuizDifficulty)}>
                  <option value="rank">랭크 맞춤</option>
                  <option value="all">전체</option>
                  <option value="하">하</option>
                  <option value="중">중</option>
                  <option value="상">상</option>
                </select>
              </label>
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
                    초기화 확인
                  </button>
                  <button type="button" className="reset-day-button" onClick={() => setConfirmReset(false)}>취소</button>
                </span>
              ) : (
                <button type="button" className="reset-day-button" onClick={() => setConfirmReset(true)}>다시풀기</button>
              )}
            </div>
          )}
        </div>
        {view === "quiz" && difficulty === "rank" && rankDifficulty?.applied && (
          <div className="rank-difficulty-summary">
            하 {rankDifficulty.actualMix?.easy ?? 0} · 중 {rankDifficulty.actualMix?.medium ?? 0} · 상 {rankDifficulty.actualMix?.hard ?? 0}
            {rankDifficulty.description ? ` · ${rankDifficulty.description}` : ""}
          </div>
        )}
      </div>
    </header>
  );
}
