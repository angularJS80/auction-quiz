import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "../api";
import type { QuizQuestion } from "../types";

type UseSubmitAnswersOptions = {
  questions: QuizQuestion[];
  selectedIndexes: Record<string, number>;
  day: number;
  category: "essential" | "anyone" | "favorites";
  difficulty: "rank" | "all" | "하" | "중" | "상";
  userKey: string;
  nickname?: string;
  session: Session | null;
  setQuestions: (questions: QuizQuestion[]) => void;
  setSelectedIndexes: (indexes: Record<string, number>) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  onWrongAnswers: (day: number, notes: Array<{ day: number; no: number; q: string; picked: string; ans: string; ex?: string }>, correctNos: number[]) => void;
  onRankUpdate?: (rank: { totalPoints?: number; position?: number | null; tier?: { label?: string; key?: string } }) => void;
  onSubmitted?: (day: number) => void;
};

export function useSubmitAnswers({
  questions,
  selectedIndexes,
  day,
  category,
  difficulty,
  userKey,
  nickname,
  session,
  setQuestions,
  setSelectedIndexes,
  onError,
  onNotice,
  onWrongAnswers,
  onRankUpdate,
  onSubmitted,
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

    const hasAnySelected = answers.some((answer) => typeof answer.selectedIndex === "number");
    if (!hasAnySelected) {
      onError("보기를 선택한 뒤 답안을 제출해 주세요.");
      setSubmitting(false);
      return;
    }

    const wrongAnswers = questions
      .filter((question) => !question.isSubmitted)
      .flatMap((question) => {
        const selectedIndex = selectedIndexes[question.id];
        if (selectedIndex === undefined || selectedIndex === question.answer) return [];
        return [{
          day,
          no: question.no,
          q: question.q,
          picked: question.options[selectedIndex] ?? "",
          ans: typeof question.answer === "number" ? (question.options[question.answer] ?? "") : "",
          ex: question.explain,
        }];
      });

    const headers: HeadersInit = { "Content-Type": "application/json" };
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

    try {
      const data = await apiRequest<{
        ok?: boolean;
        error?: string;
        answeredCount?: number;
        correctCount?: number;
        scoreRate?: number;
        rank?: { totalPoints?: number; position?: number | null; tier?: { label?: string; key?: string } };
      }>("/api/grade", {
        method: "POST",
        headers,
        body: JSON.stringify({
          userKey,
          ...(!session?.access_token && nickname ? { nickname } : {}),
          day,
          category: category === "favorites" ? "all" : category,
          source: "web",
          answers,
        }),
      });
      if (!data.ok) {
        throw new Error(data.error || "답안 제출에 실패했습니다.");
      }

      const answeredCount = Number(data.answeredCount ?? answers.length);
      const correctCount = Number(data.correctCount ?? answers.filter((answer) => {
        const question = questions.find((item) => item.id === answer.questionId);
        return question && answer.selectedIndex === question.answer;
      }).length);
      const scoreRate = Number(data.scoreRate ?? (answeredCount > 0 ? Math.round(correctCount / answeredCount * 100) : 0));
      onNotice(`채점 결과 ${correctCount} / ${answeredCount} (${scoreRate}%)`);
      if (data.rank) onRankUpdate?.(data.rank);
      setSelectedIndexes({});

      try {
        const submitted = JSON.parse(localStorage.getItem("auction_365_submitted_daily5_v1") || "{}");
        const graded = JSON.parse(localStorage.getItem("auction_365_graded_daily5_v1") || "{}");
        answers.forEach((answer) => {
          const question = questions.find((item) => item.id === answer.questionId);
          if (!question) return;
          const storageKey = category === "favorites" ? `fav_${question.id}` : `${day}_${question.id}`;
          if (typeof answer.selectedIndex === "number") submitted[storageKey] = answer.selectedIndex;
          graded[storageKey] = true;
        });
        localStorage.setItem("auction_365_submitted_daily5_v1", JSON.stringify(submitted));
        localStorage.setItem("auction_365_graded_daily5_v1", JSON.stringify(graded));
      } catch {
        // Server submission remains authoritative if legacy storage is unavailable.
      }
      onSubmitted?.(day);

      setQuestions(questions.map((question) => {
        const answer = answers.find((item) => item.questionId === question.id);
        if (!answer || typeof answer.selectedIndex !== "number") return question;
        return {
          ...question,
          isSubmitted: true,
          selectedOptionIndex: answer.selectedIndex,
          selectedOption: question.options[answer.selectedIndex],
          submissionIsCorrect: answer.selectedIndex === question.answer,
        };
      }));

      const needsAnswerHydration = questions.some((question) => typeof question.answer !== "number");
      if (category !== "favorites" && needsAnswerHydration) {
        const params = new URLSearchParams({
          category,
          day: String(day),
          limit: "5",
          autoStudyInfo: "false",
        });
        if (difficulty === "rank") {
          params.set("matchRank", "true");
          if (!session?.access_token) params.set("userKey", userKey);
        } else if (difficulty === "하" || difficulty === "중" || difficulty === "상") {
          params.set("level", difficulty);
          params.set("matchRank", "false");
          if (!session?.access_token) params.set("userKey", userKey);
        } else {
          params.set("matchRank", "false");
        }
        try {
          const reloadData = await apiRequest<{ ok: boolean; questions?: QuizQuestion[]; error?: string }>(
            `/api/db/questions?${params}`,
            { headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {} },
          );
          if (reloadData.ok && Array.isArray(reloadData.questions)) {
            const reloadedById = new Map(reloadData.questions.map((item) => [String(item.id), item]));
            setQuestions(questions.map((question) => {
              const reloaded = reloadedById.get(String(question.id));
              const answer = answers.find((item) => item.questionId === question.id);
              const resolvedAnswer = typeof reloaded?.answer === "number" ? reloaded.answer : question.answer;
              const mergedBase = reloaded
                ? {
                  ...question,
                  answer: resolvedAnswer,
                  explain: reloaded.explain ?? question.explain,
                  studyInfo: reloaded.studyInfo ?? question.studyInfo,
                }
                : question;
              if (!answer || typeof answer.selectedIndex !== "number") {
                return mergedBase;
              }
              return {
                ...mergedBase,
                isSubmitted: true,
                selectedOptionIndex: answer.selectedIndex,
                selectedOption: mergedBase.options[answer.selectedIndex],
                submissionIsCorrect: answer.selectedIndex === resolvedAnswer,
              };
            }));
          }
        } catch {
          // Wrong-note and grading state should still be updated if reload fails.
        }
      }
      onWrongAnswers(
        day,
        wrongAnswers,
        questions
          .filter((question) => !question.isSubmitted && selectedIndexes[question.id] === question.answer)
          .map((question) => question.no),
      );
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "답안 제출에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  return { submitting, submitAnswers };
}
