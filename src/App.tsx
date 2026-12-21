/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from "react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, LoaderCircle } from "lucide-react";

const API_BASE = "https://auction-quiz-api.unbone80.workers.dev";

type QuizQuestion = {
  id: string;
  no: number;
  category?: string;
  categoryLabel?: string;
  level?: string;
  topic?: string;
  q: string;
  options: string[];
  answer?: number;
  explain?: string;
  isSubmitted?: boolean;
  selectedOption?: string;
  selectedOptionIndex?: number | null;
  submittedAt?: string;
  submissionIsCorrect?: boolean;
};

type QuestionsResponse = {
  ok: boolean;
  questions?: QuizQuestion[];
  error?: string;
};

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

function getAnonymousUserKey() {
  const stored = localStorage.getItem("auction_quiz_user_key");
  if (stored) return stored;

  const created = typeof crypto.randomUUID === "function"
    ? `web-${crypto.randomUUID()}`
    : `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  localStorage.setItem("auction_quiz_user_key", created);
  return created;
}

export default function App() {
  const [day, setDay] = useState(1);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [selectedIndexes, setSelectedIndexes] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [anonymousUserKey] = useState(getAnonymousUserKey);

  const userKey = session?.user.id ?? anonymousUserKey;

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadQuestions() {
      setLoading(true);
      setError("");
      setNotice("");
      setSelectedIndexes({});

      const headers: HeadersInit = {};
      if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

      const params = new URLSearchParams({
        day: String(day),
        limit: "5",
        excludeSolved: "false",
        matchRank: "false",
        userKey,
      });

      try {
        const response = await fetch(`${API_BASE}/api/db/questions?${params}`, {
          headers,
          signal: controller.signal,
        });
        const data = (await response.json()) as QuestionsResponse;
        if (!response.ok || !data.ok) {
          throw new Error(data.error || "문제를 불러오지 못했습니다.");
        }

        setQuestions(data.questions ?? []);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError(caught instanceof Error ? caught.message : "문제를 불러오지 못했습니다.");
        setQuestions([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadQuestions();
    return () => controller.abort();
  }, [day, session?.access_token, userKey]);

  const answeredCount = useMemo(
    () => questions.filter((question) => question.isSubmitted).length +
      questions.filter((question) => !question.isSubmitted && selectedIndexes[question.id] !== undefined).length,
    [questions, selectedIndexes],
  );

  function changeDay(nextDay: number) {
    setDay(Math.min(365, Math.max(1, nextDay)));
  }

  function selectOption(question: QuizQuestion, index: number) {
    if (question.isSubmitted) return;
    setSelectedIndexes((current) => ({ ...current, [question.id]: index }));
  }

  async function submitAnswers() {
    if (!questions.length) return;
    setSubmitting(true);
    setError("");
    setNotice("");

    const answers = questions
      .filter((question) => !question.isSubmitted)
      .map((question) => {
        const selectedIndex = selectedIndexes[question.id];
        return {
          questionId: question.id,
          selectedIndex: selectedIndex ?? null,
          selectedOption: selectedIndex === undefined ? null : question.options[selectedIndex],
        };
      });

    if (!answers.length) {
      setNotice("이 일차의 모든 문제를 이미 제출했습니다.");
      setSubmitting(false);
      return;
    }

    const headers: HeadersInit = { "Content-Type": "application/json" };
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

    try {
      const response = await fetch(`${API_BASE}/api/grade`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          userKey,
          day,
          category: "all",
          source: "web",
          answers,
        }),
      });
      const data = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "답안 제출에 실패했습니다.");
      }

      setNotice("답안이 제출되었습니다.");
      setSelectedIndexes({});
      // Reload with the same identity so the server's submitted-answer fields are shown.
      const params = new URLSearchParams({
        day: String(day),
        limit: "5",
        excludeSolved: "false",
        matchRank: "false",
        userKey,
      });
      const reloadResponse = await fetch(`${API_BASE}/api/db/questions?${params}`, { headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {} });
      const reloadData = (await reloadResponse.json()) as QuestionsResponse;
      if (reloadResponse.ok && reloadData.ok) setQuestions(reloadData.questions ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "답안 제출에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="quiz-page">
      <header className="topbar">
        <div>
          <p className="eyebrow">AUCTION QUIZ</p>
          <h1>일일 권리분석 퀴즈</h1>
        </div>
        <div className="day-picker" aria-label="퀴즈 일차 선택">
          <button type="button" onClick={() => changeDay(day - 1)} disabled={day === 1} aria-label="이전 일차">
            <ChevronLeft size={18} />
          </button>
          <label>
            <span>일차</span>
            <input
              type="number"
              min={1}
              max={365}
              value={day}
              onChange={(event) => changeDay(Number(event.target.value) || 1)}
            />
            <strong>/ 365</strong>
          </label>
          <button type="button" onClick={() => changeDay(day + 1)} disabled={day === 365} aria-label="다음 일차">
            <ChevronRight size={18} />
          </button>
        </div>
      </header>

      {error && (
        <div className="alert error" role="alert">
          <CircleAlert size={18} />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="alert success" role="status">
          <CheckCircle2 size={18} />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <section className="loading">
          <LoaderCircle className="spin" size={28} />
          <p>{day}일차 문제를 불러오는 중...</p>
        </section>
      ) : (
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
                  {question.isSubmitted && (
                    <span className={`submitted ${question.submissionIsCorrect ? "correct" : "wrong"}`}>
                      {question.submissionIsCorrect ? "정답" : "오답"}
                    </span>
                  )}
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
                        onClick={() => selectOption(question, optionIndex)}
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
      )}

      {questions.some((question) => !question.isSubmitted) && (
        <footer className="submit-bar">
          <p><strong>{answeredCount}</strong> / {questions.length}문항 응답</p>
          <button type="button" onClick={() => void submitAnswers()} disabled={submitting}>
            {submitting ? <LoaderCircle className="spin" size={18} /> : null}
            답안 제출
          </button>
        </footer>
      )}
    </main>
  );
}
