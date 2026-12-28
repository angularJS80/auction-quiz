import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Layers, Play, X } from "lucide-react";
import type { DayProgressItem } from "../api";

const ROUND_CHUNK_SIZE = 60;

type PracticeRoundModalProps = {
  isOpen: boolean;
  currentRound: number;
  totalRounds: number;
  progress?: {
    days: Record<number, DayProgressItem>;
    solvedDayCount: number;
    completedDayCount: number;
  };
  onClose: () => void;
  onPickRound: (roundNumber: number) => void;
};

export function PracticeRoundModal({
  isOpen,
  currentRound,
  totalRounds,
  progress,
  onClose,
  onPickRound,
}: PracticeRoundModalProps) {
  const safeTotal = Math.max(1, Math.min(365, Math.floor(totalRounds) || 1));

  const ranges = useMemo(() => {
    const list: Array<[number, number]> = [];
    for (let start = 1; start <= safeTotal; start += ROUND_CHUNK_SIZE) {
      list.push([start, Math.min(safeTotal, start + ROUND_CHUNK_SIZE - 1)]);
    }
    return list;
  }, [safeTotal]);

  const [rangeIndex, setRangeIndex] = useState(() =>
    Math.min(Math.max(0, ranges.length - 1), Math.floor((Math.max(1, currentRound) - 1) / ROUND_CHUNK_SIZE)),
  );

  useEffect(() => {
    if (!isOpen) return;
    const nextIdx = Math.min(
      Math.max(0, ranges.length - 1),
      Math.floor((Math.max(1, currentRound) - 1) / ROUND_CHUNK_SIZE),
    );
    setRangeIndex(nextIdx);
  }, [isOpen, currentRound, ranges.length]);

  const nextUnsolvedRound = useMemo(() => {
    const map = progress?.days;
    for (let r = 1; r <= safeTotal; r += 1) {
      const entry = map?.[r];
      if (!entry || !entry.completed) return r;
    }
    return null;
  }, [progress?.days, safeTotal]);

  if (!isOpen) return null;

  const [rangeStart, rangeEnd] = ranges[rangeIndex] ?? ranges[0] ?? [1, safeTotal];
  const solvedCount = progress?.solvedDayCount ?? 0;
  const completedCount = progress?.completedDayCount ?? 0;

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
        aria-label="연습 회차 선택"
      >
        <div className="modal-card-header day-picker-header">
          <div className="day-picker-title-group">
            <Layers size={17} className="day-picker-title-icon" aria-hidden="true" />
            <h2>연습 회차 선택</h2>
            <span className="day-picker-current-badge">
              {currentRound}회 / {safeTotal}회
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

        <div className="day-picker-summary-bar">
          <span className="day-picker-progress-text">
            완료 <strong>{completedCount}</strong>회
            {solvedCount > completedCount ? ` · 진행 ${solvedCount - completedCount}회` : ""}
            {` / 총 ${safeTotal}회`}
          </span>
          <div className="day-picker-legend" aria-hidden="true">
            <span className="legend-item"><i className="legend-dot is-completed" />완료</span>
            <span className="legend-item"><i className="legend-dot is-partial" />진행</span>
          </div>
        </div>

        <button
          type="button"
          className="practice-quick-next-btn"
          onClick={() => onPickRound(nextUnsolvedRound ?? 1)}
        >
          <Play size={13} fill="currentColor" aria-hidden="true" />
          <span>
            {nextUnsolvedRound !== null
              ? `안 푼 회차 바로 풀기 (${nextUnsolvedRound}회)`
              : "모든 회차 완료 · 1회부터 다시 풀기"}
          </span>
        </button>

        <div className="range-view-container">
          {ranges.length > 1 && (
            <div className="day-range-tabs" role="tablist" aria-label="회차 구간 선택">
              {ranges.map(([start, end], idx) => {
                let rangeSolved = 0;
                if (progress?.days) {
                  for (let r = start; r <= end; r += 1) {
                    const entry = progress.days[r];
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
                    aria-selected={rangeIndex === idx}
                    className={`day-range-tab${rangeIndex === idx ? " active" : ""}`}
                    onClick={() => setRangeIndex(idx)}
                  >
                    <span>{start}~{end}회</span>
                    {rangeSolved > 0 && (
                      <span className="day-range-count" aria-label={`푼 회차 ${rangeSolved}회`}>
                        {rangeSolved}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="day-picker-grid">
            {Array.from({ length: rangeEnd - rangeStart + 1 }, (_, i) => rangeStart + i).map((roundNumber) => {
              const isSelected = roundNumber === currentRound;
              const info = progress?.days[roundNumber];
              const isCompleted = Boolean(info?.completed);
              const isPartial = Boolean(info && !info.completed && info.answeredCount > 0);
              const subText = isCompleted
                ? (typeof info?.scoreRate === "number" ? `${info.scoreRate}%` : "완료")
                : isPartial
                  ? `${info?.answeredCount ?? 0}/${info?.totalCount ?? 5}`
                  : "";

              const statusLabel = isCompleted
                ? `완료 (${info?.answeredCount ?? 0}/${info?.totalCount ?? 5}${typeof info?.scoreRate === "number" ? `, ${info.scoreRate}%` : ""})`
                : isPartial
                  ? `풀이 중 (${info?.answeredCount ?? 0}/${info?.totalCount ?? 5})`
                  : "";

              return (
                <button
                  type="button"
                  key={roundNumber}
                  className={[
                    "day-grid-btn",
                    isSelected ? "is-active" : "",
                    isCompleted && !isSelected ? "is-completed" : "",
                    isPartial && !isSelected ? "is-partial" : "",
                  ].filter(Boolean).join(" ")}
                  onClick={() => onPickRound(roundNumber)}
                  title={statusLabel ? `${roundNumber}회 · ${statusLabel}` : `${roundNumber}회`}
                  aria-label={statusLabel ? `${roundNumber}회, ${statusLabel}` : `${roundNumber}회`}
                >
                  <span className="day-grid-main">{roundNumber}회</span>
                  {subText && <span className="day-grid-subdate">{subText}</span>}
                  {isCompleted && (
                    <Check size={10} strokeWidth={3} className="day-grid-mark" aria-hidden="true" />
                  )}
                  {isPartial && <span className="day-grid-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
