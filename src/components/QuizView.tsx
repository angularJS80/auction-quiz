import { useEffect, useState } from "react";
import { CheckCircle2, FileText, LoaderCircle } from "lucide-react";
import type { QuizQuestion } from "../types";
import { apiRequest } from "../api";

type QuizViewProps = {
  day: number;
  category: "essential" | "anyone" | "favorites";
  loading: boolean;
  questions: QuizQuestion[];
  selectedIndexes: Record<string, number>;
  favoriteIds: string[];
  wrongCount: number;
  isAdmin: boolean;
  emptyMessage?: string;
  onDayChange: (day: number) => void;
  onOpenWrongNotes: () => void;
  onToggleFavorite: (question: QuizQuestion) => void;
  onSelectOption: (question: QuizQuestion, index: number) => void;
  accessToken?: string;
  onOpenComments: (question: QuizQuestion) => void;
};

function StudyPanel({ question, accessToken, isAdmin }: { question: QuizQuestion; accessToken?: string; isAdmin: boolean }) {
  const [flipped, setFlipped] = useState(false);
  const [info, setInfo] = useState(question.studyInfo || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (question.studyInfo) {
      setInfo(question.studyInfo);
    }
  }, [question.studyInfo]);

  async function generate(force = false) {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest<{ studyInfo?: string }>(
        `/api/questions/${encodeURIComponent(question.id)}/study-info`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({ force }),
        },
      );
      setInfo(data.studyInfo || "");
      if (!data.studyInfo) throw new Error("생성된 학습 정보가 없습니다.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "학습 정보를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  function handleFlipOpen() {
    setFlipped(true);
    if (!info && !loading) {
      void generate(false);
    }
  }

  return (
    <div className={`study-flip ${flipped ? "flipped" : ""}`}>
      <div className="study-flip-inner">
        <div className="study-flip-front">
          <button type="button" onClick={handleFlipOpen}>학습하기</button>
        </div>
        <div className="study-flip-back">
          <strong>핵심 법리 · 학습 포인트</strong>
          <p>{loading ? "학습 정보를 생성하는 중..." : (info || "등록된 학습 정보가 없습니다.")}</p>
          {error && <p className="study-error">{error}</p>}
          <div>
            {!info && (
              <button type="button" disabled={loading} onClick={() => void generate(false)}>
                AI 학습정보 생성
              </button>
            )}
            {info && isAdmin && (
              <button type="button" disabled={loading} onClick={() => void generate(true)}>
                AI 재생성
              </button>
            )}
            <button type="button" onClick={() => setFlipped(false)}>퀴즈로 돌아가기</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function QuizView({
  day,
  category,
  loading,
  questions,
  selectedIndexes,
  favoriteIds,
  wrongCount,
  isAdmin,
  emptyMessage,
  onDayChange,
  onOpenWrongNotes,
  onToggleFavorite,
  onSelectOption,
  accessToken,
  onOpenComments,
}: QuizViewProps) {
  const isToday = day === 1;
  const metaRow = (
    <div className="quiz-meta-row">
      {category === "essential" && (
        <div
          className={`day-select-wrap${isToday ? " is-today" : ""}`}
          title={isToday ? `시작 1일차 (오늘) · D${day}` : `D${day}`}
        >
          <span
            className={`day-today-indicator${isToday ? " active" : ""}`}
            aria-hidden="true"
            title={isToday ? "D1 (오늘)" : `D${day}`}
          />
          <select
            value={day}
            onChange={(event) => onDayChange(Number(event.target.value) || 1)}
            aria-label="일차 선택"
          >
            {Array.from({ length: 365 }, (_, index) => index + 1).map((dayNumber) => (
              <option value={dayNumber} key={dayNumber}>D{dayNumber}</option>
            ))}
          </select>
        </div>
      )}
      <button
        type="button"
        className={`wrong-note-trigger-btn${wrongCount > 0 ? " has-items" : ""}`}
        onClick={onOpenWrongNotes}
        title="오답노트 보기"
        aria-label="오답노트 보기"
      >
        <FileText size={13} aria-hidden="true" />
        <span>오답</span>
        <span className="wrong-note-count-badge">{wrongCount}</span>
      </button>
    </div>
  );

  if (loading) {
    return (
      <section className="quiz-list">
        {metaRow}
        <section className="loading">
          <LoaderCircle className="spin" size={28} />
          <p>{day}일차 문제를 불러오는 중...</p>
        </section>
      </section>
    );
  }

  return (
    <section className="quiz-list">
      {metaRow}
      {questions.map((question, questionIndex) => {
        const submittedIndex = question.selectedOptionIndex;
        const chosenIndex = question.isSubmitted
          ? (typeof submittedIndex === "number" ? submittedIndex : -1)
          : (selectedIndexes[question.id] ?? (typeof submittedIndex === "number" ? submittedIndex : undefined));
        const correctIndex = question.answer;

        return (
          <article className="question-card" key={question.id}>
            <div className="question-heading">
              <div>
                <span className="question-number">Q{questionIndex + 1}</span>
                {question.topic && <span className="topic">{question.topic}</span>}
                <span className="question-source">
                  {question.categoryLabel || (question.category === "anyone" ? "누구나 문제" : "필수 문제")}
                  {question.level ? ` · 난이도 ${question.level}` : ""}
                  {question.source ? ` · ${question.source}` : ""}
                </span>
              </div>
                <div>
                  <button
                    type="button"
                    className={favoriteIds.includes(question.id) ? "favorite-button active" : "favorite-button"}
                    onClick={() => onToggleFavorite(question)}
                    aria-label="관심 문제"
                  >
                    {favoriteIds.includes(question.id) ? "★ 관심" : "☆ 관심"}
                  </button>
                  <button type="button" className="comment-button" onClick={() => onOpenComments(question)}>의견</button>
                  {question.isSubmitted && (
                    <span className={`submitted ${question.submissionIsCorrect ? "correct" : "wrong"}`}>
                      {question.submissionIsCorrect ? "정답" : "오답"}
                    </span>
                  )}
                </div>
            </div>
            <h2>{question.q}</h2>
            <StudyPanel question={question} accessToken={accessToken} isAdmin={isAdmin} />
            <div className="options">
              {question.options.map((option, optionIndex) => {
                const isChosen = chosenIndex === optionIndex;
                const isCorrect = question.isSubmitted && correctIndex === optionIndex;
                const isWrongChoice = question.isSubmitted && isChosen && correctIndex !== optionIndex;
                return (
                  <button
                    type="button"
                    key={`${question.id}-${optionIndex}`}
                    className={[
                      "option",
                      isChosen ? "chosen" : "",
                      isCorrect ? "correct" : "",
                      isWrongChoice ? "wrong" : "",
                    ].join(" ")}
                    onClick={() => onSelectOption(question, optionIndex)}
                    disabled={question.isSubmitted}
                  >
                    <span className="option-index">{optionIndex + 1}</span>
                    <span>{option}</span>
                    {isCorrect && <CheckCircle2 className="option-icon" size={18} />}
                  </button>
                );
              })}
            </div>
            {question.isSubmitted && (
              <div className="answer-review">
                <p><strong>선택한 답:</strong> {question.selectedOption ?? question.options[chosenIndex] ?? "-"}</p>
                {typeof correctIndex === "number" && (
                  <p><strong>정답:</strong> {question.options[correctIndex]}</p>
                )}
                {question.explain && <p className="explanation">{question.explain}</p>}
              </div>
            )}
          </article>
        );
      })}
      {!questions.length && (
        <section className="empty">
          <p>
            {emptyMessage ||
              (category === "favorites"
                ? "아직 관심 문제로 체크한 문항이 없습니다."
                : "이 일차에 표시할 문제가 없습니다.")}
          </p>
        </section>
      )}
    </section>
  );
}
