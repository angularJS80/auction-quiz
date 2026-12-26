import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "../api";
import { getUserScopedStorageKey, QUIZ_STORAGE_KEYS } from "../auth";
import type { QuizQuestion, QuizSolveMode } from "../types";
import type { RankSnapshot } from "../utils/rankTier";

type UseSubmitAnswersOptions = {
  questions: QuizQuestion[];
  selectedIndexes: Record<string, number>;
  day: number;
  category: "essential" | "anyone" | "wrong" | "favorites";
  difficulty: "rank" | "all" | "하" | "중" | "상";
  solveMode?: QuizSolveMode;
  currentTotalPoints?: number | null;
  userKey: string;
  nickname?: string;
  session: Session | null;
  setQuestions: (questions: QuizQuestion[]) => void;
  setSelectedIndexes: (indexes: Record<string, number>) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  onWrongAnswers: (
    day: number,
    notes: Array<{ questionId?: string; day: number; no: number; q: string; picked: string; ans: string; ex?: string }>,
    correctNos: number[],
    correctQuestionIds?: string[],
  ) => void;
  onRankUpdate?: (rank: RankSnapshot) => void;
  onSubmitted?: (day: number, solveMode: QuizSolveMode) => void;
};

export function useSubmitAnswers({
  questions,
  selectedIndexes,
  day,
  category,
  difficulty,
  solveMode = "normal",
  currentTotalPoints,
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
          questionId: String(question.id),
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
        solveMode?: QuizSolveMode;
        answeredCount?: number;
        correctCount?: number;
        wrongCount?: number;
        scoreRate?: number;
        rank?: RankSnapshot;
      }>("/api/grade", {
        method: "POST",
        headers,
        body: JSON.stringify({
          userKey,
          ...(!session?.access_token && nickname ? { nickname } : {}),
          day,
          category: category === "favorites" || category === "wrong" ? "all" : category,
          mode: solveMode,
          isRetry: solveMode === "retry",
          isReview: solveMode === "review",
          source: "web",
          answers,
        }),
      });
      if (!data.ok) {
        throw new Error(data.error || "답안 제출에 실패했습니다.");
      }

      const serverSolveMode: QuizSolveMode =
        data.solveMode === "retry" || data.solveMode === "review" || data.solveMode === "normal"
          ? data.solveMode
          : solveMode;
      const earnedPoints =
        typeof currentTotalPoints === "number" && typeof data.rank?.totalPoints === "number"
          ? data.rank.totalPoints - currentTotalPoints
          : null;

      if (data.rank) onRankUpdate?.(data.rank);
      setSelectedIndexes({});

      if (category !== "wrong") {
        try {
          const submittedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.submitted, userKey);
          const gradedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.graded, userKey);
          const submitted = JSON.parse(localStorage.getItem(submittedKey) || "{}");
          const graded = JSON.parse(localStorage.getItem(gradedKey) || "{}");
          answers.forEach((answer) => {
            const question = questions.find((item) => item.id === answer.questionId);
            if (!question) return;
            const storageKey = category === "favorites" ? `fav_${question.id}` : `${day}_${question.id}`;
            if (typeof answer.selectedIndex === "number") submitted[storageKey] = answer.selectedIndex;
            graded[storageKey] = true;
          });
          localStorage.setItem(submittedKey, JSON.stringify(submitted));
          localStorage.setItem(gradedKey, JSON.stringify(graded));
        } catch {
          // Server submission remains authoritative if legacy storage is unavailable.
        }
      }
      onSubmitted?.(day, serverSolveMode);

      if (serverSolveMode === "retry") {
        if (solveMode === "normal") {
          onNotice("이미 푼 문항이 포함되어 다시풀기(0P)로 처리되었습니다. 복습 점수(+2P)를 받으려면 다시풀기에서 '복습'을 선택해 주세요.");
        } else {
          onNotice("다시풀기 채점이 완료되었습니다. (중복 점수 제한으로 0P 적립)");
        }
      } else if (serverSolveMode === "review") {
        if (earnedPoints !== null && earnedPoints > 0) {
          onNotice(`복습 채점 완료! 정답 복습으로 +${earnedPoints.toLocaleString("ko-KR")}P 적립되었습니다.`);
        } else if (earnedPoints === 0) {
          onNotice("복습 채점이 완료되었습니다. (문항당 일 1회·일 최대 20회 한도 또는 오답으로 추가 점수 없음)");
        } else {
          onNotice("복습 채점이 완료되었습니다.");
        }
      } else if (earnedPoints !== null && earnedPoints > 0) {
        onNotice(`채점 완료! +${earnedPoints.toLocaleString("ko-KR")}P 적립되었습니다.`);
      } else if (earnedPoints === 0 && (data.answeredCount ?? 0) > 0) {
        onNotice("채점이 완료되었습니다. (이미 푼 문항은 중복 점수가 적립되지 않습니다.)");
      }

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
      if (category !== "favorites" && category !== "wrong" && needsAnswerHydration) {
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
                  isComment: typeof reloaded.isComment === "boolean" ? reloaded.isComment : question.isComment,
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
      const correctAnswered = questions.filter(
        (question) => !question.isSubmitted && selectedIndexes[question.id] === question.answer,
      );
      onWrongAnswers(
        day,
        wrongAnswers,
        correctAnswered.map((question) => question.no),
        correctAnswered.map((question) => String(question.id)),
      );
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "답안 제출에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  return { submitting, submitAnswers };
}
