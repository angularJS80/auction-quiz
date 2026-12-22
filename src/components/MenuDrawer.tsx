import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  BookOpen,
  Check,
  ChevronRight,
  KeyRound,
  Menu,
  PlusCircle,
  Settings2,
  Shield,
  Trophy,
  User,
  X,
} from "lucide-react";

type AppView = "quiz" | "rank" | "admin" | "create";
type QuizDifficulty = "rank" | "all" | "하" | "중" | "상";

const THEMES = [
  { id: "default", label: "기본 다크", bg: "#0b0f17", accent: "#f59e0b" },
  { id: "light", label: "클린 라이트", bg: "#ffffff", accent: "#d97706" },
  { id: "sepia", label: "웜 페이퍼", bg: "#f3ece0", accent: "#b45309" },
  { id: "forest", label: "딥 포레스트", bg: "#0a1813", accent: "#34d399" },
] as const;

const DIFFICULTIES: Array<{ value: QuizDifficulty; label: string }> = [
  { value: "rank", label: "내 랭크" },
  { value: "all", label: "전체" },
  { value: "하", label: "하" },
  { value: "중", label: "중" },
  { value: "상", label: "상" },
];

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
    const initial = THEMES.some((item) => item.id === saved) ? saved : "default";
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
                <X size={16} strokeWidth={2.2} />
              </button>
            </div>

            <section>
              <h3>화면 모드</h3>
              <div className="drawer-view-buttons">
                <button
                  type="button"
                  className={view === "quiz" ? "active" : ""}
                  onClick={() => { onViewChange("quiz"); setOpen(false); }}
                >
                  <BookOpen size={15} aria-hidden="true" />
                  <span>퀴즈 풀기</span>
                </button>
                <button
                  type="button"
                  className={view === "rank" ? "active" : ""}
                  onClick={() => { onViewChange("rank"); setOpen(false); }}
                >
                  <Trophy size={15} aria-hidden="true" />
                  <span>랭킹</span>
                </button>
                <button
                  type="button"
                  className={view === "create" ? "active" : ""}
                  onClick={() => { onViewChange("create"); setOpen(false); }}
                >
                  <PlusCircle size={15} aria-hidden="true" />
                  <span>문제 등록</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    className={view === "admin" ? "active" : ""}
                    onClick={() => { onViewChange("admin"); setOpen(false); }}
                  >
                    <Settings2 size={15} aria-hidden="true" />
                    <span>문제 관리</span>
                  </button>
                )}
              </div>
            </section>

            <section>
              <div className="drawer-section-head">
                <h3>출제 난이도</h3>
                <span className="drawer-section-hint">기본값: 내 랭크</span>
              </div>
              <div className="seg-group drawer-diff-seg" role="group" aria-label="출제 난이도 모드">
                {DIFFICULTIES.map((item) => (
                  <button
                    type="button"
                    key={item.value}
                    className={`seg-btn${difficulty === item.value ? " active" : ""}`}
                    onClick={() => onDifficultyChange(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>

            <section>
              <h3>테마</h3>
              <div className="drawer-theme-grid" role="group" aria-label="테마 선택">
                {THEMES.map((item) => {
                  const isActive = theme === item.id;
                  return (
                    <button
                      type="button"
                      key={item.id}
                      className={`theme-option-btn${isActive ? " active" : ""}`}
                      aria-pressed={isActive}
                      onClick={() => chooseTheme(item.id)}
                    >
                      <span
                        className="theme-swatch"
                        style={{ background: item.bg }}
                        aria-hidden="true"
                      >
                        <span
                          className="theme-swatch-accent"
                          style={{ background: item.accent }}
                        />
                      </span>
                      <span className="theme-option-label">{item.label}</span>
                      <span className="theme-option-check" aria-hidden="true">
                        {isActive ? <Check size={14} strokeWidth={2.6} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section>
              <h3>계정</h3>
              <div className="drawer-account-row">
                <User size={14} aria-hidden="true" />
                <span className="drawer-account-text">
                  {session ? (session.user.email || "로그인 사용자") : "게스트 모드로 이용 중"}
                </span>
              </div>
              {rankMe && (
                <button
                  type="button"
                  className="menu-rank-card"
                  onClick={() => { onViewChange("rank"); setOpen(false); }}
                  aria-label="내 랭크 상세 보기"
                >
                  <span className="menu-rank-emblem" aria-hidden="true">
                    <Shield size={18} strokeWidth={2.2} />
                  </span>
                  <div className="menu-rank-body">
                    <div className="menu-rank-top">
                      <span className="menu-rank-title">{rankMe.tier?.label || rankMe.tier?.key || "Lv1 임차인"}</span>
                      <span className="menu-rank-pts">{rankMe.totalPoints ?? 0}P</span>
                    </div>
                    <div className="menu-rank-meta">
                      {rankMe.position ? `현재 ${rankMe.position}위` : "순위 집계 전"}
                    </div>
                  </div>
                  <ChevronRight size={16} className="menu-rank-arrow" aria-hidden="true" />
                </button>
              )}
            </section>

            {isAdmin && (
              <section>
                <h3>관리자 도구</h3>
                <button type="button" className="drawer-admin-btn" onClick={() => void copyToken()}>
                  {copied ? <Check size={14} aria-hidden="true" /> : <KeyRound size={14} aria-hidden="true" />}
                  <span>{copied ? "토큰 복사 완료" : "JWT 토큰 복사"}</span>
                </button>
              </section>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
