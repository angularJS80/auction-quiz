import { useState } from "react";
import type { Session } from "@supabase/supabase-js";

type AppView = "quiz" | "rank" | "admin" | "create";

type MenuDrawerProps = {
  view: AppView;
  session: Session | null;
  isAdmin: boolean;
  rankMe?: {
    totalPoints?: number;
    position?: number | null;
    tier?: { label?: string; key?: string };
  } | null;
  onViewChange: (view: AppView) => void;
};

export function MenuDrawer({
  view,
  session,
  isAdmin,
  rankMe,
  onViewChange,
}: MenuDrawerProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copyToken() {
    if (!session?.access_token) return;
    await navigator.clipboard.writeText(session.access_token);
    setCopied(true);
  }

  return (
    <div className="menu-drawer-controls">
      <button type="button" className="menu-toggle" onClick={() => setOpen(true)} aria-label="메뉴 열기">☰</button>
      {open && (
        <div className="drawer-overlay" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}>
          <aside className="drawer" role="dialog" aria-modal="true" aria-label="메뉴 및 설정">
            <div className="drawer-heading">
              <strong>메뉴 및 설정</strong>
              <button type="button" onClick={() => setOpen(false)}>닫기</button>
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
              <h3>계정</h3>
              <p>{session ? (session.user.email || "로그인 사용자") : "게스트 모드로 이용 중"}</p>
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
                <button type="button" onClick={() => void copyToken()}>JWT 토큰 복사</button>
                {copied && <p>토큰을 복사했습니다.</p>}
              </section>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
