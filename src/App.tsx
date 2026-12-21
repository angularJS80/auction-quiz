/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useMemo, useState } from "react";
import { getAnonymousUserKey, isAdminSession } from "./auth";
import { AppHeader } from "./components/AppHeader";
import { QuizView } from "./components/QuizView";
import { RankView } from "./components/RankView";
import { StatusAlerts } from "./components/StatusAlerts";
import { SubmitBar } from "./components/SubmitBar";
import { useSupabaseSession } from "./hooks/useSupabaseSession";
import { useQuizQuestions } from "./hooks/useQuizQuestions";
import { useLeaderboard } from "./hooks/useLeaderboard";
import { useSubmitAnswers } from "./hooks/useSubmitAnswers";
import { useResetUserActivity } from "./hooks/useResetUserActivity";
import type {
  QuizQuestion,
} from "./types";

export default function App() {
  const [day, setDay] = useState(1);
  const [selectedIndexes, setSelectedIndexes] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [category, setCategory] = useState<"essential" | "anyone">("essential");
  const [difficulty, setDifficulty] = useState<"rank" | "하" | "중" | "상">("rank");
  const session = useSupabaseSession();
  const [anonymousUserKey] = useState(getAnonymousUserKey);
  const [view, setView] = useState<"quiz" | "rank">("quiz");
  const userKey = session?.user.id ?? anonymousUserKey;
  const isAdmin = isAdminSession(session);
  const effectiveAdminToken = isAdmin ? session?.access_token : "";
  const onQuizLoadStart = useCallback(() => {
    setNotice("");
    setSelectedIndexes({});
  }, []);
  const { questions, setQuestions, loading } = useQuizQuestions({
    day,
    category,
    difficulty,
    session,
    userKey,
    onError: setError,
    onStart: onQuizLoadStart,
  });
  const { leaderboard, setLeaderboard, loading: rankLoading } = useLeaderboard({
    enabled: view === "rank",
    onError: setError,
  });
  const { submitting, submitAnswers } = useSubmitAnswers({
    questions,
    selectedIndexes,
    day,
    category,
    userKey,
    session,
    setQuestions,
    setSelectedIndexes,
    onError: setError,
    onNotice: setNotice,
  });
  const { resettingUserKey, resetUserActivity } = useResetUserActivity({
    adminToken: effectiveAdminToken,
    setLeaderboard,
    onError: setError,
    onNotice: setNotice,
  });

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

  return (
    <main className="quiz-page">
      <AppHeader
        view={view}
        day={day}
        category={category}
        difficulty={difficulty}
        session={session}
        onViewChange={setView}
        onDayChange={changeDay}
        onCategoryChange={setCategory}
        onDifficultyChange={setDifficulty}
      />

      <StatusAlerts error={error} notice={notice} />

      {view === "rank" ? (
        <RankView
          loading={rankLoading}
          users={leaderboard}
          isAdmin={isAdmin}
          currentUserId={session?.user.id}
          resettingUserKey={resettingUserKey}
          onResetUser={(userKey) => void resetUserActivity(userKey)}
        />
      ) : (
        <QuizView
          day={day}
          loading={loading}
          questions={questions}
          selectedIndexes={selectedIndexes}
          onSelectOption={selectOption}
        />
      )}

      {view === "quiz" && questions.some((question) => !question.isSubmitted) && (
        <SubmitBar
          answeredCount={answeredCount}
          totalCount={questions.length}
          submitting={submitting}
          onSubmit={() => void submitAnswers()}
        />
      )}
    </main>
  );
}
