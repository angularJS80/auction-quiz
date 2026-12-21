import { ChevronLeft, ChevronRight } from "lucide-react";

type AppView = "quiz" | "rank";

type AppHeaderProps = {
  view: AppView;
  day: number;
  onViewChange: (view: AppView) => void;
  onDayChange: (day: number) => void;
};

export function AppHeader({
  view,
  day,
  onViewChange,
  onDayChange,
}: AppHeaderProps) {
  return (
    <header className="topbar">
      <div>
        <p className="eyebrow">AUCTION QUIZ</p>
        <h1>일일 권리분석 퀴즈</h1>
      </div>
      <div className="topbar-actions">
        <nav className="view-tabs" aria-label="앱 화면">
          <button type="button" className={view === "quiz" ? "active" : ""} onClick={() => onViewChange("quiz")}>퀴즈</button>
          <button type="button" className={view === "rank" ? "active" : ""} onClick={() => onViewChange("rank")}>랭킹</button>
        </nav>
        {view === "quiz" && (
          <div className="day-picker" aria-label="퀴즈 일차 선택">
            <button type="button" onClick={() => onDayChange(day - 1)} disabled={day === 1} aria-label="이전 일차">
              <ChevronLeft size={18} />
            </button>
            <label>
              <span>일차</span>
              <input
                type="number"
                min={1}
                max={365}
                value={day}
                onChange={(event) => onDayChange(Number(event.target.value) || 1)}
              />
              <strong>/ 365</strong>
            </label>
            <button type="button" onClick={() => onDayChange(day + 1)} disabled={day === 365} aria-label="다음 일차">
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
