import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileText,
  Layers,
  LoaderCircle,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Scissors,
  Star,
  X,
} from "lucide-react";
import type { QuestionCategory, QuizCategory, QuizQuestion } from "../types";
import { apiRequest, type DayProgressItem } from "../api";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { GlossaryLoupe } from "./GlossaryLoupe";
import { DayPickerModal } from "./DayPickerModal";
import { PracticeRoundModal } from "./PracticeRoundModal";
import {
  formatDateKorean,
  getCurriculumDayFromDate,
  getDateFromCurriculumDay,
  getKstDateString,
  getStoredStartDate,
} from "../utils/dateUtils";

type QuizViewProps = {
  day: number;
  category: QuizCategory;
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
  onSwitchCategory: (category: QuestionCategory) => void;
  onOpenCreate?: () => void;
  resetSignal?: number;
  focusQuestionId?: string | null;
  focusQuestionSignal?: number;
  dayProgress?: {
    days: Record<number, DayProgressItem>;
    solvedDayCount: number;
    completedDayCount: number;
  };
  practiceProgress?: {
    days: Record<number, DayProgressItem>;
    solvedDayCount: number;
    completedDayCount: number;
  };
  practiceTotalRounds?: number;
  onOpenPracticePicker?: () => void;
  studyStartDate?: string | null;
  todayDayNumber?: number | null;
  kstTodayStr?: string;
  userKey?: string;
  onOpenDayPicker?: () => void;
  onUpdateStudyStartDate?: (nextStartDate: string) => Promise<string | void> | string | void;
  onServerStartDateSynced?: (startDate: string, todayDay?: number) => void;
  userCreatedAt?: string;
  adBusy?: boolean;
  onNextDayWithAd?: (proceed: () => void) => void;
  onPracticeWithAd?: (proceed: () => void) => void;
  onResetDay?: () => void;
};

export function QuizView({
  day,
  category,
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
  practiceProgress,
  practiceTotalRounds = 1,
  onOpenPracticePicker,
  studyStartDate: serverStudyStartDate,
  todayDayNumber: serverTodayDayNumber,
  kstTodayStr,
  userKey,
  onOpenDayPicker,
  onUpdateStudyStartDate,
  onServerStartDateSynced,
  userCreatedAt,
  adBusy = false,
  onNextDayWithAd,
  onPracticeWithAd,
  onResetDay,
}: QuizViewProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [validationMsg, setValidationMsg] = useState("");
  const [dayPickerOpen, setDayPickerOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [studyInfoMap, setStudyInfoMap] = useState<Record<string, string>>({});
  const [studyLoadingId, setStudyLoadingId] = useState<string | null>(null);
  const [studyErrorMap, setStudyErrorMap] = useState<Record<string, string>>({});
  const [eliminatedMap, setEliminatedMap] = useState<Record<string, number[]>>({});
  const handledFocusSignalRef = useRef(0);
  const questionTextRef = useRef<HTMLHeadingElement | null>(null);
  const [pinnedBarRect, setPinnedBarRect] = useState<{
    visible: boolean;
    top: number;
    left: number;
    width: number;
  }>({ visible: false, top: 0, left: 0, width: 0 });
  const [pinnedExpanded, setPinnedExpanded] = useState(false);
  const [idleHintActive, setIdleHintActive] = useState(false);
  const [idleTimerKey, setIdleTimerKey] = useState(0);

  const dismissIdleHintAndRestart = useCallback(() => {
    setIdleHintActive(false);
    setIdleTimerKey((prev) => prev + 1);
  }, []);

  useEffect(() => {
    setCurrentIndex(0);
    setFlipped(false);
    setValidationMsg("");
    setConfirmReset(false);
  }, [day, category, questions.length, resetSignal]);

  useEffect(() => {
    setEliminatedMap({});
  }, [day, category, resetSignal]);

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

  useBackAction(90, dayPickerOpen && (category === "essential" || category === "practice"), () => {
    setDayPickerOpen(false);
    return true;
  });

  useBackAction(60, flipped && Boolean(questions.length), () => {
    setFlipped(false);
    return true;
  });

  const safeIndex = questions.length > 0 ? Math.min(currentIndex, questions.length - 1) : 0;
  const question = questions[safeIndex];
  const isQuestionUnsolved = Boolean(question && !question.isSubmitted);
  const hasSelectedAnswer = Boolean(
    question && (question.isSubmitted || selectedIndexes[question.id] !== undefined),
  );

  useEffect(() => {
    setPinnedExpanded(false);
  }, [question?.id, flipped, isQuestionUnsolved, dayPickerOpen]);

  useEffect(() => {
    setIdleHintActive(false);
    if (!question || loading || flipped || dayPickerOpen || hasSelectedAnswer) {
      return;
    }
    const timer = window.setTimeout(() => {
      setIdleHintActive(true);
    }, 10000);
    return () => window.clearTimeout(timer);
  }, [question?.id, loading, flipped, dayPickerOpen, hasSelectedAnswer, idleTimerKey]);

  useEffect(() => {
    if (!idleHintActive) return;
    function handleUserInteract() {
      dismissIdleHintAndRestart();
    }
    window.addEventListener("pointerdown", handleUserInteract, { capture: true, passive: true });
    window.addEventListener("keydown", handleUserInteract, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", handleUserInteract, { capture: true });
      window.removeEventListener("keydown", handleUserInteract, { capture: true });
    };
  }, [idleHintActive, dismissIdleHintAndRestart]);

  useEffect(() => {
    if (!isQuestionUnsolved || loading || flipped || dayPickerOpen) {
      setPinnedBarRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    let rafId = 0;
    const measure = () => {
      rafId = 0;
      const qEl = questionTextRef.current;
      if (!qEl) {
        setPinnedBarRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const header = document.querySelector(".app-header") as HTMLElement | null;
      const headerRect = header?.getBoundingClientRect();
      const top = headerRect ? Math.max(0, Math.round(headerRect.bottom)) : 0;
      const left = headerRect ? Math.round(headerRect.left) : 0;
      const width = headerRect ? Math.round(headerRect.width) : window.innerWidth;
      const qRect = qEl.getBoundingClientRect();
      const visible = window.scrollY > 8 && qRect.bottom <= top + 4;
      setPinnedBarRect((prev) => {
        if (
          prev.visible === visible &&
          prev.top === top &&
          prev.left === left &&
          prev.width === width
        ) {
          return prev;
        }
        return { visible, top, left, width };
      });
    };

    const scheduleMeasure = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener("scroll", scheduleMeasure, { passive: true });
    window.addEventListener("resize", scheduleMeasure, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleMeasure);
      window.removeEventListener("resize", scheduleMeasure);
    };
  }, [isQuestionUnsolved, loading, flipped, dayPickerOpen, question?.id]);

  function scrollBackToQuestion() {
    setPinnedExpanded(false);
    const qEl = questionTextRef.current;
    if (!qEl) {
      scrollToTop();
      return;
    }
    const header = document.querySelector(".app-header") as HTMLElement | null;
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    const targetTop = Math.max(0, window.scrollY + qEl.getBoundingClientRect().top - headerBottom - 16);
    window.scrollTo({ top: targetTop, behavior: "smooth" });
  }

  const submittedQuestions = questions.filter((q) => q.isSubmitted);
  const hasSubmitted = submittedQuestions.length > 0;
  const correctCount = submittedQuestions.filter((q) => q.submissionIsCorrect).length;
  const wrongSubmittedCount = submittedQuestions.length - correctCount;

  useEffect(() => {
    if (!hasSubmitted) {
      setConfirmReset(false);
    }
  }, [hasSubmitted]);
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

  const safePracticeTotalRounds = Math.max(1, Math.min(365, Math.floor(practiceTotalRounds) || 1));
  const nextDay =
    category === "practice"
      ? (day < safePracticeTotalRounds ? day + 1 : 1)
      : (day < 365 ? day + 1 : 1);

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function blurActiveElement() {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  }

  function goToNextDay() {
    if (adBusy) return;
    if (category === "essential" && day >= maxAvailableDay) return;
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

  function goToPractice() {
    if (adBusy) return;
    blurActiveElement();
    const proceed = () => {
      setFlipped(false);
      setCurrentIndex(0);
      onSwitchCategory("practice");
      scrollToTop();
    };
    if (onPracticeWithAd) {
      onPracticeWithAd(proceed);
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
    setDayPickerOpen(true);
    if (category === "practice") {
      onOpenPracticePicker?.();
    } else {
      onOpenDayPicker?.();
    }
  }

  function pickDay(nextDayNumber: number) {
    setDayPickerOpen(false);
    if (nextDayNumber !== day) {
      onDayChange(nextDayNumber);
      scrollToTop();
    }
  }

  const todayStr = kstTodayStr || getKstDateString();
  const effectiveStartDate =
    serverStudyStartDate && /^\d{4}-\d{2}-\d{2}$/.test(serverStudyStartDate)
      ? serverStudyStartDate
      : getStoredStartDate(userCreatedAt, 1, userKey);
  const todayDayNumber = useMemo(() => {
    if (
      typeof serverTodayDayNumber === "number" &&
      Number.isFinite(serverTodayDayNumber) &&
      (!serverStudyStartDate || serverStudyStartDate === effectiveStartDate)
    ) {
      return serverTodayDayNumber;
    }
    return getCurriculumDayFromDate(effectiveStartDate, todayStr);
  }, [serverTodayDayNumber, serverStudyStartDate, effectiveStartDate, todayStr]);
  const maxAvailableDay = Math.max(1, Math.min(365, todayDayNumber));
  const isFutureDay = category === "essential" && day > maxAvailableDay;
  const isToday = day === todayDayNumber;

  const currentDayInfo = category === "practice" ? practiceProgress?.days[day] : dayProgress?.days[day];
  const isCurrentDayCompleted = Boolean(currentDayInfo?.completed);

  const daySelectControl = (category === "essential" || category === "practice") && (
    <button
      type="button"
      className={`day-select-wrap day-select-trigger${category === "essential" && isToday ? " is-today" : ""}${isCurrentDayCompleted ? " is-completed" : ""}`}
      onClick={openDayPicker}
      title={
        category === "practice"
          ? isCurrentDayCompleted
            ? `${day}회 · 풀이 완료`
            : `${day}회 선택`
          : isCurrentDayCompleted
            ? `${day}일 · 풀이 완료`
            : isToday
              ? `오늘 학습 (${day}일차)`
              : `${day}일 선택`
      }
      aria-label={
        category === "practice"
          ? `회차 선택 (${day}회${isCurrentDayCompleted ? ", 완료" : ""})`
          : `일차 선택 (${day}일${isCurrentDayCompleted ? ", 완료" : ""})`
      }
      aria-haspopup="dialog"
      aria-expanded={dayPickerOpen}
    >
      {category === "practice" ? (
        <Layers size={12} className="day-select-icon" aria-hidden="true" />
      ) : (
        <Calendar size={12} className="day-select-icon" aria-hidden="true" />
      )}
      <span className="day-select-value">{category === "practice" ? `${day}회` : `${day}일`}</span>
      {isCurrentDayCompleted && (
        <Check size={11} strokeWidth={3} className="day-select-check" aria-hidden="true" />
      )}
      <ChevronDown size={11} className="day-select-chevron" aria-hidden="true" />
    </button>
  );

  const dayPickerModal = category === "practice" ? (
    <PracticeRoundModal
      isOpen={dayPickerOpen}
      currentRound={day}
      totalRounds={safePracticeTotalRounds}
      progress={practiceProgress}
      onClose={() => setDayPickerOpen(false)}
      onPickRound={pickDay}
    />
  ) : (
    <DayPickerModal
      isOpen={dayPickerOpen && category === "essential"}
      currentDay={day}
      dayProgress={dayProgress}
      studyStartDate={serverStudyStartDate}
      todayDayNumber={serverTodayDayNumber}
      kstTodayStr={todayStr}
      accessToken={accessToken}
      userKey={userKey}
      userCreatedAt={userCreatedAt}
      onClose={() => setDayPickerOpen(false)}
      onPickDay={pickDay}
      onStartDateChange={onUpdateStudyStartDate}
      onServerStartDateSynced={onServerStartDateSynced}
    />
  );

  if (loading) {
    return (
      <section className="q-card loading-card">
        <LoaderCircle className="spin" size={26} />
        <p>
          {category === "essential"
            ? `${day}일 불러오는 중...`
            : category === "practice"
              ? `${day}회 불러오는 중...`
              : "문항을 불러오는 중..."}
        </p>
      </section>
    );
  }

  if (isFutureDay) {
    const targetDateFormatted = formatDateKorean(getDateFromCurriculumDay(effectiveStartDate, day));
    return (
      <>
        <section className="q-card empty-card future-day-lock-card">
          <div className="q-card-meta-row">
            <button
              type="button"
              className={`wrong-note-trigger-btn${wrongCount > 0 ? " has-items" : ""}`}
              onClick={onOpenWrongNotes}
            >
              <FileText size={13} aria-hidden="true" />
              <span>오답</span>
              <span className="wrong-note-count-badge">{wrongCount}</span>
            </button>
            {daySelectControl}
          </div>
          <span className="diag-lock-icon-wrap" aria-hidden="true">
            <Lock size={24} />
          </span>
          <strong className="future-day-lock-title">{day}일차 문제는 아직 열리지 않았습니다</strong>
          <p className="empty-card-msg">
            일일 문제는 오늘({maxAvailableDay}일차)까지만 풀 수 있습니다. {day}일차는 {targetDateFormatted}에 공개됩니다.
          </p>
          <button type="button" className="btn-primary" onClick={() => pickDay(maxAvailableDay)}>
            오늘({maxAvailableDay}일차) 문제 풀기
          </button>
        </section>
        {dayPickerModal}
      </>
    );
  }

  if (!question) {
    return (
      <>
        <section className="q-card empty-card">
          <div className="q-card-meta-row">
            <button
              type="button"
              className={`wrong-note-trigger-btn${wrongCount > 0 ? " has-items" : ""}`}
              onClick={onOpenWrongNotes}
            >
              <FileText size={13} aria-hidden="true" />
              <span>오답</span>
              <span className="wrong-note-count-badge">{wrongCount}</span>
            </button>
            {daySelectControl}
          </div>
          <p className="empty-card-msg">
            {emptyMessage ||
              (category === "favorites"
                ? "아직 관심 문제로 체크한 문항이 없습니다."
                : category === "wrong"
                  ? "오답노트에 저장된 문항이 없습니다."
                  : category === "practice"
                    ? "등록된 연습 문제가 없습니다."
                    : "표시할 문제가 없습니다.")}
          </p>
          {category === "favorites" || category === "wrong" || category === "practice" ? (
            <button type="button" className="btn-primary" onClick={() => onSwitchCategory("essential")}>
              일일 문제 풀기
            </button>
          ) : category === "anyone" ? (
            <button type="button" className="btn-primary" onClick={() => onOpenCreate?.()}>
              <Plus size={15} aria-hidden="true" />
              <span>첫 누구나 문제 등록하기</span>
            </button>
          ) : category === "essential" && day >= maxAvailableDay ? (
            <button type="button" className="btn-primary" onClick={goToPractice} disabled={adBusy}>
              {adBusy ? <LoaderCircle className="spin" size={15} aria-hidden="true" /> : null}
              <span>{adBusy ? "문제 준비중..." : "연습 문제 풀기"}</span>
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={goToNextDay} disabled={adBusy}>
              {adBusy ? <LoaderCircle className="spin" size={15} aria-hidden="true" /> : null}
              <span>{adBusy ? "문제 준비중..." : `다음 일차 (${nextDay}일) →`}</span>
            </button>
          )}
        </section>
        {adBusy && (
          <div className="ad-prep-overlay" role="status" aria-live="polite">
            <div className="ad-prep-card">
              <LoaderCircle className="spin" size={22} aria-hidden="true" />
              <strong>문제 준비중...</strong>
              <span>잠시만 기다려 주세요</span>
            </div>
          </div>
        )}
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
  const eliminatedIndexes = eliminatedMap[question.id] ?? [];
  const wrongCandidates =
    typeof correctIndex === "number"
      ? question.options
          .map((_, idx) => idx)
          .filter((idx) => idx !== correctIndex)
      : [];
  const maxEliminations = Math.min(
    2,
    Math.max(0, question.options.length - 2),
    wrongCandidates.length,
  );
  const remainingWrongPool = wrongCandidates.filter((idx) => !eliminatedIndexes.includes(idx));
  const eliminatedCount = eliminatedIndexes.length;
  const canUseEliminate = !question.isSubmitted && maxEliminations > 0;
  const canEliminateMore =
    canUseEliminate && eliminatedCount < maxEliminations && remainingWrongPool.length > 0;

  function handleEliminateOption() {
    if (!question || !canEliminateMore) return;
    const pickedIndex =
      remainingWrongPool[Math.floor(Math.random() * remainingWrongPool.length)];
    if (pickedIndex === undefined) return;
    setEliminatedMap((prev) => {
      const current = prev[question.id] ?? [];
      if (current.includes(pickedIndex) || current.length >= maxEliminations) return prev;
      return { ...prev, [question.id]: [...current, pickedIndex] };
    });
    if (chosenIndex === pickedIndex) {
      onSelectOption(question, -1);
    }
    setValidationMsg("");
    dismissIdleHintAndRestart();
  }
  const categoryMetaLabel = category === "favorites" || category === "wrong"
    ? (question.categoryLabel || (
      question.category === "anyone"
        ? "누구나 문제"
        : question.category === "practice"
          ? "연습 문제"
          : "일일 문제"
    ))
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
            <div className="grade-summary-heading">
              <strong className="grade-summary-title">
                채점 결과 <span className="accent-num">{correctCount} / {submittedQuestions.length}</span>{" "}
                <span className="grade-summary-rate">({submittedRate}%)</span>
              </strong>
              {wrongSubmittedCount === 0 && (
                <span className="grade-summary-hint">모든 문항 정답</span>
              )}
            </div>
            {onResetDay && (
              confirmReset ? (
                <span className="inline-confirm grade-summary-reset-confirm">
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => {
                      setConfirmReset(false);
                      onResetDay();
                    }}
                  >
                    확인
                  </button>
                  <button
                    type="button"
                    className="reset-day-btn grade-summary-reset-btn"
                    onClick={() => setConfirmReset(false)}
                  >
                    취소
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="reset-day-btn grade-summary-reset-btn"
                  onClick={() => setConfirmReset(true)}
                  title={category === "practice" ? "현재 회차 다시풀기" : "현재 일차 다시풀기"}
                >
                  <RotateCcw size={12} strokeWidth={2.4} aria-hidden="true" />
                  <span>다시풀기</span>
                </button>
              )
            )}
          </div>
          <div className="grade-chip-row">
            {questions.map((q, idx) => {
              const isCurrent = idx === safeIndex;
              const statusClass = !q.isSubmitted
                ? "is-pending"
                : q.submissionIsCorrect
                  ? "is-ok"
                  : "is-bad";
              const statusLabel = !q.isSubmitted ? "미제출" : q.submissionIsCorrect ? "정답" : "오답";
              return (
                <button
                  type="button"
                  key={q.id}
                  className={`grade-chip ${statusClass}${isCurrent ? " is-active" : ""}`}
                  aria-label={`${idx + 1}번 ${statusLabel}`}
                  aria-current={isCurrent ? "true" : undefined}
                  onClick={() => {
                    setFlipped(false);
                    setValidationMsg("");
                    setCurrentIndex(idx);
                  }}
                >
                  <span className="grade-chip-num">{idx + 1}</span>
                  {q.isSubmitted && (
                    <svg
                      className="grade-chip-mark-svg"
                      viewBox="0 0 32 32"
                      fill="none"
                      aria-hidden="true"
                    >
                      {q.submissionIsCorrect ? (
                        <circle
                          cx="16"
                          cy="16"
                          r="11.5"
                          stroke="currentColor"
                          strokeWidth="2.4"
                        />
                      ) : (
                        <line
                          x1="24"
                          y1="7.5"
                          x2="8"
                          y2="24.5"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                        />
                      )}
                    </svg>
                  )}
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
                className={`wrong-note-trigger-btn${wrongCount > 0 || wrongAddedCount > 0 ? " has-items" : ""}${category === "wrong" ? " is-reviewing" : ""}`}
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
              {daySelectControl}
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

            {question.topic && (
              <div className="q-meta-subline">
                <span className="topic-badge" data-glossary-text="true">🏠 {question.topic}</span>
              </div>
            )}

            <h2 ref={questionTextRef} className="q-text" data-glossary-text="true">{question.q}</h2>

            {canUseEliminate && (
              <div className="quiz-elim-bar">
                <span className="quiz-elim-hint">
                  {eliminatedCount > 0
                    ? `오답 보기 ${[...eliminatedIndexes].sort((a, b) => a - b).map((idx) => `${idx + 1}번`).join("·")} 제외됨`
                    : `정답 제외 오답 소거 · 최대 ${maxEliminations}개`}
                </span>
                <button
                  type="button"
                  className={`quiz-elim-btn${eliminatedCount > 0 ? " has-used" : ""}${!canEliminateMore ? " is-exhausted" : ""}${idleHintActive && canEliminateMore ? " is-idle-sparkle" : ""}`}
                  disabled={!canEliminateMore}
                  onClick={handleEliminateOption}
                  title={
                    canEliminateMore
                      ? `정답을 제외한 보기 1개 비활성화 (${eliminatedCount}/${maxEliminations})`
                      : `최대 ${maxEliminations}개까지 소거할 수 있습니다`
                  }
                >
                  <Scissors size={12} aria-hidden="true" />
                  <span>
                    {canEliminateMore
                      ? `소거 (${eliminatedCount}/${maxEliminations})`
                      : `소거 완료 (${eliminatedCount}/${maxEliminations})`}
                  </span>
                  {idleHintActive && canEliminateMore && (
                    <span className="quiz-elim-sparkles" aria-hidden="true">
                      <span className="sparkle-dot is-a" />
                      <span className="sparkle-dot is-b" />
                    </span>
                  )}
                </button>
              </div>
            )}

            <div className="options-list">
              {question.options.map((option, optionIndex) => {
                const isEliminated = !question.isSubmitted && eliminatedIndexes.includes(optionIndex);
                const isChosen = !isEliminated && chosenIndex === optionIndex;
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
                        isEliminated ? "is-eliminated" : "",
                        isChosen && !question.isSubmitted ? "chosen" : "",
                        isCorrect ? "correct" : "",
                        isWrongChoice ? "wrong" : "",
                      ].filter(Boolean).join(" ")}
                      onClick={() => {
                        if (isEliminated) return;
                        setValidationMsg("");
                        onSelectOption(question, optionIndex);
                      }}
                      disabled={question.isSubmitted || isEliminated}
                      aria-disabled={isEliminated ? "true" : undefined}
                    >
                      <span className="opt-idx">{optionIndex + 1}</span>
                      <span className="opt-label" data-glossary-text="true">{option}</span>
                      {isCorrect && <CheckCircle2 className="opt-ok-icon" size={16} />}
                      {isEliminated && (
                        <span className="opt-elim-tag">
                          <Ban size={11} aria-hidden="true" />
                          <span>소거</span>
                        </span>
                      )}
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
              <button
                type="button"
                className="study-back-top-btn"
                onClick={() => setFlipped(false)}
              >
                <RotateCcw size={13} strokeWidth={2.4} aria-hidden="true" />
                <span>퀴즈로 돌아가기</span>
              </button>
              <span className="study-back-badge">
                <Pencil size={13} aria-hidden="true" />
                <span>학습 정보</span>
              </span>
            </div>

            {backMetaParts.length > 0 && (
              <div className="study-back-meta-row">
                <span className="study-back-meta">{backMetaParts.join(" / ")}</span>
              </div>
            )}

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
            <span>답안 제출 ({answeredTotal}/${questions.length})</span>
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
        ) : category === "essential" && day >= maxAvailableDay ? (
          <button
            type="button"
            className="nav-next-btn"
            onClick={goToPractice}
            disabled={adBusy}
            title={
              day >= 365
                ? "365일 과정을 모두 완료했습니다. 연습 문제로 이어서 학습해 보세요."
                : "오늘의 일일 문제를 마쳤습니다. 연습 문제로 이어서 학습해 보세요."
            }
          >
            {adBusy ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : null}
            <span>{adBusy ? "문제 준비중..." : "연습 문제 풀기"}</span>
            {!adBusy && <ChevronRight size={16} aria-hidden="true" />}
          </button>
        ) : (
          <button type="button" className="nav-next-btn" onClick={goToNextDay} disabled={adBusy}>
            {adBusy ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : null}
            <span>{adBusy ? "문제 준비중..." : category === "practice" ? "다음 연습" : `다음 일차 (${nextDay}일)`}</span>
            {!adBusy && <ChevronRight size={16} aria-hidden="true" />}
          </button>
        )}
      </footer>
      {adBusy && (
        <div className="ad-prep-overlay" role="status" aria-live="polite">
          <div className="ad-prep-card">
            <LoaderCircle className="spin" size={22} aria-hidden="true" />
            <strong>문제 준비중...</strong>
            <span>잠시만 기다려 주세요</span>
          </div>
        </div>
      )}
      {dayPickerModal}
      {pinnedBarRect.visible &&
        isQuestionUnsolved &&
        !loading &&
        !flipped &&
        !dayPickerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className={`pinned-q-bar${pinnedExpanded ? " is-expanded" : ""}`}
            style={{
              top: `${pinnedBarRect.top}px`,
              left: `${pinnedBarRect.left}px`,
              width: `${pinnedBarRect.width}px`,
            }}
            role="region"
            aria-label="현재 풀이 중인 문제 지문"
          >
            <button
              type="button"
              className="pinned-q-toggle"
              aria-expanded={pinnedExpanded}
              onClick={() => setPinnedExpanded((current) => !current)}
            >
              <span className="pinned-q-badge">
                {question.no ? `#${question.no}` : `Q${safeIndex + 1}`}
              </span>
              <span className="pinned-q-text">{question.q}</span>
              <ChevronDown
                size={15}
                strokeWidth={2.4}
                className="pinned-q-chevron"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="pinned-q-top-btn"
              onClick={scrollBackToQuestion}
              title="문제로 이동"
              aria-label="문제로 이동"
            >
              <ArrowUp size={14} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>,
          document.body,
        )}
      <GlossaryLoupe
        context={`${question.topic ? `[${question.topic}] ` : ""}${question.q}`}
        enabled={!loading && !dayPickerOpen && Boolean(question)}
        accessToken={accessToken}
        idleHint={idleHintActive}
        onIdleHintDismiss={dismissIdleHintAndRestart}
      />
    </div>
  );
}
