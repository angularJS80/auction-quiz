import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { DayProgressItem } from "../api";
import {
  addDays,
  formatDateKorean,
  getCurriculumDayFromDate,
  getDateFromCurriculumDay,
  getDaysBetween,
  getKstDateString,
  getStoredStartDate,
  parseDateString,
  setStoredStartDate,
} from "../utils/dateUtils";

type DayPickerMode = "range" | "calendar";

const DAY_RANGES: Array<[number, number]> = [
  [1, 60],
  [61, 120],
  [121, 180],
  [181, 240],
  [241, 300],
  [301, 365],
];

const WEEKDAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];

type DayPickerModalProps = {
  isOpen: boolean;
  currentDay: number;
  dayProgress?: {
    days: Record<number, DayProgressItem>;
    solvedDayCount: number;
    completedDayCount: number;
  };
  userCreatedAt?: string;
  onClose: () => void;
  onPickDay: (dayNumber: number) => void;
  onStartDateChange?: (newStartDate: string) => void;
};

export function DayPickerModal({
  isOpen,
  currentDay,
  dayProgress,
  userCreatedAt,
  onClose,
  onPickDay,
  onStartDateChange,
}: DayPickerModalProps) {
  const [mode, setMode] = useState<DayPickerMode>(() => {
    try {
      const saved = localStorage.getItem("auction_quiz_picker_mode_v1");
      return saved === "calendar" || saved === "range" ? saved : "calendar";
    } catch {
      return "calendar";
    }
  });

  const [startDateStr, setStartDateState] = useState<string>(() =>
    getStoredStartDate(userCreatedAt, currentDay),
  );

  const [dayRangeIndex, setDayRangeIndex] = useState(() =>
    Math.min(DAY_RANGES.length - 1, Math.floor((currentDay - 1) / 60)),
  );

  const todayStr = useMemo(() => getKstDateString(), []);
  const todayDayNumber = useMemo(
    () => getCurriculumDayFromDate(startDateStr, todayStr),
    [startDateStr, todayStr],
  );

  // Calendar year and month navigation state (1-indexed month)
  const [calYear, setCalYear] = useState<number>(() => {
    const activeDate = getDateFromCurriculumDay(startDateStr, currentDay);
    return parseDateString(activeDate).getFullYear();
  });
  const [calMonth, setCalMonth] = useState<number>(() => {
    const activeDate = getDateFromCurriculumDay(startDateStr, currentDay);
    return parseDateString(activeDate).getMonth() + 1;
  });

  // Start date adjustment popover
  const [isAdjustingStart, setIsAdjustingStart] = useState(false);
  const [editStartDateInput, setEditStartDateInput] = useState(startDateStr);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Sync calendar view month when modal opens with current selected day
  useEffect(() => {
    if (isOpen) {
      setDayRangeIndex(Math.min(DAY_RANGES.length - 1, Math.floor((currentDay - 1) / 60)));
      const activeDate = getDateFromCurriculumDay(startDateStr, currentDay);
      const parsed = parseDateString(activeDate);
      setCalYear(parsed.getFullYear());
      setCalMonth(parsed.getMonth() + 1);
    }
  }, [isOpen, currentDay, startDateStr]);

  function switchMode(nextMode: DayPickerMode) {
    setMode(nextMode);
    try {
      localStorage.setItem("auction_quiz_picker_mode_v1", nextMode);
    } catch {
      // Ignore storage write error
    }
  }

  function handleApplyStartDate(targetDate: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return;
    setStoredStartDate(targetDate);
    setStartDateState(targetDate);
    setIsAdjustingStart(false);
    onStartDateChange?.(targetDate);
  }

  function goToTodayMonth() {
    const now = parseDateString(todayStr);
    setCalYear(now.getFullYear());
    setCalMonth(now.getMonth() + 1);
    if (todayDayNumber >= 1 && todayDayNumber <= 365) {
      onPickDay(todayDayNumber);
    }
  }

  function handlePrevMonth() {
    if (calMonth === 1) {
      setCalYear((y) => y - 1);
      setCalMonth(12);
    } else {
      setCalMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (calMonth === 12) {
      setCalYear((y) => y + 1);
      setCalMonth(1);
    } else {
      setCalMonth((m) => m + 1);
    }
  }

  // Generate calendar days matrix
  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(calYear, calMonth - 1, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth, 0).getDate();
    const prevMonthDays = new Date(calYear, calMonth - 1, 0).getDate();

    const cells: Array<{
      dateStr: string;
      dayOfMonth: number;
      isCurrentMonth: boolean;
      curriculumDay: number;
      isToday: boolean;
      isSelected: boolean;
      status: "completed" | "partial" | "none";
      item?: DayProgressItem;
    }> = [];

    // Leading days from previous month
    for (let i = firstDayOfWeek - 1; i >= 0; i -= 1) {
      const prevDate = new Date(calYear, calMonth - 2, prevMonthDays - i);
      const dateStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}-${String(prevDate.getDate()).padStart(2, "0")}`;
      const curriculumDay = getCurriculumDayFromDate(startDateStr, dateStr);
      cells.push({
        dateStr,
        dayOfMonth: prevMonthDays - i,
        isCurrentMonth: false,
        curriculumDay,
        isToday: dateStr === todayStr,
        isSelected: curriculumDay === currentDay,
        status: "none",
      });
    }

    // Days in current month
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateStr = `${calYear}-${String(calMonth).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const curriculumDay = getCurriculumDayFromDate(startDateStr, dateStr);
      const item = dayProgress?.days[curriculumDay];
      const status = item?.completed ? "completed" : item && item.answeredCount > 0 ? "partial" : "none";
      cells.push({
        dateStr,
        dayOfMonth: d,
        isCurrentMonth: true,
        curriculumDay,
        isToday: dateStr === todayStr,
        isSelected: curriculumDay === currentDay,
        status,
        item,
      });
    }

    // Trailing days to fill 5 or 6 rows (multiples of 7)
    const remainder = cells.length % 7;
    if (remainder > 0) {
      const trailingCount = 7 - remainder;
      for (let i = 1; i <= trailingCount; i += 1) {
        const nextDate = new Date(calYear, calMonth, i);
        const dateStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}-${String(nextDate.getDate()).padStart(2, "0")}`;
        const curriculumDay = getCurriculumDayFromDate(startDateStr, dateStr);
        cells.push({
          dateStr,
          dayOfMonth: i,
          isCurrentMonth: false,
          curriculumDay,
          isToday: dateStr === todayStr,
          isSelected: curriculumDay === currentDay,
          status: "none",
        });
      }
    }

    return cells;
  }, [calYear, calMonth, startDateStr, todayStr, currentDay, dayProgress]);

  if (!isOpen) return null;

  const [rangeStart, rangeEnd] = DAY_RANGES[dayRangeIndex] ?? DAY_RANGES[0];
  const solvedDayCount = dayProgress?.solvedDayCount ?? 0;
  const completedDayCount = dayProgress?.completedDayCount ?? 0;
  const activeDateFormatted = formatDateKorean(getDateFromCurriculumDay(startDateStr, currentDay));

  return createPortal(
    <div
      className="modal-backdrop-react day-picker-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="day-picker-modal modal-card-react"
        role="dialog"
        aria-modal="true"
        aria-label="일차 선택"
      >
        <div className="modal-card-header day-picker-header">
          <div className="day-picker-title-group">
            <CalendarIcon size={17} className="day-picker-title-icon" aria-hidden="true" />
            <h2>일차 선택</h2>
            <span className="day-picker-current-badge">
              {currentDay}일차 ({activeDateFormatted.slice(5)})
            </span>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="닫기"
          >
            <X size={16} />
          </button>
        </div>

        {/* View Mode Switcher */}
        <div className="day-picker-mode-switch" role="tablist" aria-label="선택 모드">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "calendar"}
            className={`day-picker-mode-btn${mode === "calendar" ? " is-active" : ""}`}
            onClick={() => switchMode("calendar")}
          >
            <CalendarIcon size={13} aria-hidden="true" />
            <span>달력 모드</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "range"}
            className={`day-picker-mode-btn${mode === "range" ? " is-active" : ""}`}
            onClick={() => switchMode("range")}
          >
            <span>회차별 (1~365일)</span>
          </button>
        </div>

        {/* Overall progress summary and legend */}
        <div className="day-picker-summary">
          <span className="day-picker-summary-count">
            푼 날 <strong>{solvedDayCount}</strong>일
            {completedDayCount > 0 ? ` · 완료 ${completedDayCount}일` : ""}
          </span>
          <div className="day-picker-legend" aria-hidden="true">
            <span className="day-legend-item">
              <Check size={11} strokeWidth={3} className="day-legend-check" />
              <span>완료</span>
            </span>
            <span className="day-legend-item">
              <span className="day-legend-dot is-partial" />
              <span>풀이 중</span>
            </span>
            <span className="day-legend-item">
              <span className="day-legend-today-pill">오늘</span>
            </span>
          </div>
        </div>

        {mode === "calendar" ? (
          <div className="calendar-view-container">
            {/* Month navigation bar */}
            <div className="calendar-month-bar">
              <div className="calendar-month-nav">
                <button
                  type="button"
                  className="calendar-nav-btn"
                  onClick={handlePrevMonth}
                  aria-label="이전 달"
                  title="이전 달"
                >
                  <ChevronLeft size={16} />
                </button>
                <strong className="calendar-month-title">
                  {calYear}년 {calMonth}월
                </strong>
                <button
                  type="button"
                  className="calendar-nav-btn"
                  onClick={handleNextMonth}
                  aria-label="다음 달"
                  title="다음 달"
                >
                  <ChevronRight size={16} />
                </button>
              </div>

              <button
                type="button"
                className="calendar-today-jump-btn"
                onClick={goToTodayMonth}
                title="오늘 날짜로 이동"
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>오늘</span>
              </button>
            </div>

            {/* Start Date Info & Setting Bar */}
            <div className="calendar-start-bar">
              <div className="calendar-start-info">
                <Flag size={13} className="calendar-start-icon" aria-hidden="true" />
                <span>
                  내 1일차 시작일: <strong>{formatDateKorean(startDateStr)}</strong>
                  {todayDayNumber >= 1 && (
                    <span className="calendar-start-today-tag">
                      오늘 {todayDayNumber}일차
                    </span>
                  )}
                </span>
              </div>
              <button
                type="button"
                className="calendar-start-adjust-btn"
                onClick={() => {
                  setEditStartDateInput(startDateStr);
                  setIsAdjustingStart((prev) => !prev);
                }}
                aria-expanded={isAdjustingStart}
                title="1일차 시작일 설정 변경"
              >
                <SlidersHorizontal size={12} aria-hidden="true" />
                <span>{isAdjustingStart ? "닫기" : "시작일 변경"}</span>
              </button>
            </div>

            {/* Inline Start Date Adjuster */}
            {isAdjustingStart && (
              <div className="calendar-start-popover" role="region" aria-label="학습 시작일 변경">
                <div className="calendar-start-popover-desc">
                  1일차로 지정할 시작일을 선택하세요. 캘린더의 일차가 해당 날짜를 기준으로 정렬됩니다.
                </div>
                <div className="calendar-start-popover-row">
                  <input
                    type="date"
                    className="calendar-date-input"
                    value={editStartDateInput}
                    max={todayStr}
                    onChange={(e) => setEditStartDateInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="calendar-date-apply-btn"
                    onClick={() => handleApplyStartDate(editStartDateInput)}
                  >
                    적용
                  </button>
                </div>
                <div className="calendar-start-presets">
                  <button
                    type="button"
                    className="calendar-preset-btn"
                    onClick={() => handleApplyStartDate(todayStr)}
                  >
                    오늘을 1일차로
                  </button>
                  {userCreatedAt && (
                    <button
                      type="button"
                      className="calendar-preset-btn"
                      onClick={() => handleApplyStartDate(userCreatedAt.slice(0, 10))}
                    >
                      가입일({userCreatedAt.slice(5, 10)})로
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Calendar Table Grid */}
            <div className="calendar-grid" role="grid" aria-label={`${calYear}년 ${calMonth}월 달력`}>
              <div className="calendar-weekdays-row" role="row">
                {WEEKDAY_NAMES.map((name, idx) => (
                  <span
                    key={name}
                    className={`calendar-weekday-cell${idx === 0 ? " is-sun" : idx === 6 ? " is-sat" : ""}`}
                    role="columnheader"
                    aria-label={name}
                  >
                    {name}
                  </span>
                ))}
              </div>

              <div className="calendar-days-matrix">
                {calendarCells.map((cell, idx) => {
                  const isValidCurriculumDay = cell.curriculumDay >= 1 && cell.curriculumDay <= 365;
                  const isPreStart = cell.curriculumDay < 1;
                  const isPostMax = cell.curriculumDay > 365;

                  let cellClass = "calendar-day-cell";
                  if (!cell.isCurrentMonth) cellClass += " is-other-month";
                  if (cell.isSelected) cellClass += " is-selected";
                  if (cell.isToday) cellClass += " is-today";
                  if (cell.status === "completed") cellClass += " is-completed";
                  else if (cell.status === "partial") cellClass += " is-partial";

                  return (
                    <button
                      type="button"
                      key={`${cell.dateStr}-${idx}`}
                      className={cellClass}
                      onClick={() => {
                        if (isValidCurriculumDay) {
                          onPickDay(cell.curriculumDay);
                        } else if (isPreStart) {
                          if (window.confirm(`${cell.dateStr}을 학습 1일차 시작일로 변경하시겠습니까?`)) {
                            handleApplyStartDate(cell.dateStr);
                          }
                        }
                      }}
                      disabled={!cell.isCurrentMonth && !isValidCurriculumDay}
                      title={
                        isValidCurriculumDay
                          ? `${cell.dateStr} · ${cell.curriculumDay}일차${cell.status === "completed" ? " (완료)" : cell.status === "partial" ? " (풀이 중)" : ""}`
                          : isPreStart
                            ? `${cell.dateStr} · 학습 시작 전`
                            : `${cell.dateStr} · 365일 완주 후`
                      }
                      aria-label={`${cell.dateStr}, ${isValidCurriculumDay ? `${cell.curriculumDay}일차` : "미지정"}${cell.status === "completed" ? ", 완료" : ""}`}
                    >
                      <div className="cal-day-top">
                        <span className="cal-date-number">{cell.dayOfMonth}</span>
                        {cell.isToday && <span className="cal-today-dot">오늘</span>}
                      </div>

                      <div className="cal-day-bottom">
                        {isValidCurriculumDay ? (
                          <span className={`cal-curriculum-badge${cell.status === "completed" ? " is-done" : ""}`}>
                            {cell.status === "completed" && (
                              <Check size={9} strokeWidth={3} className="cal-badge-check" aria-hidden="true" />
                            )}
                            {cell.curriculumDay}일
                          </span>
                        ) : isPreStart ? (
                          <span className="cal-curriculum-badge is-pre">전</span>
                        ) : (
                          <span className="cal-curriculum-badge is-post">완</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          /* Range Tabs & Grid Mode */
          <div className="range-view-container">
            <div className="day-range-tabs" role="tablist" aria-label="일차 구간 선택">
              {DAY_RANGES.map(([start, end], idx) => {
                let rangeSolved = 0;
                if (dayProgress?.days) {
                  for (let d = start; d <= end; d += 1) {
                    const entry = dayProgress.days[d];
                    if (entry && (entry.completed || entry.answeredCount > 0)) {
                      rangeSolved += 1;
                    }
                  }
                }
                return (
                  <button
                    type="button"
                    key={`${start}-${end}`}
                    role="tab"
                    aria-selected={dayRangeIndex === idx}
                    className={`day-range-tab${dayRangeIndex === idx ? " active" : ""}`}
                    onClick={() => setDayRangeIndex(idx)}
                  >
                    <span>{start}~{end}일</span>
                    {rangeSolved > 0 && (
                      <span className="day-range-count" aria-label={`푼 날 ${rangeSolved}일`}>
                        {rangeSolved}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="day-picker-grid">
              {Array.from({ length: rangeEnd - rangeStart + 1 }, (_, i) => rangeStart + i).map((dayNumber) => {
                const isSelected = dayNumber === currentDay;
                const isTodayDay = dayNumber === todayDayNumber;
                const info = dayProgress?.days[dayNumber];
                const isCompleted = Boolean(info?.completed);
                const isPartial = Boolean(info && !info.completed && info.answeredCount > 0);
                const dayDate = getDateFromCurriculumDay(startDateStr, dayNumber);
                const dateShort = dayDate.slice(5).replace("-", "/");

                const statusLabel = isCompleted
                  ? `완료 (${info?.answeredCount ?? 0}/${info?.totalCount ?? 5}${typeof info?.scoreRate === "number" ? `, ${info.scoreRate}%` : ""})`
                  : isPartial
                    ? `풀이 중 (${info?.answeredCount ?? 0}/${info?.totalCount ?? 5})`
                    : "";

                return (
                  <button
                    type="button"
                    key={dayNumber}
                    className={[
                      "day-grid-btn",
                      isSelected ? "is-active" : "",
                      isCompleted && !isSelected ? "is-completed" : "",
                      isPartial && !isSelected ? "is-partial" : "",
                      isTodayDay && !isSelected && !isCompleted && !isPartial ? "is-today" : "",
                    ].filter(Boolean).join(" ")}
                    onClick={() => onPickDay(dayNumber)}
                    title={statusLabel ? `${dayNumber}일 (${dateShort}) · ${statusLabel}` : `${dayNumber}일 (${dateShort})`}
                    aria-label={statusLabel ? `${dayNumber}일, ${statusLabel}` : `${dayNumber}일`}
                  >
                    <span className="day-grid-main">{dayNumber}일</span>
                    <span className="day-grid-subdate">{dateShort}</span>
                    {isCompleted && (
                      <Check size={10} strokeWidth={3} className="day-grid-mark" aria-hidden="true" />
                    )}
                    {isPartial && <span className="day-grid-dot" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
}
