/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { getAnonymousUserKey, isAdminSession } from "./auth";
import { AppHeader } from "./components/AppHeader";
import { QuizView } from "./components/QuizView";
import { RankView } from "./components/RankView";
import { StatusAlerts } from "./components/StatusAlerts";
import { SubmitBar } from "./components/SubmitBar";
import { apiRequest } from "./api";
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
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [wrongOpen, setWrongOpen] = useState(false);
  const [wrongNotes, setWrongNotes] = useState<Array<{ day: number; no: number; q: string; picked: string; ans: string; ex?: string }>>(() => {
    try {
      return JSON.parse(localStorage.getItem("auction_365_wrong_daily5_v1") || "[]");
    } catch {
      return [];
    }
  });
  const session = useSupabaseSession();
  const [anonymousUserKey] = useState(getAnonymousUserKey);
  const [view, setView] = useState<"quiz" | "rank">("quiz");
  const userKey = session?.user.id ?? anonymousUserKey;
  const isAdmin = isAdminSession(session);
  const effectiveAdminToken = isAdmin ? session?.access_token : "";
  useEffect(() => {
    if (!session?.access_token) return;
    void apiRequest<{ favoriteIds?: string[] }>("/api/favorites", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    }).then((data) => setFavoriteIds((data.favoriteIds ?? []).map(String))).catch(() => {});
  }, [session?.access_token]);

  async function toggleFavorite(questionId: string) {
    const shouldFavorite = !favoriteIds.includes(questionId);
    setFavoriteIds((current) =>
      shouldFavorite ? [...current, questionId] : current.filter((id) => id !== questionId),
    );
    if (!session?.access_token) return;
    try {
      await apiRequest<{ ok?: boolean }>(`/api/questions/${encodeURIComponent(questionId)}/favorite`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ favorite: shouldFavorite }),
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "관심 문제 변경에 실패했습니다.");
    }
  }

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
    onWrongAnswers: (submittedDay, incoming, correctNos) => {
      setWrongNotes((current) => {
        const next = current.filter((note) =>
          !(note.day === submittedDay && (correctNos.includes(note.no) || incoming.some((item) => item.no === note.no))),
        );
        const merged = [...next];
        for (const item of incoming) {
          const index = merged.findIndex((note) => note.day === item.day && note.no === item.no);
          if (index >= 0) merged[index] = item;
          else merged.push(item);
        }
        localStorage.setItem("auction_365_wrong_daily5_v1", JSON.stringify(merged));
        return merged;
      });
    },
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
          favoriteIds={favoriteIds}
          onToggleFavorite={(question) => void toggleFavorite(question.id)}
          onSelectOption={selectOption}
        />
      )}

      <button type="button" className="wrong-notes-button" onClick={() => setWrongOpen(true)}>
        오답노트 ({wrongNotes.length})
      </button>
      {wrongOpen && (
        <section className="wrong-notes-panel" role="dialog" aria-modal="true" aria-label="오답노트">
          <div className="wrong-notes-heading">
            <h2>오답노트</h2>
            <button type="button" onClick={() => setWrongOpen(false)}>닫기</button>
          </div>
          {wrongNotes.length ? wrongNotes.map((note, index) => (
            <article key={`${note.day}-${note.no}-${index}`}>
              <strong>{note.day}일차 #{note.no}</strong>
              <p>{note.q}</p>
              <p>선택: {note.picked}</p>
              <p>정답: {note.ans}</p>
              {note.ex && <p>{note.ex}</p>}
            </article>
          )) : <p>저장된 오답이 없습니다.</p>}
        </section>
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
