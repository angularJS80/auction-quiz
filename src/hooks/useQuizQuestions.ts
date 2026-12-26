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

type WrongNoteTarget = {
  questionId?: string;
  day: number | string;
  no: number;
};

type UseQuizQuestionsOptions = {
  day: number;
  category: "essential" | "anyone" | "wrong" | "favorites";
  difficulty: "rank" | "all" | "하" | "중" | "상";
  session: Session | null;
  userKey: string;
  favoriteIds: string[];
  wrongNotes?: WrongNoteTarget[];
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
  wrongNotes = [],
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
  const wrongNotesRef = useRef<WrongNoteTarget[]>(wrongNotes);
  wrongNotesRef.current = wrongNotes;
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
      const isWrong = category === "wrong";
      const isCollection = isFav || isWrong;
      const wrongTargets = wrongNotesRef.current;

      if (isWrong && wrongTargets.length === 0) {
        setRankDifficulty(undefined);
        setServerMeta({ message: "", allSolved: false });
        setDataSource("local");
        setQuestions([]);
        setLoading(false);
        return;
      }

      // 1) Local-first lookup from IndexedDB (submission states are hydrated once on login via GET /api/submissions)
      const localBank = await getLocalQuestions();
      if (controller.signal.aborted) return;

      if (localBank.length > 0) {
        const localSelection = selectLocalQuestions(localBank, {
          day,
          category,
          difficulty,
          favoriteIds: favoriteIdsRef.current,
          wrongTargets,
          limit: 5,
        });

        const canServeLocally = isWrong
          ? (localSelection.missingWrongIds?.length ?? 0) === 0 && localSelection.questions.length > 0
          : isFav
            ? favoriteIdsRef.current.length === 0 || localSelection.missingFavoriteIds.length === 0
            : localSelection.poolSize > 0 && localSelection.questions.length > 0;

        if (canServeLocally) {
          setRankDifficulty(undefined);
          setServerMeta({ message: "", allSolved: false });
          setDataSource("local");
          if (isWrong) {
            setQuestions(
              localSelection.questions.map((question) => ({
                ...question,
                isSubmitted: false,
                selectedOptionIndex: undefined,
                selectedOption: undefined,
                submissionIsCorrect: undefined,
              })),
            );
          } else {
            setQuestions(applyLocalSubmissionState(localSelection.questions, day, isFav, userKey));
          }
          setLoading(false);
          return;
        }
      }

      // 2) Fallback to backend when local cache is empty or missing requested items
      const headers: HeadersInit = {};
      if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

      const params = new URLSearchParams({
        category: isCollection ? "all" : category,
      });
      if (!isCollection) {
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
      } else {
        params.set("limit", "500");
        params.set("autoStudyInfo", "false");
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
        setRankDifficulty(isCollection ? undefined : data.rankDifficulty);
        setServerMeta({
          message: typeof data.message === "string" ? data.message : "",
          allSolved: Boolean(data.allSolved),
        });
        setDataSource("backend");

        if (isWrong) {
          const mergedPool = [...localBank, ...loadedQuestions];
          let selection = selectLocalQuestions(mergedPool, {
            day,
            category: "wrong",
            difficulty,
            favoriteIds: favoriteIdsRef.current,
            wrongTargets,
          });
          if ((selection.missingWrongIds?.length ?? 0) > 0) {
            const extraResponses = await Promise.all(
              (selection.missingWrongIds ?? []).slice(0, 50).map((id) =>
                apiRequest<{ ok?: boolean; question?: QuizQuestion }>(
                  `/api/questions/${encodeURIComponent(id)}`,
                  { headers, signal: controller.signal },
                ).catch(() => null),
              ),
            );
            const extras = extraResponses
              .map((res) => res?.question)
              .filter((q): q is QuizQuestion => Boolean(q && q.id));
            if (extras.length > 0) {
              void upsertLocalQuestions(extras);
              selection = selectLocalQuestions([...mergedPool, ...extras], {
                day,
                category: "wrong",
                difficulty,
                favoriteIds: favoriteIdsRef.current,
                wrongTargets,
              });
            }
          }
          setQuestions(
            selection.questions.map((question) => ({
              ...question,
              isSubmitted: false,
              selectedOptionIndex: undefined,
              selectedOption: undefined,
              submissionIsCorrect: undefined,
            })),
          );
          return;
        }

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

