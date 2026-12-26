import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "../api";
import { getUserScopedStorageKey, QUIZ_STORAGE_KEYS } from "../auth";
import type { QuizQuestion } from "../types";
import {
  getLocalQuestions,
  selectLocalQuestions,
  upsertLocalQuestions,
} from "../utils/questionBank";

type QuestionsResponse = {
  ok: boolean;
  questions?: QuizQuestion[];
  error?: string;
  message?: string;
  allSolved?: boolean;
  hasNewQuestions?: boolean;
  rankDifficulty?: {
    applied?: boolean;
    description?: string;
    actualMix?: { easy?: number; medium?: number; hard?: number };
  };
};

type UseQuizQuestionsOptions = {
  day: number;
  category: "essential" | "anyone" | "favorites";
  difficulty: "rank" | "all" | "하" | "중" | "상";
  session: Session | null;
  userKey: string;
  favoriteIds: string[];
  onError: (message: string) => void;
  onStart: () => void;
  onHydrated?: (questions: QuizQuestion[]) => void;
  reloadKey: number;
  enabled?: boolean;
};

function applyLocalSubmissionState(
  list: QuizQuestion[],
  day: number,
  isFav: boolean,
  userKey: string,
): QuizQuestion[] {
  const safeUser = (userKey || "").trim();
  if (!safeUser) {
    return list.map((question) => (
      question.isSubmitted && typeof question.selectedOptionIndex === "number"
        ? question
        : {
          ...question,
          isSubmitted: false,
          selectedOptionIndex: undefined,
          selectedOption: undefined,
          submissionIsCorrect: undefined,
        }
    ));
  }
  try {
    const submitted = JSON.parse(
      localStorage.getItem(getUserScopedStorageKey(QUIZ_STORAGE_KEYS.submitted, safeUser)) || "{}",
    );
    const graded = JSON.parse(
      localStorage.getItem(getUserScopedStorageKey(QUIZ_STORAGE_KEYS.graded, safeUser)) || "{}",
    );
    return list.map((question) => {
      const storageKey = isFav ? `fav_${question.id}` : `${day}_${question.id}`;
      const selected = submitted?.[storageKey];
      const isGraded = Boolean(graded?.[storageKey]);
      if (question.isSubmitted && typeof question.selectedOptionIndex === "number") {
        return question;
      }
      if (!isGraded || typeof selected !== "number") {
        return {
          ...question,
          isSubmitted: false,
          selectedOptionIndex: undefined,
          selectedOption: undefined,
          submissionIsCorrect: undefined,
        };
      }
      return {
        ...question,
        isSubmitted: true,
        selectedOptionIndex: selected,
        selectedOption: question.options[selected],
        submissionIsCorrect: question.answer === selected,
      };
    });
  } catch {
    return list;
  }
}

function syncServerSubmissionsToLocalStorage(
  list: QuizQuestion[],
  day: number,
  isFav: boolean,
  userKey: string,
): boolean {
  const safeUser = (userKey || "").trim();
  if (!safeUser || !list.length) return false;
  try {
    const submittedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.submitted, safeUser);
    const gradedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.graded, safeUser);
    const submitted = JSON.parse(localStorage.getItem(submittedKey) || "{}");
    const graded = JSON.parse(localStorage.getItem(gradedKey) || "{}");
    let hydratedAny = false;
    for (const question of list) {
      if (!question.isSubmitted || typeof question.selectedOptionIndex !== "number") continue;
      const storageKey = isFav ? `fav_${question.id}` : `${day}_${question.id}`;
      submitted[storageKey] = question.selectedOptionIndex;
      graded[storageKey] = true;
      hydratedAny = true;
    }
    if (hydratedAny) {
      localStorage.setItem(submittedKey, JSON.stringify(submitted));
      localStorage.setItem(gradedKey, JSON.stringify(graded));
    }
    return hydratedAny;
  } catch {
    return false;
  }
}

export function useQuizQuestions({
  day,
  category,
  difficulty,
  session,
  userKey,
  favoriteIds,
  onError,
  onStart,
  onHydrated,
  reloadKey,
  enabled = true,
}: UseQuizQuestionsOptions) {
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [rankDifficulty, setRankDifficulty] = useState<QuestionsResponse["rankDifficulty"]>();
  const [serverMeta, setServerMeta] = useState<{ message: string; allSolved: boolean }>({
    message: "",
    allSolved: false,
  });
  const [dataSource, setDataSource] = useState<"local" | "backend" | null>(null);
  const favoriteIdsRef = useRef<string[]>(favoriteIds);
  favoriteIdsRef.current = favoriteIds;
  const onHydratedRef = useRef(onHydrated);
  onHydratedRef.current = onHydrated;

  useEffect(() => {
    if (!enabled) {
      setQuestions([]);
      setRankDifficulty(undefined);
      setServerMeta({ message: "", allSolved: false });
      setDataSource(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    async function loadQuestions() {
      setLoading(true);
      onStart();
      onError("");
      setServerMeta({ message: "", allSolved: false });

      const isFav = category === "favorites";

      // 1) Local-first lookup from IndexedDB (submission states are hydrated once on login via GET /api/submissions)
      const localBank = await getLocalQuestions();
      if (controller.signal.aborted) return;

      if (localBank.length > 0) {
        const localSelection = selectLocalQuestions(localBank, {
          day,
          category,
          difficulty,
          favoriteIds: favoriteIdsRef.current,
          limit: 5,
        });

        const canServeLocally = isFav
          ? favoriteIdsRef.current.length === 0 || localSelection.missingFavoriteIds.length === 0
          : localSelection.poolSize > 0 && localSelection.questions.length > 0;

        if (canServeLocally) {
          setRankDifficulty(undefined);
          setServerMeta({ message: "", allSolved: false });
          setDataSource("local");
          setQuestions(applyLocalSubmissionState(localSelection.questions, day, isFav, userKey));
          setLoading(false);
          return;
        }
      }

      // 2) Fallback to backend when local cache is empty or missing requested items
      const headers: HeadersInit = {};
      if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

      const params = new URLSearchParams({
        category: isFav ? "all" : category,
      });
      if (!isFav) {
        params.set("day", String(day));
        params.set("limit", "5");
        params.set("autoStudyInfo", "false");
        if (difficulty === "rank") {
          params.set("matchRank", "true");
          if (!session?.access_token && userKey) params.set("userKey", userKey);
        } else if (difficulty === "all") {
          params.set("matchRank", "false");
        } else if (difficulty === "하" || difficulty === "중" || difficulty === "상") {
          params.set("level", difficulty);
          params.set("matchRank", "false");
          if (!session?.access_token && userKey) params.set("userKey", userKey);
        } else {
          params.set("matchRank", "false");
        }
      }

      try {
        const data = await apiRequest<QuestionsResponse>(`/api/db/questions?${params}`, {
          headers,
          signal: controller.signal,
        });
        if (!data.ok) {
          throw new Error(data.error || "문제를 불러오지 못했습니다.");
        }
        const loadedQuestions = data.questions ?? [];
        if (loadedQuestions.length > 0) {
          void upsertLocalQuestions(loadedQuestions);
        }
        setRankDifficulty(isFav ? undefined : data.rankDifficulty);
        setServerMeta({
          message: typeof data.message === "string" ? data.message : "",
          allSolved: Boolean(data.allSolved),
        });
        setDataSource("backend");
        const favSet = new Set(favoriteIdsRef.current.map(String));
        const compatibleQuestions = isFav
          ? loadedQuestions.filter((question) => favSet.has(String(question.id)))
          : loadedQuestions;
        const hydratedAny = syncServerSubmissionsToLocalStorage(
          compatibleQuestions,
          day,
          isFav,
          userKey,
        );
        setQuestions(applyLocalSubmissionState(compatibleQuestions, day, isFav, userKey));
        if (hydratedAny) {
          onHydratedRef.current?.(compatibleQuestions);
        }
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
  }, [category, day, difficulty, enabled, onError, onStart, reloadKey, session?.access_token, userKey]);

  return { questions, setQuestions, loading, rankDifficulty, serverMeta, dataSource };
}

