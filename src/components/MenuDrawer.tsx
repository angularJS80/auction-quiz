import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Menu, X } from "lucide-react";

type AppView = "quiz" | "rank" | "admin" | "create";
type QuizDifficulty = "rank" | "all" | "하" | "중" | "상";

const THEMES = [
  ["default", "기본 (다크)"],
  ["light", "라이트"],
  ["sepia", "세피아"],
  ["forest", "포레스트"],
] as const;

type MenuDrawerProps = {
  view: AppView;
  difficulty: QuizDifficulty;
  session: Session | null;
  isAdmin: boolean;
  rankMe?: {
    totalPoints?: number;
    position?: number | null;
    tier?: { label?: string; key?: string };
  } | null;
  onViewChange: (view: AppView) => void;
  onDifficultyChange: (difficulty: QuizDifficulty) => void;
};

export function MenuDrawer({
  view,
  difficulty,
  session,
  isAdmin,
  rankMe,
  onViewChange,
  onDifficultyChange,
}: MenuDrawerProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [theme, setTheme] = useState("default");

  useEffect(() => {
    const saved = localStorage.getItem("auction_365_theme_v1") || "default";
    const initial = THEMES.some(([id]) => id === saved) ? saved : "default";
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  function chooseTheme(nextTheme: string) {
    setTheme(nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
    localStorage.setItem("auction_365_theme_v1", nextTheme);
  }

  async function copyToken() {
    if (!session?.access_token) return;
    await navigator.clipboard.writeText(session.access_token);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="menu-drawer-controls">
      <button
        type="button"
        className="header-menu-btn"
        onClick={() => setOpen(true)}
        aria-label="메뉴 열기"
        title="메뉴"
      >
        <Menu size={17} strokeWidth={2.5} />
      </button>
      {open && (
        <div
          className="drawer-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <aside className="drawer" role="dialog" aria-modal="true" aria-label="메뉴 및 설정">
            <div className="drawer-heading">
              <strong>메뉴 및 설정</strong>
              <button type="button" className="icon-close-btn" onClick={() => setOpen(false)} aria-label="닫기">
                <X size={16} />
              </button>
            </div>
            <section>
              <h3>화면 모드</h3>
              <div className="drawer-view-buttons">
                <button type="button" className={view === "quiz" ? "active" : ""} onClick={() => { onViewChange("quiz"); setOpen(false); }}>퀴즈 풀기</button>
                <button type="button" className={view === "rank" ? "active" : ""} onClick={() => { onViewChange("rank"); setOpen(false); }}>랭킹</button>
                <button type="button" className={view === "create" ? "active" : ""} onClick={() => { onViewChange("create"); setOpen(false); }}>문제 등록</button>
                {isAdmin && (
                  <button type="button" className={view === "admin" ? "active" : ""} onClick={() => { onViewChange("admin"); setOpen(false); }}>문제 관리</button>
                )}
              </div>
            </section>
            <section>
              <h3>난이도 설정</h3>
              <select
                className="drawer-select"
                value={difficulty}
                onChange={(event) => onDifficultyChange(event.target.value as QuizDifficulty)}
                aria-label="난이도 선택"
              >
                <option value="rank">랭크 맞춤 (추천)</option>
                <option value="all">전체 순서</option>
                <option value="하">하 (기초)</option>
                <option value="중">중 (실전)</option>
                <option value="상">상 (심화)</option>
              </select>
            </section>
            <section>
              <h3>테마</h3>
              <div className="drawer-theme-grid">
                {THEMES.map(([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    className={theme === id ? "active" : ""}
                    onClick={() => chooseTheme(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>
            <section>
              <h3>계정</h3>
              <p className="drawer-account-text">{session ? (session.user.email || "로그인 사용자") : "게스트 모드로 이용 중"}</p>
              {rankMe && (
                <p className="drawer-rank-summary">
                  {rankMe.tier?.label || rankMe.tier?.key || "Lv1"} · {rankMe.totalPoints ?? 0}P
                  {rankMe.position ? ` · ${rankMe.position}위` : ""}
                </p>
              )}
            </section>
            {isAdmin && (
              <section>
                <h3>관리자 도구</h3>
                <button type="button" className="btn-secondary full-width" onClick={() => void copyToken()}>
                  {copied ? "토큰 복사 완료" : "JWT 토큰 복사"}
                </button>
              </section>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
