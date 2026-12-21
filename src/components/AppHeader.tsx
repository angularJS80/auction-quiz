import type { Session } from "@supabase/supabase-js";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AuthControls } from "./AuthControls";
import { ThemeControls } from "./ThemeControls";
import { MenuDrawer } from "./MenuDrawer";

type AppView = "quiz" | "rank" | "admin" | "create";
type QuizCategory = "essential" | "anyone" | "favorites";
type QuizDifficulty = "rank" | "all" | "하" | "중" | "상";

type AppHeaderProps = {
  view: AppView;
  day: number;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  session: Session | null;
  isAdmin: boolean;
  onViewChange: (view: AppView) => void;
  onDayChange: (day: number) => void;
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
  day,
  category,
  difficulty,
  session,
  isAdmin,
  onViewChange,
  onDayChange,
  onCategoryChange,
  onDifficultyChange,
  onResetDay,
  rankDifficulty,
  rankMe,
}: AppHeaderProps) {
  return (
    <header className="topbar">
      <div>
        <p className="eyebrow">AUCTION QUIZ</p>
        <h1>일일 권리분석 퀴즈</h1>
        {rankMe && (
          <p className="header-rank-summary">
            {rankMe.tier?.label || rankMe.tier?.key || "Lv1"} · {rankMe.totalPoints ?? 0}P
            {rankMe.position ? ` · ${rankMe.position}위` : ""}
          </p>
        )}
      </div>
      <div className="topbar-actions">
        <AuthControls session={session} />
        <ThemeControls />
        <MenuDrawer view={view} session={session} isAdmin={isAdmin} rankMe={rankMe} onViewChange={onViewChange} />
        <nav className="view-tabs" aria-label="앱 화면">
          <button type="button" className={view === "quiz" ? "active" : ""} onClick={() => onViewChange("quiz")}>퀴즈</button>
          <button type="button" className={view === "rank" ? "active" : ""} onClick={() => onViewChange("rank")}>랭킹</button>
          <button type="button" className={view === "create" ? "active" : ""} onClick={() => onViewChange("create")}>문제 등록</button>
          {isAdmin && <button type="button" className={view === "admin" ? "active" : ""} onClick={() => onViewChange("admin")}>관리자</button>}
        </nav>
        {view === "quiz" && (
          <>
            <div className="category-tabs" aria-label="문제 분류">
              <button type="button" className={category === "essential" ? "active" : ""} onClick={() => onCategoryChange("essential")}>필수 문제</button>
              <button type="button" className={category === "anyone" ? "active" : ""} onClick={() => onCategoryChange("anyone")}>누구나 문제</button>
              <button type="button" className={category === "favorites" ? "active" : ""} onClick={() => onCategoryChange("favorites")}>관심 문제</button>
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
            <div className="day-picker" aria-label="퀴즈 일차 선택">
              <button type="button" onClick={() => onDayChange(day === 1 ? 365 : day - 1)} aria-label="이전 일차">
                <ChevronLeft size={18} />
              </button>
              <label>
                <span>일차</span>
                <select
                  value={day}
                  onChange={(event) => onDayChange(Number(event.target.value) || 1)}
                  aria-label="일차 선택"
                >
                  {Array.from({ length: 365 }, (_, index) => index + 1).map((dayNumber) => (
                    <option value={dayNumber} key={dayNumber}>D{dayNumber}</option>
                  ))}
                </select>
                <strong>/ 365</strong>
                {day === 1 && <span className="today-day-label">오늘</span>}
              </label>
              <button type="button" onClick={() => onDayChange(day === 365 ? 1 : day + 1)} aria-label="다음 일차">
                <ChevronRight size={18} />
              </button>
            </div>
            <button type="button" className="reset-day-button" onClick={onResetDay}>다시풀기</button>
            {difficulty === "rank" && rankDifficulty?.applied && (
              <div className="rank-difficulty-summary">
                하 {rankDifficulty.actualMix?.easy ?? 0} · 중 {rankDifficulty.actualMix?.medium ?? 0} · 상 {rankDifficulty.actualMix?.hard ?? 0}
                {rankDifficulty.description ? ` · ${rankDifficulty.description}` : ""}
              </div>
            )}
          </>
        )}
      </div>
    </header>
  );
}
