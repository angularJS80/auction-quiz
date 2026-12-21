import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "../api";
import type { QuizQuestion } from "../types";

type QuestionsResponse = {
  ok: boolean;
  questions?: QuizQuestion[];
  error?: string;
};

type UseQuizQuestionsOptions = {
  day: number;
  category: "essential" | "anyone";
  difficulty: "rank" | "하" | "중" | "상";
  session: Session | null;
  userKey: string;
  onError: (message: string) => void;
  onStart: () => void;
};

export function useQuizQuestions({
  day,
  category,
  difficulty,
  session,
  userKey,
  onError,
  onStart,
}: UseQuizQuestionsOptions) {
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadQuestions() {
      setLoading(true);
      onStart();
      onError("");

      const headers: HeadersInit = {};
      if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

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
        const message = caught instanceof Error ? caught.message : "문제를 불러오지 못했습니다.";
        onError(message);
        setQuestions([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadQuestions();
    return () => controller.abort();
  }, [category, day, difficulty, onError, onStart, session?.access_token, userKey]);

  return { questions, setQuestions, loading };
}
