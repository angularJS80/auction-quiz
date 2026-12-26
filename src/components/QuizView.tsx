import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileText,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  X,
} from "lucide-react";
import type { QuizQuestion, QuizSolveMode } from "../types";
import { apiRequest, type DayProgressItem } from "../api";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { GlossaryLoupe } from "./GlossaryLoupe";

const DAY_RANGES: ReadonlyArray<readonly [number, number]> = [
  [1, 60],
  [61, 120],
  [121, 180],
  [181, 240],
  [241, 300],
  [301, 365],
];

type QuizViewProps = {
  day: number;
  category: "essential" | "anyone" | "wrong" | "favorites";
  solveMode?: QuizSolveMode;
  loading: boolean;
  submitting: boolean;
  questions: QuizQuestion[];
  selectedIndexes: Record<string, number>;
  favoriteIds: string[];
  wrongCount: number;
  wrongAddedCount?: number;
  isAdmin: boolean;
  emptyMessage?: string;
  onDayChange: (day: number) => void;
  onOpenWrongNotes: () => void;
  onToggleFavorite: (question: QuizQuestion) => void;
  onSelectOption: (question: QuizQuestion, index: number) => void;
  onSubmit: () => void;
  accessToken?: string;
  onOpenComments: (question: QuizQuestion) => void;
  onSwitchCategory: (category: "essential" | "anyone") => void;
  onOpenCreate?: () => void;
  resetSignal?: number;
  focusQuestionId?: string | null;
  focusQuestionSignal?: number;
  dayProgress?: {
    days: Record<number, DayProgressItem>;
    solvedDayCount: number;
    completedDayCount: number;
  };
  onOpenDayPicker?: () => void;
  adBusy?: boolean;
  onNextDayWithAd?: (proceed: () => void) => void;
};

export function QuizView({
  day,
  category,
  solveMode = "normal",
  loading,
  submitting,
  questions,
  selectedIndexes,
  favoriteIds,
  wrongCount,
  wrongAddedCount = 0,
  isAdmin,
  emptyMessage,
  onDayChange,
  onOpenWrongNotes,
  onToggleFavorite,
  onSelectOption,
  onSubmit,
  accessToken,
  onOpenComments,
  onSwitchCategory,
  onOpenCreate,
  resetSignal,
  focusQuestionId,
  focusQuestionSignal = 0,
  dayProgress,
  onOpenDayPicker,
  adBusy = false,
  onNextDayWithAd,
}: QuizViewProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [validationMsg, setValidationMsg] = useState("");
  const [dayPickerOpen, setDayPickerOpen] = useState(false);
  const [dayRangeIndex, setDayRangeIndex] = useState(() => Math.min(DAY_RANGES.length - 1, Math.floor((day - 1) / 60)));
  const [studyInfoMap, setStudyInfoMap] = useState<Record<string, string>>({});
  const [studyLoadingId, setStudyLoadingId] = useState<string | null>(null);
  const [studyErrorMap, setStudyErrorMap] = useState<Record<string, string>>({});
  const handledFocusSignalRef = useRef(0);

  useEffect(() => {
    setCurrentIndex(0);
    setFlipped(false);
    setValidationMsg("");
  }, [day, category, questions.length, resetSignal]);

  useEffect(() => {
    if (!focusQuestionId || !focusQuestionSignal || !questions.length) return;
    if (handledFocusSignalRef.current === focusQuestionSignal) return;
    const idx = questions.findIndex((q) => String(q.id) === String(focusQuestionId));
    if (idx >= 0) {
      handledFocusSignalRef.current = focusQuestionSignal;
      setCurrentIndex(idx);
      setFlipped(false);
      setValidationMsg("");
    }
  }, [focusQuestionId, focusQuestionSignal, questions]);

  useEffect(() => {
    if (!dayPickerOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setDayPickerOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dayPickerOpen]);

  useBackAction(90, dayPickerOpen && category === "essential", () => {
    setDayPickerOpen(false);
    return true;
  });

  useBackAction(60, flipped && Boolean(questions.length), () => {
    setFlipped(false);
    return true;
  });

  const safeIndex = questions.length > 0 ? Math.min(currentIndex, questions.length - 1) : 0;
  const question = questions[safeIndex];
  const isToday = day === 1;

  const submittedQuestions = questions.filter((q) => q.isSubmitted);
  const hasSubmitted = submittedQuestions.length > 0;
  const allSubmitted = questions.length > 0 && submittedQuestions.length === questions.length;
  const correctCount = submittedQuestions.filter((q) => q.submissionIsCorrect).length;
  const wrongSubmittedCount = submittedQuestions.length - correctCount;
  const answeredTotal = questions.filter(
    (q) => q.isSubmitted || selectedIndexes[q.id] !== undefined,
  ).length;
  const progressPct = questions.length > 0 ? Math.round(((safeIndex + 1) / questions.length) * 100) : 0;

  async function ensureStudyInfo(target: QuizQuestion, force = false) {
    const existing = studyInfoMap[target.id] ?? target.studyInfo ?? "";
    if (existing && !force) return;
    setStudyLoadingId(target.id);
    setStudyErrorMap((prev) => ({ ...prev, [target.id]: "" }));
    try {
      const data = await apiRequest<{ studyInfo?: string }>(
        `/api/questions/${encodeURIComponent(target.id)}/study-info`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({ force }),
        },
      );
      if (!data.studyInfo) throw new Error("생성된 학습 정보가 없습니다.");
      setStudyInfoMap((prev) => ({ ...prev, [target.id]: data.studyInfo || "" }));
    } catch (caught) {
      setStudyErrorMap((prev) => ({
        ...prev,
        [target.id]: caught instanceof Error ? caught.message : "학습 정보를 불러오지 못했습니다.",
      }));
    } finally {
      setStudyLoadingId(null);
    }
  }

  function toggleStudyFlip() {
    if (!question) return;
    const nextFlipped = !flipped;
    setFlipped(nextFlipped);
    if (nextFlipped) {
      void ensureStudyInfo(question, false);
    }
  }

  const nextDay = day < 365 ? day + 1 : 1;

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function blurActiveElement() {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  }

  function goToNextDay() {
    if (adBusy) return;
    blurActiveElement();
    const proceed = () => {
      setFlipped(false);
      setCurrentIndex(0);
      onDayChange(nextDay);
      scrollToTop();
    };
    if (onNextDayWithAd) {
      onNextDayWithAd(proceed);
    } else {
      proceed();
    }
  }

  function handleNextQuestion(bypassValidation = false) {
    if (!bypassValidation && !isCurrentAnswered) {
      setFlipped(false);
      setValidationMsg("보기를 선택한 뒤 다음 문제로 이동해 주세요.");
      return;
    }
    blurActiveElement();
    setFlipped(false);
    setValidationMsg("");
    setCurrentIndex((prev) => Math.min(questions.length - 1, prev + 1));
    scrollToTop();
  }

  function handleSubmitQuiz() {
    const firstUnansweredIndex = questions.findIndex(
      (q) => !q.isSubmitted && selectedIndexes[q.id] === undefined,
    );
    if (firstUnansweredIndex >= 0) {
      setFlipped(false);
      if (firstUnansweredIndex !== safeIndex) {
        setCurrentIndex(firstUnansweredIndex);
        setValidationMsg(`${firstUnansweredIndex + 1}번 문제의 보기를 선택한 뒤 제출해 주세요.`);
        scrollToTop();
      } else {
        setValidationMsg("보기를 선택한 뒤 답안을 제출해 주세요.");
      }
      return;
    }
    setValidationMsg("");
    onSubmit();
    scrollToTop();
  }

  function openDayPicker() {
    setDayRangeIndex(Math.min(DAY_RANGES.length - 1, Math.floor((day - 1) / 60)));
    setDayPickerOpen(true);
    onOpenDayPicker?.();
  }

  function pickDay(nextDayNumber: number) {
    setDayPickerOpen(false);
    if (nextDayNumber !== day) {
      onDayChange(nextDayNumber);
      scrollToTop();
    }
  }

  const currentDayInfo = dayProgress?.days[day];
  const isCurrentDayCompleted = Boolean(currentDayInfo?.completed);
  const solvedDayCount = dayProgress?.solvedDayCount ?? 0;
  const completedDayCount = dayProgress?.completedDayCount ?? 0;

  const daySelectControl = category === "essential" && (
    <button
      type="button"
      className={`day-select-wrap day-select-trigger${isToday ? " is-today" : ""}${isCurrentDayCompleted ? " is-completed" : ""}`}
      onClick={openDayPicker}
      title={
        isCurrentDayCompleted
          ? `${day}일 · 풀이 완료`
          : isToday
            ? `시작 1일차 (오늘) · ${day}일`
            : `${day}일 선택`
      }
      aria-label={`일차 선택 (${day}일${isCurrentDayCompleted ? ", 완료" : ""})`}
      aria-haspopup="dialog"
      aria-expanded={dayPickerOpen}
    >
      <Calendar size={12} className="day-select-icon" aria-hidden="true" />
      <span className="day-select-value">{day}일</span>
      {isCurrentDayCompleted && (
        <Check size={11} strokeWidth={3} className="day-select-check" aria-hidden="true" />
      )}
      <ChevronDown size={11} className="day-select-chevron" aria-hidden="true" />
    </button>
  );

  const [rangeStart, rangeEnd] = DAY_RANGES[dayRangeIndex] ?? DAY_RANGES[0];
  const dayPickerModal = dayPickerOpen && category === "essential" && createPortal(
    <div
      className="modal-backdrop-react"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setDayPickerOpen(false);
      }}
    >
      <section className="day-picker-modal modal-card-react" role="dialog" aria-modal="true" aria-label="일차 선택">
        <div className="modal-card-header day-picker-header">
          <div className="day-picker-title-group">
            <Calendar size={16} className="day-picker-title-icon" aria-hidden="true" />
            <h2>일차 선택</h2>
            <span className="day-picker-current-badge">{day}일</span>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={() => setDayPickerOpen(false)}
            aria-label="닫기"
          >
            <X size={16} />
          </button>
        </div>

        <div className="day-picker-summary">
          <span className="day-picker-summary-count">
            푼 날 <strong>{solvedDayCount}</strong>일
            {completedDayCount > 0 ? ` · 완료 ${completedDayCount}일` : ""}
          </span>
          <div className="day-picker-legend" aria-hidden="true">
            <span className="day-legend-item">
              <Check size={10} strokeWidth={3} className="day-legend-check" />
              <span>완료</span>
            </span>
            <span className="day-legend-item">
              <span className="day-legend-dot is-partial" />
              <span>풀이 중</span>
            </span>
          </div>
        </div>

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
            const isSelected = dayNumber === day;
            const isFirstDay = dayNumber === 1;
            const info = dayProgress?.days[dayNumber];
            const isCompleted = Boolean(info?.completed);
            const isPartial = Boolean(info && !info.completed && info.answeredCount > 0);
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
                  isFirstDay && !isSelected && !isCompleted && !isPartial ? "is-today" : "",
                ].filter(Boolean).join(" ")}
                onClick={() => pickDay(dayNumber)}
                title={statusLabel ? `${dayNumber}일 · ${statusLabel}` : `${dayNumber}일`}
                aria-label={statusLabel ? `${dayNumber}일, ${statusLabel}` : `${dayNumber}일`}
              >
                <span>{dayNumber}일</span>
                {isCompleted && (
                  <Check size={10} strokeWidth={3} className="day-grid-mark" aria-hidden="true" />
                )}
                {isPartial && <span className="day-grid-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </section>
    </div>,
    document.body,
  );

  if (loading) {
    return (
      <section className="q-card loading-card">
        <LoaderCircle className="spin" size={26} />
        <p>{category === "essential" ? `${day}일` : "문항을"} 불러오는 중...</p>
      </section>
    );
  }

  if (!question) {
    return (
      <>
        <section className="q-card empty-card">
          <div className="q-card-meta-row">
            {daySelectControl}
            <button
              type="button"
              className={`wrong-note-trigger-btn${wrongCount > 0 ? " has-items" : ""}`}
              onClick={onOpenWrongNotes}
            >
              <FileText size={13} aria-hidden="true" />
              <span>오답</span>
              <span className="wrong-note-count-badge">{wrongCount}</span>
            </button>
          </div>
          <p className="empty-card-msg">
            {emptyMessage ||
              (category === "favorites"
                ? "아직 관심 문제로 체크한 문항이 없습니다."
                : category === "wrong"
                  ? "오답노트에 저장된 문항이 없습니다."
                  : "표시할 문제가 없습니다.")}
          </p>
          {category === "favorites" || category === "wrong" ? (
            <button type="button" className="btn-primary" onClick={() => onSwitchCategory("essential")}>
              필수 문제 풀기
            </button>
          ) : category === "anyone" ? (
            <button type="button" className="btn-primary" onClick={() => onOpenCreate?.()}>
              <Plus size={15} aria-hidden="true" />
              <span>첫 누구나 문제 등록하기</span>
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={goToNextDay} disabled={adBusy}>
              {adBusy ? <LoaderCircle className="spin" size={15} aria-hidden="true" /> : null}
              <span>{adBusy ? "문제 조회 중..." : `다음 일차 (${nextDay}일) →`}</span>
            </button>
          )}
        </section>
        {dayPickerModal}
      </>
    );
  }

  const submittedIndex = question.selectedOptionIndex;
  const chosenIndex = question.isSubmitted
    ? (typeof submittedIndex === "number" ? submittedIndex : -1)
    : selectedIndexes[question.id];
  const correctIndex = question.answer;
  const isFav = favoriteIds.includes(question.id);
  const currentStudyInfo = studyInfoMap[question.id] ?? question.studyInfo ?? "";
  const currentStudyLoading = studyLoadingId === question.id;
  const currentStudyError = studyErrorMap[question.id] || "";
  const isLast = safeIndex === questions.length - 1;
  const hasPendingUnsubmitted = questions.some((q) => !q.isSubmitted);

  const isCurrentAnswered = question.isSubmitted || selectedIndexes[question.id] !== undefined;
  const categoryMetaLabel = category === "favorites" || category === "wrong"
    ? (question.categoryLabel || (question.category === "anyone" ? "누구나 문제" : "필수 문제"))
    : "";
  const frontMetaParts = [
    question.no ? `문제 ${question.no}` : "",
    categoryMetaLabel,
    question.level ? `난이도 ${question.level}` : "",
    `진행률 ${progressPct}%`,
  ].filter(Boolean);
  const backMetaParts = [
    question.no ? `문제 ${question.no}` : "",
    categoryMetaLabel,
    question.level ? `난이도 ${question.level}` : "",
  ].filter(Boolean);

  const submittedRate = submittedQuestions.length > 0
    ? Math.round((correctCount / submittedQuestions.length) * 100)
    : 0;

  return (
    <div className="quiz-stack">
      {hasSubmitted && (
        <section className="grade-summary-card" aria-label="채점 요약">
          <div className="grade-summary-top">
            <strong className="grade-summary-title">
              채점 결과 <span className="accent-num">{correctCount} / {submittedQuestions.length}</span>{" "}
              <span className="grade-summary-rate">({submittedRate}%)</span>
            </strong>
            <span className="grade-summary-hint">
              {wrongSubmittedCount > 0 ? "번호 클릭 시 해설" : "모든 문항 정답"}
            </span>
          </div>
          <div className="grade-chip-row">
            {questions.map((q, idx) => {
              const isCurrent = idx === safeIndex;
              const statusClass = !q.isSubmitted
                ? "is-pending"
                : q.submissionIsCorrect
                  ? "is-ok"
                  : "is-bad";
              const mark = !q.isSubmitted ? "-" : q.submissionIsCorrect ? "O" : "X";
              return (
                <button
                  type="button"
                  key={q.id}
                  className={`grade-chip ${statusClass}${isCurrent ? " is-active" : ""}`}
                  onClick={() => {
                    setFlipped(false);
                    setValidationMsg("");
                    setCurrentIndex(idx);
                  }}
                >
                  <span>{idx + 1}</span>
                  <span>{mark}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className={`study-flip-wrap${flipped ? " is-flipped" : ""}`}>
        <div className="study-flip-inner">
          <article className="q-card study-face study-face-front" aria-hidden={flipped}>
            <div className="q-card-meta-row">
              {daySelectControl}
              <button
                type="button"
                className={`meta-action-btn study-btn${flipped ? " active" : ""}`}
                onClick={toggleStudyFlip}
                title="학습 정보 보기"
              >
                <Pencil size={13} aria-hidden="true" />
                <span>학습</span>
              </button>
              <button
                type="button"
                className={`wrong-note-trigger-btn${wrongCount > 0 || wrongAddedCount > 0 ? " has-items" : ""}`}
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
                <FileText size={13} aria-hidden="true" />
                <span>오답</span>
                <span className="wrong-note-count-badge">{wrongCount}</span>
                {wrongAddedCount > 0 && (
                  <span className="wrong-added-badge" aria-hidden="true">
                    +{wrongAddedCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                className={`meta-action-btn fav-btn${isFav ? " active" : ""}`}
                onClick={() => onToggleFavorite(question)}
                title="관심 문제"
              >
                <Star size={13} fill={isFav ? "currentColor" : "none"} aria-hidden="true" />
                <span>관심</span>
                <span className="meta-num">{favoriteIds.length}</span>
              </button>
              <button
                type="button"
                className={`meta-action-btn comment-btn${question.isComment ? " has-comments" : ""}`}
                onClick={() => onOpenComments(question)}
                title={question.isComment ? "의견 있음 · 보기" : "의견 보기"}
                aria-label={question.isComment ? "의견 있음, 의견 보기" : "의견 보기"}
              >
                <MessageSquare
                  size={13}
                  fill={question.isComment ? "currentColor" : "none"}
                  aria-hidden="true"
                />
                <span>의견</span>
                {question.isComment && <span className="comment-presence-dot" aria-hidden="true" />}
              </button>
            </div>

            <div className="q-progress-track" aria-hidden="true">
              <div className="q-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>

            <div className="q-meta-line">
              <span className="q-meta-info">
                {frontMetaParts.map((part, idx) => (
                  <span key={`${part}-${idx}`}>
                    {idx > 0 ? " / " : ""}
                    {idx === 0 && question.no ? <span className="q-meta-strong">{part}</span> : part}
                  </span>
                ))}
              </span>
              <span className="q-meta-count">
                [<span className="accent-num">{safeIndex + 1}</span>/{questions.length}]
              </span>
            </div>

            {(question.topic || solveMode !== "normal") && (
              <div className="q-meta-subline">
                {question.topic && (
                  <span className="topic-badge" data-glossary-text="true">🏠 {question.topic}</span>
                )}
                {solveMode === "review" && (
                  <span
                    className="solve-mode-badge is-review"
                    title="이미 푼 문항을 복습하면 정답 1문항당 +2P가 적립됩니다 (문항당 일 1회 · 일 최대 20회)"
                  >
                    복습 모드 · 정답 +2P
                  </span>
                )}
                {solveMode === "retry" && (
                  <span
                    className="solve-mode-badge is-retry"
                    title="다시풀기 모드에서는 점수 중복 제한으로 0P가 적용됩니다"
                  >
                    다시풀기 · 0P
                  </span>
                )}
              </div>
            )}

            <h2 className="q-text" data-glossary-text="true">{question.q}</h2>

            <div className="options-list">
              {question.options.map((option, optionIndex) => {
                const isChosen = chosenIndex === optionIndex;
                const isCorrect = question.isSubmitted && correctIndex === optionIndex;
                const isWrongChoice = question.isSubmitted && isChosen && correctIndex !== optionIndex;
                const showQuickAction = isChosen && !question.isSubmitted && (!isLast || hasPendingUnsubmitted);
                return (
                  <div
                    key={`${question.id}-${optionIndex}`}
                    className={`opt-row${showQuickAction ? " has-quick-next" : ""}`}
                  >
                    <button
                      type="button"
                      className={[
                        "opt-btn",
                        isChosen && !question.isSubmitted ? "chosen" : "",
                        isCorrect ? "correct" : "",
                        isWrongChoice ? "wrong" : "",
                      ].filter(Boolean).join(" ")}
                      onClick={() => {
                        setValidationMsg("");
                        onSelectOption(question, optionIndex);
                      }}
                      disabled={question.isSubmitted}
                    >
                      <span className="opt-idx">{optionIndex + 1}</span>
                      <span className="opt-label" data-glossary-text="true">{option}</span>
                      {isCorrect && <CheckCircle2 className="opt-ok-icon" size={16} />}
                    </button>
                    {!question.isSubmitted && (
                      <div className="opt-quick-next-wrap" aria-hidden={!showQuickAction}>
                        <button
                          type="button"
                          className="opt-quick-next-btn"
                          tabIndex={showQuickAction ? 0 : -1}
                          disabled={submitting && isLast}
                          onClick={() => {
                            if (!isLast) {
                              handleNextQuestion(true);
                            } else {
                              handleSubmitQuiz();
                            }
                          }}
                          aria-label={!isLast ? "다음 문제로 바로 이동" : "답안 제출"}
                        >
                          {!isLast ? (
                            <>
                              <span>다음</span>
                              <ChevronRight size={15} strokeWidth={2.5} aria-hidden="true" />
                            </>
                          ) : submitting ? (
                            <LoaderCircle className="spin" size={15} aria-hidden="true" />
                          ) : (
                            <>
                              <span>제출</span>
                              <Check size={15} strokeWidth={2.5} aria-hidden="true" />
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {validationMsg && (
              <div className="quiz-validation-banner" role="alert">
                <CircleAlert size={15} aria-hidden="true" />
                <span>{validationMsg}</span>
              </div>
            )}

            {question.isSubmitted && (
              <div className={`answer-review-box${question.submissionIsCorrect ? " is-ok" : " is-bad"}`}>
                <div className="answer-review-head">
                  <strong>{question.submissionIsCorrect ? "정답입니다!" : "오답입니다"}</strong>
                  {typeof correctIndex === "number" && (
                    <span>정답: {correctIndex + 1}번</span>
                  )}
                </div>
                {question.explain ? (
                  <p className="answer-review-explain" data-glossary-text="true">{question.explain}</p>
                ) : typeof correctIndex === "number" ? (
                  <p className="answer-review-text" data-glossary-text="true">{question.options[correctIndex]}</p>
                ) : null}
              </div>
            )}
          </article>

          <article className="q-card study-face study-face-back" aria-hidden={!flipped}>
            <div className="study-back-header">
              <span className="study-back-badge">
                <Pencil size={13} aria-hidden="true" />
                <span>학습 정보</span>
              </span>
              {backMetaParts.length > 0 && (
                <span className="study-back-meta">{backMetaParts.join(" / ")}</span>
              )}
            </div>

            {question.topic && (
              <div className="study-back-topic">{question.topic}</div>
            )}

            <div className="study-back-q-ref">
              <span className="study-back-q-ref-label">관련 문제</span>
              <span data-glossary-text="true">{question.q}</span>
            </div>

            <div className="study-info-box">
              {currentStudyLoading ? (
                <div className="study-loading-wrap">
                  <LoaderCircle className="spin study-spinner-icon" size={18} aria-hidden="true" />
                  <div className="study-loading-copy">
                    <span className="study-loading-title">AI가 핵심 학습 정보를 만들고 있습니다...</span>
                    <span className="study-loading-sub">생성된 학습 정보는 DB에 저장되어 다음부터 바로 표시됩니다.</span>
                  </div>
                </div>
              ) : (
                <>
                  <div className="study-info-label">
                    <span className="study-info-label-main">💡 핵심 법리 · 학습 포인트</span>
                    {currentStudyInfo && isAdmin && (
                      <button
                        type="button"
                        className="study-regen-btn"
                        disabled={currentStudyLoading}
                        onClick={() => void ensureStudyInfo(question, true)}
                        title="AI로 학습 정보 다시 생성"
                      >
                        ↻ AI 재생성
                      </button>
                    )}
                  </div>
                  {currentStudyError ? (
                    <div className="study-error-box">
                      <span>학습 정보를 불러오지 못했습니다: {currentStudyError}</span>
                      <button
                        type="button"
                        className="study-retry-btn"
                        onClick={() => void ensureStudyInfo(question, false)}
                      >
                        ↻ 다시 요청
                      </button>
                    </div>
                  ) : null}
                  {currentStudyInfo ? (
                    <p className="study-info-text" data-glossary-text="true">{currentStudyInfo}</p>
                  ) : !currentStudyError ? (
                    <div className="study-empty-action">
                      <p className="study-info-empty">등록된 학습 정보가 없습니다.</p>
                      <button
                        type="button"
                        className="study-regen-btn"
                        onClick={() => void ensureStudyInfo(question, false)}
                      >
                        AI 학습정보 생성
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </div>

            <div className="study-back-footer">
              <button type="button" className="btn-primary study-back-quiz-btn" onClick={() => setFlipped(false)}>
                <RotateCcw size={15} aria-hidden="true" />
                <span>퀴즈로 돌아가기</span>
              </button>
            </div>
          </article>
        </div>
      </div>

      <footer className="quiz-nav-footer">
        <button
          type="button"
          className="nav-prev-btn"
          disabled={safeIndex === 0}
          onClick={() => {
            blurActiveElement();
            setFlipped(false);
            setValidationMsg("");
            setCurrentIndex((prev) => Math.max(0, prev - 1));
            scrollToTop();
          }}
        >
          <ChevronLeft size={16} aria-hidden="true" />
          <span>이전 문제</span>
        </button>

        {!isLast ? (
          <button
            type="button"
            className="nav-next-btn"
            onClick={() => handleNextQuestion(false)}
          >
            <span>다음 문제</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        ) : hasPendingUnsubmitted ? (
          <button
            type="button"
            className="nav-next-btn"
            disabled={submitting}
            onClick={handleSubmitQuiz}
          >
            {submitting ? <LoaderCircle className="spin" size={16} /> : null}
            <span>
              {solveMode === "review"
                ? `복습 제출 (${answeredTotal}/${questions.length})`
                : solveMode === "retry"
                  ? `다시풀기 제출 (${answeredTotal}/${questions.length})`
                  : `답안 제출 (${answeredTotal}/${questions.length})`}
            </span>
          </button>
        ) : category === "favorites" || category === "wrong" ? (
          <button
            type="button"
            className="nav-next-btn"
            disabled={questions.length <= 1}
            onClick={() => {
              setFlipped(false);
              setCurrentIndex(0);
              scrollToTop();
            }}
          >
            {questions.length > 1 ? <RotateCcw size={15} aria-hidden="true" /> : null}
            <span>{questions.length > 1 ? "처음으로" : "채점 완료"}</span>
          </button>
        ) : (
          <button type="button" className="nav-next-btn" onClick={goToNextDay} disabled={adBusy}>
            {adBusy ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : null}
            <span>{adBusy ? "문제 조회 중..." : `다음 일차 (${nextDay}일)`}</span>
            {!adBusy && <ChevronRight size={16} aria-hidden="true" />}
          </button>
        )}
      </footer>
      {dayPickerModal}
      <GlossaryLoupe
        context={`${question.topic ? `[${question.topic}] ` : ""}${question.q}`}
        enabled={!loading && !dayPickerOpen && Boolean(question)}
      />
    </div>
  );
}
