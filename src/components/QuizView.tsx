import { CheckCircle2, LoaderCircle } from "lucide-react";
import type { QuizQuestion } from "../types";

type QuizViewProps = {
  day: number;
  loading: boolean;
  questions: QuizQuestion[];
  selectedIndexes: Record<string, number>;
  favoriteIds: string[];
  onToggleFavorite: (question: QuizQuestion) => void;
  onSelectOption: (question: QuizQuestion, index: number) => void;
};

export function QuizView({
  day,
  loading,
  questions,
  selectedIndexes,
  favoriteIds,
  onToggleFavorite,
  onSelectOption,
}: QuizViewProps) {
  if (loading) {
    return (
      <section className="loading">
        <LoaderCircle className="spin" size={28} />
        <p>{day}일차 문제를 불러오는 중...</p>
      </section>
    );
  }

  return (
    <section className="quiz-list">
      {questions.map((question, questionIndex) => {
        const submittedIndex = question.selectedOptionIndex;
        const chosenIndex = question.isSubmitted
          ? (typeof submittedIndex === "number" ? submittedIndex : -1)
          : selectedIndexes[question.id];
        const correctIndex = question.answer;

        return (
          <article className="question-card" key={question.id}>
            <div className="question-heading">
              <div>
                <span className="question-number">Q{questionIndex + 1}</span>
                {question.topic && <span className="topic">{question.topic}</span>}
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
                  {question.isSubmitted && (
                    <span className={`submitted ${question.submissionIsCorrect ? "correct" : "wrong"}`}>
                      {question.submissionIsCorrect ? "정답" : "오답"}
                    </span>
                  )}
                </div>
            </div>
            <h2>{question.q}</h2>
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
          <p>이 일차에 표시할 문제가 없습니다.</p>
        </section>
      )}
    </section>
  );
}
