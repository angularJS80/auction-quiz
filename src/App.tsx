/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from "react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { apiRequest } from "./api";
import { getAnonymousUserKey, isAdminSession } from "./auth";
import { AppHeader } from "./components/AppHeader";
import { QuizView } from "./components/QuizView";
import { RankView } from "./components/RankView";
import { StatusAlerts } from "./components/StatusAlerts";
import { SubmitBar } from "./components/SubmitBar";
import type {
  LeaderboardUser,
  QuizQuestion,
} from "./types";

type QuestionsResponse = {
  ok: boolean;
  questions?: QuizQuestion[];
  error?: string;
};

type LeaderboardResponse = {
  ok: boolean;
  leaderboard?: LeaderboardUser[];
  error?: string;
};

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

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
  const [view, setView] = useState<"quiz" | "rank">("quiz");
  const [leaderboard, setLeaderboard] = useState<LeaderboardUser[]>([]);
  const [rankLoading, setRankLoading] = useState(false);
  const [resettingUserKey, setResettingUserKey] = useState("");

  const userKey = session?.user.id ?? anonymousUserKey;
  const isAdmin = isAdminSession(session);
  const effectiveAdminToken = isAdmin ? session?.access_token : "";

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
        matchRank: "false",
        userKey,
      });

      try {
        const data = await apiRequest<QuestionsResponse>(`/api/db/questions?${params}`, {
          headers,
          signal: controller.signal,
        });
        if (!data.ok) {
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

  useEffect(() => {
    if (view !== "rank") return;

    const controller = new AbortController();

    async function loadLeaderboard() {
      setRankLoading(true);
      setError("");

      try {
        const data = await apiRequest<LeaderboardResponse>("/api/rank/leaderboard?limit=100", {
          signal: controller.signal,
        });
        if (!data.ok) {
          throw new Error(data.error || "랭킹을 불러오지 못했습니다.");
        }
        setLeaderboard(data.leaderboard ?? []);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError(caught instanceof Error ? caught.message : "랭킹을 불러오지 못했습니다.");
        setLeaderboard([]);
      } finally {
        if (!controller.signal.aborted) setRankLoading(false);
      }
    }

    void loadLeaderboard();
    return () => controller.abort();
  }, [view]);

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
      const data = await apiRequest<{ ok?: boolean; error?: string }>("/api/grade", {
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
      if (!data.ok) {
        throw new Error(data.error || "답안 제출에 실패했습니다.");
      }

      setNotice("답안이 제출되었습니다.");
      setSelectedIndexes({});
      // Reload with the same identity so the server's submitted-answer fields are shown.
      const params = new URLSearchParams({
        day: String(day),
        limit: "5",
        matchRank: "false",
        userKey,
      });
      const reloadData = await apiRequest<QuestionsResponse>(`/api/db/questions?${params}`, { headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {} });
      if (reloadData.ok) setQuestions(reloadData.questions ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "답안 제출에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  async function resetUserActivity(targetUserKey: string) {
    if (!effectiveAdminToken) {
      setError("관리자 인증 토큰을 입력해 주세요.");
      return;
    }
    if (!window.confirm("이 사용자의 모든 활동을 회원가입 직후 상태로 초기화할까요?")) return;

    setResettingUserKey(targetUserKey);
    setError("");
    setNotice("");

    try {
      const data = await apiRequest<{ ok?: boolean; error?: string; message?: string }>("/api/admin/users/reset-activity", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${effectiveAdminToken}`,
        },
        body: JSON.stringify({ userKey: targetUserKey }),
      });
      if (!data.ok) {
        throw new Error(data.error || data.message || "사용자 활동 초기화에 실패했습니다.");
      }

      setNotice(data.message || "사용자 활동이 초기화되었습니다.");
      setLeaderboard((current) => current.map((user) => (
        user.userKey === targetUserKey
          ? { ...user, totalPoints: 0, currentStreak: 0, longestStreak: 0, totalAnswered: 0, totalCorrect: 0, accuracyRate: 0 }
          : user
      )));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "사용자 활동 초기화에 실패했습니다.");
    } finally {
      setResettingUserKey("");
    }
  }

  return (
    <main className="quiz-page">
      <AppHeader
        view={view}
        day={day}
        onViewChange={setView}
        onDayChange={changeDay}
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
