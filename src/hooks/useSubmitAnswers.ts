import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "../api";
import type { QuizQuestion } from "../types";

type UseSubmitAnswersOptions = {
  questions: QuizQuestion[];
  selectedIndexes: Record<string, number>;
  day: number;
  category: "essential" | "anyone";
  userKey: string;
  session: Session | null;
  setQuestions: (questions: QuizQuestion[]) => void;
  setSelectedIndexes: (indexes: Record<string, number>) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
};

export function useSubmitAnswers({
  questions,
  selectedIndexes,
  day,
  category,
  userKey,
  session,
  setQuestions,
  setSelectedIndexes,
  onError,
  onNotice,
}: UseSubmitAnswersOptions) {
  const [submitting, setSubmitting] = useState(false);

  async function submitAnswers() {
    if (!questions.length) return;
    setSubmitting(true);
    onError("");
    onNotice("");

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
      onNotice("이 일차의 모든 문제를 이미 제출했습니다.");
      setSubmitting(false);
      return;
    }

    const headers: HeadersInit = { "Content-Type": "application/json" };
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

    try {
      const data = await apiRequest<{ ok?: boolean; error?: string }>("/api/grade", {
        method: "POST",
        headers,
        body: JSON.stringify({
          userKey,
          day,
            category,
          source: "web",
          answers,
        }),
      });
      if (!data.ok) {
        throw new Error(data.error || "답안 제출에 실패했습니다.");
      }

      onNotice("답안이 제출되었습니다.");
      setSelectedIndexes({});

      const params = new URLSearchParams({
        category,
        day: String(day),
        limit: "5",
        matchRank: "false",
      });
      const reloadData = await apiRequest<{ ok: boolean; questions?: QuizQuestion[]; error?: string }>(
        `/api/db/questions?${params}`,
        { headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {} },
      );
      if (reloadData.ok) setQuestions(reloadData.questions ?? []);
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "답안 제출에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  return { submitting, submitAnswers };
}
