/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import {
  clearLegacyUnscopedQuizStorage,
  clearPendingGuestUserKey,
  clearUserQuizStorage,
  getAnonymousUserKey,
  getGuestNickname,
  getPendingGuestUserKey,
  getSavedGuestNickname,
  getUserScopedStorageKey,
  hasIssuedAnonymousSession,
  isAdminSession,
  isAnonymousNicknameConfirmed,
  isAnonymousSession,
  markAnonymousSessionIssued,
  QUIZ_STORAGE_KEYS,
  setPendingGuestUserKey,
} from "./auth";
import { AppHeader } from "./components/AppHeader";
import { QuizView } from "./components/QuizView";
import { RankView } from "./components/RankView";
import { StatusAlerts } from "./components/StatusAlerts";
import { AdminView } from "./components/AdminView";
import { AdminAutomationView } from "./components/AdminAutomationView";
import { AdminVersionView } from "./components/AdminVersionView";
import { DiagnosisView } from "./components/DiagnosisView";
import { CreateQuestionView } from "./components/CreateQuestionView";
import { CommentsModal, type CommentItem } from "./components/CommentsModal";
import { TierUpModal } from "./components/TierUpModal";
import { PointGainToast } from "./components/PointGainToast";
import { WrongNotesModal, type WrongNoteItem } from "./components/WrongNotesModal";
import {
  extractLevelNumber,
  normalizeRankTiers,
  resolveRankTierState,
  stripLevelPrefix,
  type PointGainEventData,
  type RankSnapshot,
  type TierUpEventData,
} from "./utils/rankTier";
import {
  apiRequest,
  deleteWrongSubmission,
  deleteWrongSubmissions,
  getAdMode,
  getUserSubmissions,
  mergeGuestAccount,
  resetOwnSubmissions,
  updateStudyStartDate,
  type AdModeResponse,
} from "./api";
import {
  getCurriculumDayFromDate,
  getKstDateString,
  getStoredStartDate,
  setStoredStartDate,
} from "./utils/dateUtils";
import { supabase, useSupabaseAuth } from "./hooks/useSupabaseSession";
import { useQuizQuestions } from "./hooks/useQuizQuestions";
import { useLeaderboard } from "./hooks/useLeaderboard";
import { useSubmitAnswers } from "./hooks/useSubmitAnswers";
import { useResetUserActivity } from "./hooks/useResetUserActivity";
import { useAndroidFcm } from "./hooks/useAndroidFcm";
import { useAndroidSubscriptionSync } from "./hooks/useAndroidSubscriptionSync";
import { useDayProgress } from "./hooks/useDayProgress";
import { useAuctionQuizAds } from "./hooks/useAuctionQuizAds";
import { useNetworkStatus } from "./hooks/useNetworkStatus";
import { useWebAppReady } from "./hooks/useWebAppReady";
import { useAppVersionCheck } from "./hooks/useAppVersionCheck";
import {
  isAndroidWebViewContext,
  useAndroidBackListener,
  useBackAction,
} from "./hooks/useAndroidBackHandler";
import {
  hasNativeExternalBrowserBridge,
  isExternalHttpUrl,
  openExternalUrl,
} from "./utils/externalLink";
import {
  normalizePushIntent,
  useAuctionQuizPush,
  type NormalizedPushIntent,
} from "./hooks/useAuctionQuizPush";
import {
  findLocalQuestion,
  getBankMeta,
  getLocalQuestionCount,
  getLocalQuestions,
  needsDailySync,
  syncQuestionBank,
  upsertLocalQuestions,
  type QuestionBankMeta,
} from "./utils/questionBank";
import type {
  QuizCategory,
  QuizQuestion,
  QuizSolveMode,
} from "./types";

type PendingPointGainReason =
  | {
      type: "quiz";
      category: QuizCategory;
      solveMode: QuizSolveMode;
      correctCount: number;
      wrongCount: number;
      answeredCount: number;
    }
  | {
      type: "comment";
      tag: string;
      reasonPrefix: string;
    }
  | {
      type: "custom";
      tag: string;
      reason: string;
    };

function resolvePointGainReason(
  pending: PendingPointGainReason | null,
  delta: number,
  rankMe: RankSnapshot,
): { reason: string; tag: string } {
  if (pending?.type === "comment") {
    return {
      tag: pending.tag || "의견 작성 보상!",
      reason: `${pending.reasonPrefix || "의견 작성 참여 보상"}으로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
    };
  }

  if (pending?.type === "custom") {
    return {
      tag: pending.tag,
      reason: pending.reason,
    };
  }

  if (pending?.type === "quiz") {
    const { category, solveMode, correctCount } = pending;
    if (solveMode === "review" || category === "wrong") {
      if (correctCount > 0) {
        return {
          tag: "오답복습 정답!",
          reason: `오답복습 정답(${correctCount}문항) 보상으로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
        };
      }
      return {
        tag: "오답복습 달성!",
        reason: `오답복습 완료 보상으로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
      };
    }

    const isGoalCompleted = Boolean(rankMe.today?.goalCompleted);
    const quizPrefix = category === "practice" ? "연습 문제" : category === "anyone" ? "누구나 문제" : "일일 문제";
    if (correctCount === 5) {
      return {
        tag: isGoalCompleted ? "올클리어 & 목표 달성!" : "5문항 올클리어!",
        reason: isGoalCompleted
          ? `${quizPrefix} 5문항 올클리어 & 일일 목표 완주로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`
          : `${quizPrefix} 5문항 모두 정답으로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
      };
    }

    if (correctCount > 0) {
      return {
        tag: isGoalCompleted ? "일일 목표 완주!" : "퀴즈 정답 달성!",
        reason: isGoalCompleted
          ? `${quizPrefix} ${correctCount}문항 정답 & 일일 완주로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`
          : `${quizPrefix} ${correctCount}문항 정답 보너스로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
      };
    }

    if (isGoalCompleted) {
      return {
        tag: "일일 완주 달성!",
        reason: `일일 5문제 완주 보너스로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
      };
    }

    return {
      tag: "퀴즈 풀이 참여!",
      reason: `${quizPrefix} 풀이 참여 보너스로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
    };
  }

  if (delta === 10) {
    return {
      tag: "참여 보상!",
      reason: `의견 작성 참여 또는 연속 학습으로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
    };
  }
  if (delta === 2) {
    return {
      tag: "오답복습 정답!",
      reason: `오답복습 정답 보상으로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
    };
  }
  if (delta >= 100) {
    return {
      tag: "일일 목표 달성!",
      reason: `일일 목표 완주 & 퀴즈 정답 보너스로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
    };
  }
  if (delta >= 20) {
    return {
      tag: "퀴즈 정답 보너스!",
      reason: `퀴즈 정답 보너스로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
    };
  }

  return {
    tag: "학습 달성!",
    reason: `학습 활동 달성으로 ${delta.toLocaleString("ko-KR")}P를 획득하셨습니다!!`,
  };
}

export default function App() {
  const [day, setDay] = useState(() => {
    const saved = Number.parseInt(localStorage.getItem("auction_quiz_active_day_v1") || "1", 10);
    return Number.isInteger(saved) && saved >= 1 && saved <= 365 ? saved : 1;
  });
  const [practiceRound, setPracticeRound] = useState(() => {
    const saved = Number.parseInt(localStorage.getItem("auction_quiz_active_practice_round_v1") || "1", 10);
    return Number.isInteger(saved) && saved >= 1 && saved <= 365 ? saved : 1;
  });
  const [practiceQuestionCount, setPracticeQuestionCount] = useState(0);
  const [selectedIndexes, setSelectedIndexes] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [category, setCategory] = useState<QuizCategory>("essential");
  const [difficulty, setDifficulty] = useState<"rank" | "all" | "하" | "중" | "상">(() => {
    const saved = localStorage.getItem("auction_365_quiz_diff_mode_v1");
    return saved === "rank" || saved === "all" || saved === "하" || saved === "중" || saved === "상" ? saved : "rank";
  });
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [quizReloadKey, setQuizReloadKey] = useState(0);
  const [quizResetSignal, setQuizResetSignal] = useState(0);
  const [bankMeta, setBankMeta] = useState<QuestionBankMeta | null>(() => getBankMeta());
  const [bankSyncing, setBankSyncing] = useState(false);
  const [bankSyncMessage, setBankSyncMessage] = useState("");
  const [bankSyncError, setBankSyncError] = useState("");
  const questionsCountRef = useRef(0);
  const [rankRules, setRankRules] = useState<Record<string, unknown> | null>(null);
  const [rankMe, setRankMe] = useState<RankSnapshot | null>(null);
  const [tierUpEvent, setTierUpEvent] = useState<TierUpEventData | null>(null);
  const [pointGainEvent, setPointGainEvent] = useState<PointGainEventData | null>(null);
  const [headerExpOverride, setHeaderExpOverride] = useState<{
    tierLabel?: string;
    pct: number;
    label: string;
    isMax?: boolean;
    isCelebrating100?: boolean;
  } | null>(null);
  const baselineTierRef = useRef<{ userKey: string; tierIndex: number } | null>(null);
  const baselinePointsRef = useRef<{ userKey: string; totalPoints: number } | null>(null);
  const recentPointGainRef = useRef<{ userKey: string; totalPoints: number; delta: number } | null>(null);
  const pendingPointReasonRef = useRef<PendingPointGainReason | null>(null);
  const pointGainSeqRef = useRef(0);
  const pointGainTimerRef = useRef<number | null>(null);
  const levelUpTimersRef = useRef<number[]>([]);
  const [profileNickname, setProfileNickname] = useState("");
  const [needsNickname, setNeedsNickname] = useState(false);
  const [studyStartDate, setStudyStartDate] = useState<string | null>(null);
  const [todayDayNumber, setTodayDayNumber] = useState<number | null>(null);
  const [kstTodayStr, setKstTodayStr] = useState<string>(() => getKstDateString());
  const [wrongOpen, setWrongOpen] = useState(false);
  const [activeCommentQuestion, setActiveCommentQuestion] = useState<QuizQuestion | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentContent, setCommentContent] = useState("");
  const [replyParentId, setReplyParentId] = useState<string | number | null>(null);
  const [highlightCommentId, setHighlightCommentId] = useState<string | number | null>(null);
  const [highlightReplyId, setHighlightReplyId] = useState<string | number | null>(null);
  const [focusQuestionId, setFocusQuestionId] = useState<string | null>(null);
  const [focusQuestionSignal, setFocusQuestionSignal] = useState(0);
  const [pushBanner, setPushBanner] = useState<{ id: string; intent: NormalizedPushIntent } | null>(null);
  const recentPushRef = useRef<Map<string, number>>(new Map());
  const [wrongNotes, setWrongNotes] = useState<WrongNoteItem[]>([]);
  const [wrongAddedDelta, setWrongAddedDelta] = useState(0);
  const { session, authSyncing, authReady, authError } = useSupabaseAuth();
  const fcm = useAndroidFcm(session);
  const [anonymousUserKey] = useState(getAnonymousUserKey);
  const [savedGuestNickname, setSavedGuestNickname] = useState(getSavedGuestNickname);
  const [confirmedNicknameUserId, setConfirmedNicknameUserId] = useState("");
  const [anonIssuing, setAnonIssuing] = useState(false);
  const [loginOpenSignal, setLoginOpenSignal] = useState(0);
  const [includeInactiveUsers, setIncludeInactiveUsers] = useState(false);
  const [adMode, setAdMode] = useState<AdModeResponse | null>(null);
  const [adModeRefreshKey, setAdModeRefreshKey] = useState(0);
  const network = useNetworkStatus();
  const [view, setView] = useState<"quiz" | "rank" | "diagnosis" | "admin" | "automation" | "version" | "create">("quiz");
  const [automationTarget, setAutomationTarget] = useState<{ tab: "ai-auto" | "billing" | "orders"; seq: number }>({
    tab: "ai-auto",
    seq: 0,
  });
  const prevViewRef = useRef(view);
  const ads = useAuctionQuizAds(undefined, adMode);
  const effectiveGuestNickname = savedGuestNickname || getGuestNickname(anonymousUserKey);
  const hasAccessToken = Boolean(session?.access_token);
  const isAnonymous = isAnonymousSession(session);
  const onboardingTempNickname = String(
    (session?.user.user_metadata?.nickname as string | undefined) || "",
  ).trim() || savedGuestNickname || getGuestNickname(session?.user.id || anonymousUserKey);
  const needsOnboardingNickname = Boolean(
    authReady &&
      hasAccessToken &&
      isAnonymous &&
      confirmedNicknameUserId !== session?.user.id &&
      !isAnonymousNicknameConfirmed(session),
  );
  const canAccessQuiz = authReady && hasAccessToken && !needsOnboardingNickname;
  useAndroidSubscriptionSync({
    accessToken: session?.access_token,
    enabled: canAccessQuiz,
  });
  const requireAuth = authReady && !anonIssuing && !canAccessQuiz;
  const userKey = session?.user.id ?? anonymousUserKey;
  const activeUserKey = session?.user.id ?? "";
  const [syncedSubmissionsUserKey, setSyncedSubmissionsUserKey] = useState("");
  const [solveModeMap, setSolveModeMap] = useState<Record<string, QuizSolveMode>>({});
  const activeDay = category === "practice" ? practiceRound : day;
  const currentSetKey = category === "favorites" ? "favorites" : category === "wrong" ? "wrong" : `${category}:${activeDay}`;
  const currentSolveMode: QuizSolveMode = solveModeMap[currentSetKey] ?? "normal";
  const effectiveSolveMode: QuizSolveMode = category === "wrong" ? "review" : currentSolveMode;

  useEffect(() => {
    if (!userKey) {
      setSolveModeMap({});
      return;
    }
    try {
      const storageKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.solveModes, userKey);
      const parsed = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const sanitized: Record<string, QuizSolveMode> = {};
        for (const [key, val] of Object.entries(parsed)) {
          if (val === "retry" || val === "review") sanitized[key] = val;
        }
        setSolveModeMap(sanitized);
      } else {
        setSolveModeMap({});
      }
    } catch {
      setSolveModeMap({});
    }
  }, [userKey]);

  const updateSetSolveMode = useCallback((setKey: string, mode: QuizSolveMode | null) => {
    setSolveModeMap((current) => {
      const next = { ...current };
      if (!mode || mode === "normal") {
        delete next[setKey];
      } else {
        next[setKey] = mode;
      }
      if (userKey) {
        try {
          const storageKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.solveModes, userKey);
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors.
        }
      }
      return next;
    });
  }, [userKey]);
  useEffect(() => {
    if (!activeUserKey) {
      setWrongNotes([]);
      setWrongAddedDelta(0);
      setSyncedSubmissionsUserKey("");
      return;
    }
    try {
      const storageKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.wrong, activeUserKey);
      const parsed = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (!Array.isArray(parsed)) {
        setWrongNotes([]);
        return;
      }
      setWrongNotes(
        parsed
          .filter((note) => note && typeof note === "object")
          .map((note) => ({
            questionId: typeof note.questionId === "string" && note.questionId ? note.questionId : undefined,
            day: Number(note.day) || 0,
            no: Number(note.no) || 0,
            q: String(note.q || ""),
            picked: String(note.picked || ""),
            ans: String(note.ans || ""),
            ex: typeof note.ex === "string" ? note.ex : undefined,
          }))
          .filter((note) => note.no > 0),
      );
    } catch {
      setWrongNotes([]);
    }
    setWrongAddedDelta(0);
  }, [activeUserKey]);
  useEffect(() => {
    if (!canAccessQuiz || !session?.access_token || !activeUserKey) return;
    if (syncedSubmissionsUserKey === activeUserKey) return;

    let hasLocalSubmissionCache = false;
    try {
      const submittedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.submitted, activeUserKey);
      const gradedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.graded, activeUserKey);
      hasLocalSubmissionCache =
        localStorage.getItem(submittedKey) !== null && localStorage.getItem(gradedKey) !== null;
    } catch {
      hasLocalSubmissionCache = false;
    }
    if (hasLocalSubmissionCache) {
      setSyncedSubmissionsUserKey(activeUserKey);
      return;
    }

    let active = true;
    async function hydrateUserSubmissions() {
      try {
        const res = await getUserSubmissions({ accessToken: session!.access_token });
        if (!active) return;
        const rows = Array.isArray(res.submissions) ? res.submissions : [];
        const submittedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.submitted, activeUserKey);
        const gradedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.graded, activeUserKey);
        const wrongKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.wrong, activeUserKey);

        const submitted: Record<string, number> = {};
        const graded: Record<string, boolean> = {};
        for (const item of rows) {
          if (!item?.questionId || !Number.isInteger(item.day) || item.day < 1) continue;
          const storageKey = `${item.day}_${item.questionId}`;
          if (typeof item.selectedOptionIndex === "number") {
            submitted[storageKey] = item.selectedOptionIndex;
          }
          graded[storageKey] = true;
        }
        try {
          localStorage.setItem(submittedKey, JSON.stringify(submitted));
          localStorage.setItem(gradedKey, JSON.stringify(graded));
        } catch {
          // Ignore storage quota errors.
        }

        // Restore wrong notes from server submissions when local wrong-note storage is absent (e.g. cleared localStorage / new device).
        if (localStorage.getItem(wrongKey) === null && rows.some((item) => item.isCorrect === false)) {
          try {
            const localBank = await getLocalQuestions();
            if (!active) return;
            const byId = new Map(localBank.map((question) => [String(question.id), question]));
            const restored: WrongNoteItem[] = [];
            const seen = new Set<string>();
            for (const item of rows) {
              if (item.isCorrect !== false) continue;
              const q = byId.get(String(item.questionId));
              if (!q || !q.no) continue;
              const dedupeKey = `${item.day}_${q.no}`;
              if (seen.has(dedupeKey)) continue;
              seen.add(dedupeKey);
              const pickedIndex = typeof item.selectedOptionIndex === "number" ? item.selectedOptionIndex : -1;
              restored.push({
                questionId: String(q.id),
                day: item.day,
                no: q.no,
                q: q.q,
                picked: pickedIndex >= 0 ? (q.options[pickedIndex] ?? "") : "",
                ans: typeof q.answer === "number" ? (q.options[q.answer] ?? "") : "",
                ex: q.explain,
              });
            }
            if (restored.length > 0) {
              localStorage.setItem(wrongKey, JSON.stringify(restored));
              setWrongNotes(restored);
            }
          } catch {
            // Skip wrong-note hydration if local question bank is unavailable.
          }
        }
      } catch {
        // Keep existing local submission records when offline or endpoint fails.
      } finally {
        if (active) {
          setSyncedSubmissionsUserKey(activeUserKey);
          refreshDayProgressRef.current();
          setQuizReloadKey((current) => current + 1);
        }
      }
    }

    void hydrateUserSubmissions();
    return () => {
      active = false;
    };
  }, [canAccessQuiz, session?.access_token, activeUserKey, syncedSubmissionsUserKey]);
  const isAdmin = isAdminSession(session);
  const effectiveAdminToken = isAdmin ? session?.access_token : "";
  const anonInitAttemptedRef = useRef(false);
  const autoModalKeyRef = useRef("");
  const pendingPushIntentRef = useRef<NormalizedPushIntent | null>(null);
  const canAccessQuizRef = useRef(canAccessQuiz);
  canAccessQuizRef.current = canAccessQuiz;
  const executePushIntentRef = useRef<((intent: NormalizedPushIntent) => Promise<void>) | null>(null);
  const questionsRef = useRef<QuizQuestion[]>([]);
  const lastRootBackAtRef = useRef(0);
  const exitHintTimerRef = useRef<number | null>(null);
  const openAuthModal = useCallback(() => {
    setLoginOpenSignal((current) => current + 1);
  }, []);

  useAndroidBackListener({ historyGuardEnabled: authReady });

  useBackAction(40, canAccessQuiz && view !== "quiz", () => {
    setView("quiz");
    return true;
  });

  useBackAction(10, true, () => {
    const canExitNative =
      typeof window !== "undefined" &&
      (typeof window.AuctionQuizApp?.exitApp === "function" || isAndroidWebViewContext());
    if (!canExitNative) {
      return false;
    }
    const now = Date.now();
    if (now - lastRootBackAtRef.current < 2000) {
      if (exitHintTimerRef.current !== null) {
        window.clearTimeout(exitHintTimerRef.current);
        exitHintTimerRef.current = null;
      }
      lastRootBackAtRef.current = 0;
      setNotice("");
      if (typeof window.AuctionQuizApp?.exitApp === "function") {
        window.AuctionQuizApp.exitApp();
        return true;
      }
      return false;
    }
    lastRootBackAtRef.current = now;
    setNotice("한 번 더 누르면 앱이 종료됩니다.");
    if (exitHintTimerRef.current !== null) {
      window.clearTimeout(exitHintTimerRef.current);
    }
    exitHintTimerRef.current = window.setTimeout(() => {
      exitHintTimerRef.current = null;
      setNotice((prev) => (prev === "한 번 더 누르면 앱이 종료됩니다." ? "" : prev));
    }, 2000);
    return true;
  });

  useEffect(() => {
    return () => {
      if (exitHintTimerRef.current !== null) {
        window.clearTimeout(exitHintTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!hasNativeExternalBrowserBridge() && !isAndroidWebViewContext()) return;
    const handleAnchorClick = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (!isExternalHttpUrl(anchor.href) && anchor.target !== "_blank") return;
      if (openExternalUrl(anchor.href)) {
        event.preventDefault();
      }
    };
    document.addEventListener("click", handleAnchorClick);
    return () => document.removeEventListener("click", handleAnchorClick);
  }, []);

  useEffect(() => {
    if (!canAccessQuiz || !session?.access_token) {
      try {
        const localFavorites = JSON.parse(localStorage.getItem(`auction_365_favs_${anonymousUserKey}`) || "[]");
        if (Array.isArray(localFavorites)) setFavoriteIds(localFavorites.map(String));
      } catch {
        setFavoriteIds([]);
      }
      return;
    }
    void apiRequest<{ favoriteIds?: string[] }>("/api/favorites", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    }).then((data) => {
      const ids = (data.favoriteIds ?? []).map(String);
      setFavoriteIds(ids);
      localStorage.setItem(`auction_365_favs_${session.user.id}`, JSON.stringify(ids));
    }).catch(() => {});
  }, [canAccessQuiz, session?.access_token, session?.user.id, anonymousUserKey]);

  useEffect(() => {
    if (!authReady) return;
    if (session) {
      if (isAnonymousSession(session)) {
        markAnonymousSessionIssued();
      }
      return;
    }
    if (!supabase || hasIssuedAnonymousSession() || anonInitAttemptedRef.current) {
      return;
    }
    anonInitAttemptedRef.current = true;
    setAnonIssuing(true);
    const tempNick = getGuestNickname(anonymousUserKey);
    void supabase.auth
      .signInAnonymously({
        options: {
          data: { nickname: tempNick, nickname_confirmed: false },
        },
      })
      .then(({ data, error: anonError }) => {
        if (data.session?.access_token) {
          markAnonymousSessionIssued();
          return;
        }
        if (anonError) {
          setError("게스트 세션을 발급하지 못했습니다. 카카오·소셜 또는 닉네임으로 시작해 주세요.");
        }
      })
      .catch(() => {
        setError("게스트 세션을 발급하지 못했습니다. 카카오·소셜 또는 닉네임으로 시작해 주세요.");
      })
      .finally(() => {
        setAnonIssuing(false);
      });
  }, [authReady, session, anonymousUserKey]);

  useEffect(() => {
    if (!authReady || anonIssuing) return;
    if (canAccessQuiz) {
      autoModalKeyRef.current = "";
      return;
    }
    setActiveCommentQuestion(null);
    setWrongOpen(false);
    setPushBanner(null);
    setView("quiz");
    const modalKey = needsOnboardingNickname ? `onboarding:${session?.user.id || ""}` : "login";
    if (autoModalKeyRef.current !== modalKey) {
      autoModalKeyRef.current = modalKey;
      openAuthModal();
    }
  }, [authReady, anonIssuing, canAccessQuiz, needsOnboardingNickname, session?.user.id, openAuthModal]);

  useEffect(() => {
    if (!canAccessQuiz) return;
    void apiRequest<Record<string, unknown>>("/api/rank/tiers").then(setRankRules).catch(() => {});
  }, [canAccessQuiz]);

  const refreshRankMe = useCallback(() => {
    if (!canAccessQuiz || !session?.access_token) return;
    void apiRequest<{ rank?: typeof rankMe }>(
      "/api/rank/me",
      { headers: { Authorization: `Bearer ${session.access_token}` } },
    ).then((data) => setRankMe(data.rank ?? null)).catch(() => {});
  }, [canAccessQuiz, session?.access_token]);

  useEffect(() => {
    if (!canAccessQuiz || !session?.access_token) {
      setRankMe(null);
      return;
    }
    void apiRequest<{ rank?: typeof rankMe }>(
      "/api/rank/me",
      { headers: { Authorization: `Bearer ${session.access_token}` } },
    ).then((data) => setRankMe(data.rank ?? null)).catch(() => setRankMe(null));
  }, [canAccessQuiz, session?.access_token]);

  useEffect(() => {
    return () => {
      levelUpTimersRef.current.forEach((id) => window.clearTimeout(id));
      levelUpTimersRef.current = [];
      if (pointGainTimerRef.current !== null) {
        window.clearTimeout(pointGainTimerRef.current);
        pointGainTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!activeUserKey || !rankMe) {
      baselinePointsRef.current = null;
      recentPointGainRef.current = null;
      baselineTierRef.current = null;
      if (pointGainTimerRef.current !== null) {
        window.clearTimeout(pointGainTimerRef.current);
        pointGainTimerRef.current = null;
      }
      setPointGainEvent(null);
      setHeaderExpOverride(null);
      setTierUpEvent(null);
      return;
    }

    if (typeof rankMe.totalPoints === "number" && Number.isFinite(rankMe.totalPoints)) {
      const currentPoints = Math.max(0, Number(rankMe.totalPoints));
      const prevPoints = baselinePointsRef.current;
      if (!prevPoints || prevPoints.userKey !== activeUserKey) {
        baselinePointsRef.current = { userKey: activeUserKey, totalPoints: currentPoints };
        recentPointGainRef.current = null;
      } else if (currentPoints < prevPoints.totalPoints) {
        baselinePointsRef.current = { userKey: activeUserKey, totalPoints: currentPoints };
        recentPointGainRef.current = null;
        if (pointGainTimerRef.current !== null) {
          window.clearTimeout(pointGainTimerRef.current);
          pointGainTimerRef.current = null;
        }
        setPointGainEvent(null);
      } else {
        const delta = currentPoints - prevPoints.totalPoints;
        if (delta > 0) {
          baselinePointsRef.current = { userKey: activeUserKey, totalPoints: currentPoints };
          recentPointGainRef.current = {
            userKey: activeUserKey,
            totalPoints: currentPoints,
            delta,
          };
          const { reason, tag } = resolvePointGainReason(
            pendingPointReasonRef.current,
            delta,
            rankMe,
          );
          pendingPointReasonRef.current = null;
          pointGainSeqRef.current += 1;
          const gainId = pointGainSeqRef.current;
          setPointGainEvent({
            id: gainId,
            delta,
            totalPoints: currentPoints,
            reason,
            tag,
          });
          if (pointGainTimerRef.current !== null) {
            window.clearTimeout(pointGainTimerRef.current);
          }
          pointGainTimerRef.current = window.setTimeout(() => {
            setPointGainEvent((current) => (current?.id === gainId ? null : current));
            pointGainTimerRef.current = null;
          }, 3300);
        }
      }
    }

    if (!rankRules) return;
    const resolved = resolveRankTierState(rankMe, rankRules);
    if (!resolved) return;

    const prev = baselineTierRef.current;
    if (!prev || prev.userKey !== activeUserKey) {
      baselineTierRef.current = { userKey: activeUserKey, tierIndex: resolved.tierIndex };
      return;
    }

    if (resolved.tierIndex < prev.tierIndex) {
      baselineTierRef.current = { userKey: activeUserKey, tierIndex: resolved.tierIndex };
      setHeaderExpOverride(null);
      setTierUpEvent(null);
      return;
    }

    if (resolved.tierIndex > prev.tierIndex) {
      const tiers = normalizeRankTiers(rankRules);
      const prevTierRule = tiers[prev.tierIndex];
      const prevLabel = String(prevTierRule?.label || prevTierRule?.key || `Lv${prev.tierIndex + 1}`);
      baselineTierRef.current = { userKey: activeUserKey, tierIndex: resolved.tierIndex };

      const matchingGain =
        recentPointGainRef.current &&
        recentPointGainRef.current.userKey === activeUserKey &&
        recentPointGainRef.current.totalPoints === resolved.totalPoints
          ? recentPointGainRef.current.delta
          : undefined;
      recentPointGainRef.current = null;

      levelUpTimersRef.current.forEach((id) => window.clearTimeout(id));
      levelUpTimersRef.current = [];

      // Phase 1: Keep previous tier badge while filling EXP bar smoothly to 100%.
      setHeaderExpOverride({
        tierLabel: prevLabel,
        pct: 100,
        label: "100%",
        isCelebrating100: true,
      });

      const celebrationData: TierUpEventData = {
        previousTierLabel: prevLabel,
        previousTierTitle: stripLevelPrefix(prevLabel),
        newLevelNumber: resolved.levelNumber,
        newTierKey: resolved.tierKey,
        newTierLabel: resolved.tierLabel,
        newTierTitle: resolved.tierTitle,
        totalPoints: resolved.totalPoints,
        earnedPoints: matchingGain,
        nextTierLabel: resolved.nextTierLabel,
        nextTierPct: resolved.pct,
        nextTierRemaining: resolved.remainingPoints,
        isMax: resolved.isMax,
      };

      // Phase 2: Pop the Tier-Up celebration modal, switch to the new tier, and reset gauge to 0% -> new pct%.
      const phase2Timer = window.setTimeout(() => {
        setTierUpEvent(celebrationData);
        setHeaderExpOverride({
          tierLabel: resolved.tierLabel,
          pct: 0,
          label: resolved.isMax ? "MAX" : "0%",
          isMax: resolved.isMax,
        });
        const resetTimer = window.setTimeout(() => {
          setHeaderExpOverride(null);
        }, 120);
        levelUpTimersRef.current.push(resetTimer);
      }, 520);

      levelUpTimersRef.current.push(phase2Timer);
    }
  }, [activeUserKey, rankMe, rankRules]);

  useEffect(() => {
    if (!canAccessQuiz || !session?.access_token) {
      setProfileNickname("");
      setNeedsNickname(false);
      setStudyStartDate(null);
      setTodayDayNumber(null);
      return;
    }
    void apiRequest<{
      nickname?: string;
      displayName?: string;
      needsNickname?: boolean;
      suggestedNickname?: string;
      studyStartDate?: string | null;
      study_start_date?: string | null;
      todayDayNumber?: number | null;
    }>(
      "/api/me",
      { headers: { Authorization: `Bearer ${session.access_token}` } },
    ).then((me) => {
      const nextNick = String(me.nickname || me.displayName || "").trim();
      setProfileNickname(nextNick);
      setNeedsNickname(Boolean(me.needsNickname));
      const serverStart = me.studyStartDate || me.study_start_date;
      if (typeof serverStart === "string" && /^\d{4}-\d{2}-\d{2}$/.test(serverStart)) {
        setStudyStartDate(serverStart);
        setStoredStartDate(serverStart, session.user.id);
      }
      if (typeof me.todayDayNumber === "number" && Number.isFinite(me.todayDayNumber)) {
        setTodayDayNumber(me.todayDayNumber);
      }
    }).catch(() => {
      const metaNick = String((session.user.user_metadata?.nickname as string | undefined) || "").trim();
      setProfileNickname(metaNick);
      setNeedsNickname(false);
    });
  }, [canAccessQuiz, session?.access_token, session?.user.id, session?.user.user_metadata?.nickname]);

  useEffect(() => {
    const prevView = prevViewRef.current;
    prevViewRef.current = view;
    if (
      (view === "quiz" || view === "diagnosis" || view === "rank") &&
      (prevView === "automation" || prevView === "rank")
    ) {
      setAdModeRefreshKey((current) => current + 1);
    }
  }, [view]);

  const activeBannerConfig =
    canAccessQuiz && ads.isTypeAllowed("banner")
      ? view === "diagnosis"
        ? { placement: "diagnosis_top", position: "top" as const }
        : view === "rank"
          ? { placement: "rank_bottom", position: "bottom" as const }
          : null
      : null;
  const activeBannerPlacement = activeBannerConfig?.placement ?? "";
  const activeBannerPosition = activeBannerConfig?.position ?? "top";
  const showBanner = ads.showBanner;
  const hideBanner = ads.hideBanner;

  useEffect(() => {
    if (!activeBannerPlacement) {
      hideBanner();
      return;
    }
    showBanner(activeBannerPosition, activeBannerPlacement);
    return () => {
      hideBanner(activeBannerPosition);
    };
  }, [activeBannerPlacement, activeBannerPosition, showBanner, hideBanner]);

  useEffect(() => {
    if (!canAccessQuiz || !session?.access_token) {
      setAdMode(null);
      return;
    }
    let active = true;
    void getAdMode(false, {
      accessToken: session.access_token,
      userKey: session.user.id,
    })
      .then((data) => {
        if (active) setAdMode(data);
      })
      .catch(() => {
        if (active) setAdMode(null);
      });
    return () => {
      active = false;
    };
  }, [canAccessQuiz, session?.access_token, session?.user.id, adModeRefreshKey]);

  useEffect(() => {
    if (!session?.access_token) return;
    if (isAnonymousSession(session)) {
      setPendingGuestUserKey(session.user.id);
      return;
    }
    const pendingKey = getPendingGuestUserKey();
    if (!pendingKey || pendingKey === session.user.id) {
      if (pendingKey === session.user.id) clearPendingGuestUserKey();
      return;
    }
    let active = true;
    mergeGuestAccount(session.access_token, pendingKey)
      .then((res) => {
        clearPendingGuestUserKey();
        if (!active) return;
        const m = res.merged;
        const hasMergedData = Boolean(
          m && ((m.submissions ?? 0) > 0 || (m.favorites ?? 0) > 0 || (m.comments ?? 0) > 0 || m.rank),
        );
        if (hasMergedData) {
          setNotice("이전 게스트 학습 기록이 로그인 계정으로 병합되었습니다.");
          if (m?.transferredNickname) {
            setProfileNickname(m.transferredNickname);
            setNeedsNickname(false);
          }
          refreshDayProgress();
        }
      })
      .catch(() => {
        // Clear to avoid retry loops if the previous key is not mergeable (e.g. permanent/admin account).
        clearPendingGuestUserKey();
      });
    return () => {
      active = false;
    };
  }, [session?.access_token, session?.user.id]);

  async function toggleFavorite(questionId: string) {
    const shouldFavorite = !favoriteIds.includes(questionId);
    setFavoriteIds((current) =>
      shouldFavorite ? [...current, questionId] : current.filter((id) => id !== questionId),
    );
    if (!shouldFavorite && category === "favorites") {
      setQuestions((current) => current.filter((item) => String(item.id) !== String(questionId)));
    }
    const ownerKey = session?.user.id || anonymousUserKey;
    const nextIds = shouldFavorite
      ? Array.from(new Set([...favoriteIds, questionId]))
      : favoriteIds.filter((id) => id !== questionId);
    localStorage.setItem(`auction_365_favs_${ownerKey}`, JSON.stringify(nextIds));
    if (!session?.access_token) {
      return;
    }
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

  function syncQuestionCommentPresence(questionId: string, isComment: boolean) {
    setQuestions((current) =>
      current.map((item) =>
        String(item.id) === String(questionId) ? { ...item, isComment } : item,
      ),
    );
    setActiveCommentQuestion((current) =>
      current && String(current.id) === String(questionId) ? { ...current, isComment } : current,
    );
    const matched = questionsRef.current.find((item) => String(item.id) === String(questionId));
    if (matched) {
      void upsertLocalQuestions([{ ...matched, isComment }]);
    }
  }

  async function openComments(
    question: QuizQuestion,
    highlight?: { commentId?: string | number | null; replyId?: string | number | null },
  ) {
    setActiveCommentQuestion(question);
    setHighlightCommentId(highlight?.commentId ?? null);
    setHighlightReplyId(highlight?.replyId ?? null);
    setCommentsLoading(true);
    try {
      const data = await apiRequest<{
        isComment?: boolean;
        comments?: CommentItem[];
      }>(
        `/api/questions/${encodeURIComponent(question.id)}/comments`,
      );
      const nextComments = data.comments ?? [];
      setComments(nextComments);
      const hasComments =
        typeof data.isComment === "boolean" ? data.isComment : nextComments.length > 0;
      if (question.isComment !== hasComments) {
        syncQuestionCommentPresence(question.id, hasComments);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "의견을 불러오지 못했습니다.");
      setComments([]);
    } finally {
      setCommentsLoading(false);
    }
  }

  async function submitComment(event: React.FormEvent) {
    event.preventDefault();
    if (!activeCommentQuestion || !session?.access_token || !commentContent.trim()) return;
    try {
      const result = await apiRequest<{ ok?: boolean; isComment?: boolean }>(
        `/api/questions/${encodeURIComponent(activeCommentQuestion.id)}/comments`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            content: commentContent.trim(),
            authorName: profileNickname || (session.user.user_metadata?.nickname as string | undefined) || session.user.email || "익명",
            ...(replyParentId !== null ? { parentId: replyParentId } : {}),
          }),
        },
      );
      const nextIsComment = typeof result.isComment === "boolean" ? result.isComment : true;
      syncQuestionCommentPresence(activeCommentQuestion.id, nextIsComment);
      setCommentContent("");
      setReplyParentId(null);
      await openComments({ ...activeCommentQuestion, isComment: nextIsComment });
      pendingPointReasonRef.current = {
        type: "comment",
        tag: "의견 작성 보상!",
        reasonPrefix: "의견 작성 참여 보상",
      };
      refreshRankMe();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "의견 등록에 실패했습니다.");
    }
  }

  async function deleteComment(commentId: string | number) {
    if (!session?.access_token) return;
    try {
      const result = await apiRequest<{ ok?: boolean; questionId?: string; isComment?: boolean }>(
        `/api/comments/${encodeURIComponent(String(commentId))}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${session.access_token}` },
        },
      );
      const targetQuestionId = result.questionId || activeCommentQuestion?.id;
      if (targetQuestionId && typeof result.isComment === "boolean") {
        syncQuestionCommentPresence(targetQuestionId, result.isComment);
      }
      if (activeCommentQuestion) {
        const updatedQuestion =
          typeof result.isComment === "boolean"
            ? { ...activeCommentQuestion, isComment: result.isComment }
            : activeCommentQuestion;
        await openComments(updatedQuestion);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "의견 삭제에 실패했습니다.");
    }
  }

  async function resolveWrongNoteQuestionIds(notesToDelete: WrongNoteItem[]): Promise<string[]> {
    const ids = new Set<string>();
    for (const note of notesToDelete) {
      if (note.questionId) {
        ids.add(String(note.questionId));
        continue;
      }
      const inState = questionsRef.current.find((item) => Number(item.no) === Number(note.no));
      if (inState?.id) {
        ids.add(String(inState.id));
        continue;
      }
      const localMatch = await findLocalQuestion("", String(note.no));
      if (localMatch?.id) {
        ids.add(String(localMatch.id));
      }
    }
    return Array.from(ids);
  }

  async function syncDeletedWrongNotesToBackend(removedNotes: WrongNoteItem[]) {
    if (!removedNotes.length) return;
    const questionIds = await resolveWrongNoteQuestionIds(removedNotes);
    if (!questionIds.length) return;
    try {
      if (questionIds.length === 1) {
        await deleteWrongSubmission({
          questionId: questionIds[0],
          accessToken: session?.access_token,
          userKey,
        });
      } else {
        await deleteWrongSubmissions({
          questionIds,
          accessToken: session?.access_token,
          userKey,
        });
      }
    } catch {
      // Keep local wrong-note deletion responsive even if offline or guest key has no server row.
    }
  }

  function clearWrongNotes() {
    const removed = wrongNotes;
    setWrongNotes([]);
    setWrongAddedDelta(0);
    if (userKey) {
      localStorage.setItem(getUserScopedStorageKey(QUIZ_STORAGE_KEYS.wrong, userKey), "[]");
    }
    if (category === "wrong") {
      setQuizReloadKey((current) => current + 1);
    }
    void syncDeletedWrongNotesToBackend(removed);
  }

  function deleteWrongNote(index: number) {
    const target = wrongNotes[index];
    setWrongNotes((current) => {
      const next = current.filter((_, noteIndex) => noteIndex !== index);
      if (userKey) {
        localStorage.setItem(getUserScopedStorageKey(QUIZ_STORAGE_KEYS.wrong, userKey), JSON.stringify(next));
      }
      return next;
    });
    if (category === "wrong") {
      setQuizReloadKey((current) => current + 1);
    }
    if (target) {
      void syncDeletedWrongNotesToBackend([target]);
    }
  }

  function deleteSelectedWrongNotes(indices: number[]) {
    const indexSet = new Set(indices);
    const removed = wrongNotes.filter((_, noteIndex) => indexSet.has(noteIndex));
    setWrongNotes((current) => {
      const next = current.filter((_, noteIndex) => !indexSet.has(noteIndex));
      if (userKey) {
        localStorage.setItem(getUserScopedStorageKey(QUIZ_STORAGE_KEYS.wrong, userKey), JSON.stringify(next));
      }
      return next;
    });
    if (category === "wrong" && removed.length > 0) {
      setQuizReloadKey((current) => current + 1);
    }
    if (removed.length > 0) {
      void syncDeletedWrongNotesToBackend(removed);
    }
  }

  const onQuizLoadStart = useCallback(() => {
    setNotice("");
    setSelectedIndexes({});
  }, []);
  const refreshDayProgressRef = useRef<() => void>(() => {});
  const onQuizHydrated = useCallback(() => {
    refreshDayProgressRef.current();
  }, []);
  const { questions, setQuestions, loading, rankDifficulty, serverMeta } = useQuizQuestions({
    day: activeDay,
    category,
    difficulty,
    session,
    userKey: activeUserKey,
    favoriteIds,
    wrongNotes,
    reloadKey: quizReloadKey,
    onError: setError,
    onStart: onQuizLoadStart,
    onHydrated: onQuizHydrated,
    enabled: canAccessQuiz && (!activeUserKey || syncedSubmissionsUserKey === activeUserKey),
  });
  questionsCountRef.current = questions.length;
  questionsRef.current = questions;

  useAppVersionCheck({
    disabled: view === "version" || authSyncing,
  });

  useWebAppReady({
    authReady,
    anonIssuing,
    canAccessQuiz,
    quizLoading: loading,
    view,
    questionCount: questions.length,
  });

  useEffect(() => {
    if (!canAccessQuiz) return;
    let active = true;
    async function runDailyAutoSync() {
      const currentMeta = getBankMeta();
      const localCount = await getLocalQuestionCount();
      if (!active) return;
      if (currentMeta) setBankMeta(currentMeta);
      if (!needsDailySync(currentMeta) && localCount > 0) return;

      setBankSyncing(true);
      setBankSyncError("");
      try {
        const result = await syncQuestionBank();
        if (!active) return;
        setBankMeta(result.meta);
        const totalText = result.meta.total.toLocaleString("ko-KR");
        if (result.status === "unchanged") {
          setBankSyncMessage("최신 상태입니다.");
          if (questionsCountRef.current === 0) {
            setQuizReloadKey((current) => current + 1);
          }
        } else if (result.status === "incremental") {
          const summary = `수정·추가 ${result.updatedCount}건 · 삭제 ${result.deletedCount}건`;
          setBankSyncMessage(`자동 동기화 완료 (${summary})`);
          if (questionsCountRef.current === 0) {
            setQuizReloadKey((current) => current + 1);
          } else {
            setNotice(`문제은행 변경분이 반영되었습니다 (${summary})`);
          }
        } else {
          setBankSyncMessage("자동 동기화 완료");
          if (questionsCountRef.current === 0) {
            setQuizReloadKey((current) => current + 1);
          } else {
            setNotice(`오늘 문제은행이 자동 동기화되었습니다 (${totalText}문항)`);
          }
        }
      } catch {
        // Silent failure for background daily sync; keep existing local bank usable and retry next visit.
      } finally {
        if (active) setBankSyncing(false);
      }
    }
    void runDailyAutoSync();
    return () => {
      active = false;
    };
  }, [canAccessQuiz]);

  async function handleManualBankUpdate() {
    setBankSyncing(true);
    setBankSyncMessage("");
    setBankSyncError("");
    try {
      const result = await syncQuestionBank({ force: true });
      setBankMeta(result.meta);
      if (result.status === "unchanged") {
        setBankSyncMessage("이미 최신 상태입니다.");
      } else if (result.status === "incremental") {
        setBankSyncMessage(
          `변경분 업데이트 완료 (수정·추가 ${result.updatedCount}건 · 삭제 ${result.deletedCount}건)`,
        );
        setQuizReloadKey((current) => current + 1);
      } else {
        setBankSyncMessage("문제 업데이트 완료");
        setQuizReloadKey((current) => current + 1);
      }
    } catch (caught) {
      setBankSyncError(caught instanceof Error ? caught.message : "문제 업데이트에 실패했습니다.");
    } finally {
      setBankSyncing(false);
    }
  }
  const {
    days: dayProgressDays,
    solvedDayCount,
    completedDayCount,
    studyStartDate: progressStudyStartDate,
    todayDayNumber: progressTodayDayNumber,
    loading: dayProgressLoading,
    refreshProgress: refreshDayProgress,
  } = useDayProgress({
    session,
    userKey: activeUserKey,
    category: "essential",
    enabled: canAccessQuiz,
  });
  refreshDayProgressRef.current = refreshDayProgress;

  const {
    days: practiceProgressDays,
    solvedDayCount: practiceSolvedCount,
    completedDayCount: practiceCompletedCount,
    refreshProgress: refreshPracticeProgress,
  } = useDayProgress({
    session,
    userKey: activeUserKey,
    category: "practice",
    enabled: canAccessQuiz && category === "practice",
  });

  useEffect(() => {
    if (!canAccessQuiz) return;
    let active = true;
    void getLocalQuestions().then((items) => {
      if (!active) return;
      const count = items.filter((item) => item.category === "practice").length;
      setPracticeQuestionCount(count);
    });
    return () => {
      active = false;
    };
  }, [canAccessQuiz, bankMeta?.lastSyncedAt, bankMeta?.total, quizReloadKey]);

  const practiceTotalRounds = Math.max(
    1,
    Math.min(
      365,
      Math.max(
        Math.ceil(practiceQuestionCount / 5),
        ...Object.keys(practiceProgressDays).map((key) => Number.parseInt(key, 10) || 0),
        practiceRound,
      ),
    ),
  );

  useEffect(() => {
    if (progressStudyStartDate) {
      setStudyStartDate(progressStudyStartDate);
      setStoredStartDate(progressStudyStartDate, activeUserKey || userKey);
    }
  }, [progressStudyStartDate, activeUserKey, userKey]);

  useEffect(() => {
    if (typeof progressTodayDayNumber === "number" && Number.isFinite(progressTodayDayNumber)) {
      setTodayDayNumber(progressTodayDayNumber);
    }
  }, [progressTodayDayNumber]);

  const effectiveStartDateForApp =
    studyStartDate && /^\d{4}-\d{2}-\d{2}$/.test(studyStartDate)
      ? studyStartDate
      : getStoredStartDate(session?.user?.created_at, 1, activeUserKey || userKey);
  const computedTodayDayNumber =
    typeof todayDayNumber === "number" &&
    Number.isFinite(todayDayNumber) &&
    (!studyStartDate || studyStartDate === effectiveStartDateForApp)
      ? todayDayNumber
      : getCurriculumDayFromDate(effectiveStartDateForApp, kstTodayStr);
  const maxEssentialDay = Math.max(1, Math.min(365, computedTodayDayNumber));
  const hasKnownTodayLimit =
    studyStartDate !== null ||
    todayDayNumber !== null ||
    !dayProgressLoading;

  useEffect(() => {
    if (!canAccessQuiz || category !== "essential" || !hasKnownTodayLimit) return;
    if (day > maxEssentialDay) {
      setDay(maxEssentialDay);
      setWrongAddedDelta(0);
      localStorage.setItem("auction_quiz_active_day_v1", String(maxEssentialDay));
    }
  }, [canAccessQuiz, category, day, maxEssentialDay, hasKnownTodayLimit]);

  // KST (Asia/Seoul) midnight rollover check on foreground resume & minute tick
  useEffect(() => {
    if (!canAccessQuiz) return;
    const syncKstDate = () => {
      const latest = getKstDateString();
      setKstTodayStr((prev) => {
        if (prev !== latest) {
          refreshDayProgressRef.current();
          refreshRankMe();
          return latest;
        }
        return prev;
      });
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") syncKstDate();
    };
    window.addEventListener("focus", syncKstDate);
    document.addEventListener("visibilitychange", handleVisibility);
    const interval = window.setInterval(syncKstDate, 60_000);
    return () => {
      window.removeEventListener("focus", syncKstDate);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
    };
  }, [canAccessQuiz, refreshRankMe]);

  const handleUpdateStudyStartDate = useCallback(
    async (nextStartDate: string): Promise<string> => {
      const target = nextStartDate.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) {
        throw new Error("올바른 날짜 형식이 아닙니다.");
      }
      const todayKst = getKstDateString();
      if (target > todayKst) {
        throw new Error("학습 시작일은 미래 날짜로 설정할 수 없습니다.");
      }
      if (!session?.access_token) {
        setStudyStartDate(target);
        setStoredStartDate(target, userKey);
        return target;
      }
      const res = await updateStudyStartDate(session.access_token, target);
      if (!res.ok) {
        throw new Error(res.error || "학습 시작일 변경에 실패했습니다.");
      }
      const resolvedStart = res.studyStartDate || res.study_start_date || target;
      setStudyStartDate(resolvedStart);
      setStoredStartDate(resolvedStart, activeUserKey || userKey);
      if (typeof res.todayDayNumber === "number" && Number.isFinite(res.todayDayNumber)) {
        setTodayDayNumber(res.todayDayNumber);
      }
      refreshDayProgress();
      refreshRankMe();
      setNotice(`학습 시작일이 ${resolvedStart}(1일차)로 변경되었습니다.`);
      return resolvedStart;
    },
    [session?.access_token, activeUserKey, userKey, refreshDayProgress, refreshRankMe],
  );
  const { leaderboard, setLeaderboard, myRank, setMyRank, loading: rankLoading } = useLeaderboard({
    enabled: canAccessQuiz && view === "rank",
    session,
    userKey: activeUserKey,
    includeInactive: isAdmin && includeInactiveUsers,
    onError: setError,
  });
  const { submitting, submitAnswers } = useSubmitAnswers({
    questions,
    selectedIndexes,
    day: activeDay,
    category,
    difficulty,
    solveMode: effectiveSolveMode,
    userKey,
    nickname: effectiveGuestNickname,
    session,
    setQuestions,
    setSelectedIndexes,
    onError: setError,
    onNotice: setNotice,
    onWrongAnswers: (submittedDay, incoming, correctNos, correctQuestionIds) => {
      const isCollection = category === "wrong" || category === "favorites";
      setWrongAddedDelta(category === "wrong" ? 0 : incoming.length);
      setWrongNotes((current) => {
        const correctIdSet = new Set((correctQuestionIds ?? []).map(String));
        const correctNoSet = new Set(correctNos);
        const existingByKey = new Map<string, WrongNoteItem>();
        for (const note of current) {
          if (note.questionId) existingByKey.set(`id:${note.questionId}`, note);
          existingByKey.set(`no:${note.no}`, note);
        }
        const next = current.filter((note) => {
          const isMatchedById = Boolean(note.questionId && correctIdSet.has(String(note.questionId)));
          const isMatchedByNo = correctNoSet.has(note.no);
          const incomingMatches = incoming.some(
            (item) =>
              (note.questionId && item.questionId && String(note.questionId) === String(item.questionId)) ||
              item.no === note.no,
          );
          if (isCollection) {
            return !(isMatchedById || isMatchedByNo || incomingMatches);
          }
          return !(note.day === submittedDay && (isMatchedById || isMatchedByNo || incomingMatches));
        });
        const merged = [...next];
        for (const item of incoming) {
          const prev =
            (item.questionId ? existingByKey.get(`id:${item.questionId}`) : undefined) ??
            existingByKey.get(`no:${item.no}`);
          const preservedDay = isCollection && prev ? prev.day : item.day;
          const nextItem: WrongNoteItem = { ...item, day: preservedDay };
          const index = merged.findIndex(
            (note) =>
              (note.questionId && nextItem.questionId && String(note.questionId) === String(nextItem.questionId)) ||
              (note.day === nextItem.day && note.no === nextItem.no),
          );
          if (index >= 0) merged[index] = nextItem;
          else merged.push(nextItem);
        }
        if (userKey) {
          localStorage.setItem(getUserScopedStorageKey(QUIZ_STORAGE_KEYS.wrong, userKey), JSON.stringify(merged));
        }
        return merged;
      });
    },
    onRankUpdate: (rank, gradeMeta) => {
      if (gradeMeta) {
        pendingPointReasonRef.current = {
          type: "quiz",
          category: gradeMeta.category,
          solveMode: gradeMeta.solveMode,
          correctCount: gradeMeta.correctCount,
          wrongCount: gradeMeta.wrongCount,
          answeredCount: gradeMeta.answeredCount,
        };
      }
      setRankMe(rank);
      if (!rank.today) {
        refreshRankMe();
      }
    },
    onSubmitted: () => {
      updateSetSolveMode(currentSetKey, null);
      if (category === "practice") {
        refreshPracticeProgress();
      } else {
        refreshDayProgress();
      }
    },
  });
  const { resettingUserKey, resetUserActivity, deletingUserKey, deleteUser } = useResetUserActivity({
    adminToken: effectiveAdminToken,
    setLeaderboard,
    onError: setError,
    onNotice: setNotice,
    onResetSuccess: (targetUserKey) => {
      if (targetUserKey !== userKey) return;
      clearUserQuizStorage(targetUserKey);
      clearLegacyUnscopedQuizStorage();
      setSelectedIndexes({});
      setSolveModeMap({});
      setWrongNotes([]);
      setWrongAddedDelta(0);
      setRankMe((current) => (current ? { ...current, totalPoints: 0 } : current));
      setMyRank((current) => (
        current
          ? { ...current, totalPoints: 0, currentStreak: 0, longestStreak: 0, totalAnswered: 0, totalCorrect: 0, accuracyRate: 0 }
          : current
      ));
      setQuizReloadKey((current) => current + 1);
      refreshDayProgress();
      refreshPracticeProgress();
    },
  });

  function changeDay(nextDay: number, targetCategory: QuizCategory = category) {
    const normalized = Number.isFinite(nextDay) ? nextDay : 1;
    if (targetCategory === "practice") {
      const nextRound = normalized < 1 ? practiceTotalRounds : normalized > practiceTotalRounds ? 1 : normalized;
      setPracticeRound(nextRound);
      setWrongAddedDelta(0);
      localStorage.setItem("auction_quiz_active_practice_round_v1", String(nextRound));
      return;
    }
    let next = normalized < 1 ? 365 : normalized > 365 ? 1 : normalized;
    if (targetCategory === "essential" && hasKnownTodayLimit && next > maxEssentialDay) {
      next = maxEssentialDay;
      setNotice(`일일 문제는 오늘(${maxEssentialDay}일차)까지만 풀 수 있습니다.`);
    }
    setDay(next);
    setWrongAddedDelta(0);
    localStorage.setItem("auction_quiz_active_day_v1", String(next));
  }

  async function resetDay() {
    setSelectedIndexes({});
    setWrongAddedDelta(0);
    setNotice("");
    setError("");
    const hasSubmitted = questions.some((item) => item.isSubmitted);
    const questionIds = questions.map((item) => String(item.id)).filter(Boolean);

    if (category === "wrong") {
      setQuizReloadKey((current) => current + 1);
      setNotice(
        hasSubmitted
          ? "남은 오답노트 문항을 다시 불러왔습니다."
          : "선택한 보기를 초기화했습니다.",
      );
      return;
    }

    if (!hasSubmitted) {
      try {
        const answersKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.answers, userKey);
        const answers = JSON.parse(localStorage.getItem(answersKey) || "{}");
        questions.forEach((question, index) => {
          const storageKey = category === "favorites" ? `fav_${question.id}` : `${activeDay}_${question.id}`;
          const legacyKey = `${activeDay}_${index}`;
          delete answers[storageKey];
          if (category !== "favorites") delete answers[legacyKey];
        });
        Object.keys(answers).forEach((key) => {
          if (category === "favorites" ? key.startsWith("fav_") : (key === String(activeDay) || key.startsWith(`${activeDay}_`))) {
            delete answers[key];
          }
        });
        localStorage.setItem(answersKey, JSON.stringify(answers));
      } catch {
        // Ignore storage errors when clearing unsubmitted picks.
      }
      setQuizResetSignal((current) => current + 1);
      setNotice("선택한 보기를 초기화했습니다.");
      return;
    }

    updateSetSolveMode(currentSetKey, "retry");

    try {
      const answersKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.answers, userKey);
      const submittedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.submitted, userKey);
      const gradedKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.graded, userKey);
      const answers = JSON.parse(localStorage.getItem(answersKey) || "{}");
      const submitted = JSON.parse(localStorage.getItem(submittedKey) || "{}");
      const graded = JSON.parse(localStorage.getItem(gradedKey) || "{}");
      questions.forEach((question, index) => {
        const storageKey = category === "favorites" ? `fav_${question.id}` : `${activeDay}_${question.id}`;
        const legacyKey = `${activeDay}_${index}`;
        [answers, submitted, graded].forEach((records) => {
          delete records[storageKey];
          if (category !== "favorites") delete records[legacyKey];
        });
      });
      [answers, submitted, graded].forEach((records) => {
        Object.keys(records).forEach((key) => {
          if (category === "favorites" ? key.startsWith("fav_") : (key === String(activeDay) || key.startsWith(`${activeDay}_`))) {
            delete records[key];
          }
        });
      });
      localStorage.setItem(answersKey, JSON.stringify(answers));
      localStorage.setItem(submittedKey, JSON.stringify(submitted));
      localStorage.setItem(gradedKey, JSON.stringify(graded));
    } catch {
      // Proceed with resetting UI state even if storage records are malformed.
    }
    setQuestions((current) =>
      current.map((question) => ({
        ...question,
        isSubmitted: false,
        selectedOptionIndex: undefined,
        selectedOption: undefined,
        submissionIsCorrect: undefined,
      })),
    );
    setQuizResetSignal((current) => current + 1);

    try {
      if (category === "favorites" && questionIds.length === 0) {
        refreshDayProgress();
        return;
      }
      const payload =
        category === "favorites"
          ? {
            questionIds,
            ...(!session?.access_token && userKey ? { userKey } : {}),
          }
          : {
            day: activeDay,
            category,
            ...(!session?.access_token && userKey ? { userKey } : {}),
          };
      const res = await resetOwnSubmissions({
        accessToken: session?.access_token,
        payload,
      });
      if (category === "practice") {
        refreshPracticeProgress();
      } else {
        refreshDayProgress();
      }
      setNotice(res.message || "제출한 답안이 초기화되었습니다. 문제를 다시 풀 수 있습니다.");
    } catch (caught) {
      if (category === "practice") {
        refreshPracticeProgress();
      } else {
        refreshDayProgress();
      }
      setError(
        caught instanceof Error
          ? `서버 답안 초기화에 실패했습니다: ${caught.message}`
          : "서버 답안 초기화에 실패했습니다.",
      );
    }
  }

  useEffect(() => {
    localStorage.setItem("auction_365_quiz_diff_mode_v1", difficulty);
  }, [difficulty]);

  function selectOption(question: QuizQuestion, index: number) {
    if (question.isSubmitted) return;
    if (index < 0) {
      setSelectedIndexes((current) => {
        if (current[question.id] === undefined) return current;
        const next = { ...current };
        delete next[question.id];
        return next;
      });
      if (category === "wrong") return;
      try {
        const answersKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.answers, userKey);
        const storageKey = category === "favorites" ? `fav_${question.id}` : `${activeDay}_${question.id}`;
        const answers = JSON.parse(localStorage.getItem(answersKey) || "{}");
        if (answers && typeof answers === "object" && storageKey in answers) {
          delete answers[storageKey];
          localStorage.setItem(answersKey, JSON.stringify(answers));
        }
      } catch {
        // Ignore storage errors when clearing selection.
      }
      return;
    }
    setSelectedIndexes((current) => ({ ...current, [question.id]: index }));
    if (category === "wrong") return;
    try {
      const answersKey = getUserScopedStorageKey(QUIZ_STORAGE_KEYS.answers, userKey);
      const storageKey = category === "favorites" ? `fav_${question.id}` : `${activeDay}_${question.id}`;
      const answers = JSON.parse(localStorage.getItem(answersKey) || "{}");
      answers[storageKey] = index;
      localStorage.setItem(answersKey, JSON.stringify(answers));
    } catch {
      // Selection state remains available in React even if legacy storage is unavailable.
    }
  }

  async function resolveQuestionForPush(questionId: string, questionNo: string): Promise<QuizQuestion | null> {
    const localMatch = questions.find(
      (item) =>
        (questionId && String(item.id) === questionId) ||
        (questionNo && String(item.no) === questionNo),
    );
    if (localMatch) return localMatch;

    const cachedMatch = await findLocalQuestion(questionId, questionNo);
    if (cachedMatch) return cachedMatch;

    const headers: HeadersInit = {};
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;

    if (questionId) {
      try {
        const single = await apiRequest<{ ok?: boolean; question?: QuizQuestion }>(
          `/api/questions/${encodeURIComponent(questionId)}`,
          { headers },
        );
        if (single.question?.id) {
          void upsertLocalQuestions([single.question]);
          return single.question;
        }
      } catch {
        // Fall back to /api/db/questions search if single-question route is not available yet.
      }
    }

    const searchValue = questionId || questionNo;
    if (!searchValue) return null;

    const searchParams = new URLSearchParams({
      category: "all",
      search: searchValue,
      limit: "10",
      autoStudyInfo: "false",
    });
    const listData = await apiRequest<{ ok?: boolean; questions?: QuizQuestion[] }>(
      `/api/db/questions?${searchParams.toString()}`,
      { headers },
    );
    const candidates = listData.questions ?? [];
    if (candidates.length > 0) void upsertLocalQuestions(candidates);
    return (
      candidates.find((item) => questionId && String(item.id) === questionId) ??
      candidates.find((item) => questionNo && String(item.no) === questionNo) ??
      null
    );
  }

  async function executePushIntent(intent: NormalizedPushIntent, pushId?: string) {
    if (pushId) {
      try {
        const raw = JSON.parse(localStorage.getItem("auction_quiz_consumed_pushes_v1") || "[]");
        const list = Array.isArray(raw) ? raw.map(String) : [];
        if (!list.includes(pushId)) {
          list.push(pushId);
          if (list.length > 50) list.shift();
          localStorage.setItem("auction_quiz_consumed_pushes_v1", JSON.stringify(list));
        }
      } catch {}
    }

    if (!canAccessQuizRef.current) {
      pendingPushIntentRef.current = intent;
      setPushBanner(null);
      openAuthModal();
      return;
    }
    setPushBanner(null);
    setError("");
    setWrongOpen(false);
    setView("quiz");

    if (intent.kind === "today_question") {
      setActiveCommentQuestion(null);
      setHighlightCommentId(null);
      setHighlightReplyId(null);
      setCategory(intent.category);
      setWrongAddedDelta(0);
      if (typeof intent.day === "number") {
        changeDay(intent.day, intent.category);
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (intent.category) {
      setCategory(intent.category);
      setWrongAddedDelta(0);
    }
    if (typeof intent.day === "number") {
      changeDay(intent.day, intent.category ?? category);
    }

    try {
      const targetQuestion = await resolveQuestionForPush(intent.questionId, intent.questionNo);
      if (!targetQuestion) {
        setError("알림에 연결된 문항을 찾지 못했습니다.");
        return;
      }
      setFocusQuestionId(targetQuestion.id);
      setFocusQuestionSignal((current) => current + 1);
      await openComments(targetQuestion, {
        commentId: intent.commentId || null,
        replyId: intent.replyId || null,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "알림 화면을 열지 못했습니다.");
    }
  }
  executePushIntentRef.current = executePushIntent;

  useEffect(() => {
    if (!canAccessQuiz || !pendingPushIntentRef.current) return;
    const intent = pendingPushIntentRef.current;
    pendingPushIntentRef.current = null;
    void executePushIntentRef.current?.(intent);
  }, [canAccessQuiz]);

  useAuctionQuizPush((message) => {
    const intent = normalizePushIntent(message);
    if (!intent) return;

    try {
      const raw = JSON.parse(localStorage.getItem("auction_quiz_consumed_pushes_v1") || "[]");
      if (Array.isArray(raw) && raw.map(String).includes(message.id)) {
        return;
      }
    } catch {}

    const now = Date.now();
    for (const [key, timestamp] of recentPushRef.current.entries()) {
      if (now - timestamp > 4000) recentPushRef.current.delete(key);
    }
    const fingerprint =
      intent.kind === "comment_reply"
        ? `${message.source}:comment_reply:${intent.questionId || intent.questionNo}:${intent.replyId || intent.commentId}`
        : `${message.source}:today_question:${intent.category}:${intent.day ?? ""}`;
    if (recentPushRef.current.has(message.id) || recentPushRef.current.has(fingerprint)) {
      return;
    }
    recentPushRef.current.set(message.id, now);
    recentPushRef.current.set(fingerprint, now);

    if (!canAccessQuizRef.current) {
      pendingPushIntentRef.current = intent;
      openAuthModal();
      return;
    }

    if (message.source === "notification_tap") {
      void executePushIntent(intent, message.id);
      return;
    }

    if (
      intent.kind === "comment_reply" &&
      activeCommentQuestion &&
      ((intent.questionId && String(activeCommentQuestion.id) === intent.questionId) ||
        (intent.questionNo && String(activeCommentQuestion.no) === intent.questionNo))
    ) {
      void openComments(activeCommentQuestion, {
        commentId: intent.commentId || null,
        replyId: intent.replyId || null,
      });
      return;
    }

    setPushBanner({ id: message.id, intent });
  });

  const resolvedHeaderRank = resolveRankTierState(rankMe, rankRules);
  const currentUserLevel = resolvedHeaderRank ? resolvedHeaderRank.levelNumber : null;
  const diagnosisLocked = currentUserLevel !== null && currentUserLevel < 3;
  const lv3MinPoints = (() => {
    const tiers = normalizeRankTiers(rankRules);
    const lv3Rule = tiers.find((tier, idx) => extractLevelNumber(tier.key, idx) === 3);
    return lv3Rule && typeof lv3Rule.minPoints === "number" ? lv3Rule.minPoints : null;
  })();

  return (
    <div className="app-shell">
      <AppHeader
        diagnosisLocked={diagnosisLocked}
        view={view}
        category={category}
        difficulty={difficulty}
        favoriteCount={favoriteIds.length}
        wrongCount={wrongNotes.length}
        wrongAddedCount={wrongAddedDelta}
        session={session}
        isAdmin={isAdmin}
        guestNickname={effectiveGuestNickname}
        profileNickname={profileNickname}
        needsNickname={needsNickname}
        onNicknameUpdated={(nextNick) => {
          if (!session || isAnonymousSession(session)) {
            setSavedGuestNickname(nextNick);
          }
          if (session) {
            setProfileNickname(nextNick);
            setNeedsNickname(false);
          }
        }}
        onViewChange={(nextView) => {
          if (!canAccessQuiz) {
            openAuthModal();
            return;
          }
          setView(nextView);
        }}
        onCategoryChange={(nextCategory) => {
          setCategory(nextCategory);
          setWrongAddedDelta(0);
        }}
        onDifficultyChange={setDifficulty}
        onOpenWrongNotes={() => {
          setWrongAddedDelta(0);
          setWrongOpen(true);
        }}
        rankDifficulty={rankDifficulty}
        rankMe={rankMe}
        rankRules={rankRules}
        rankExpOverride={headerExpOverride}
        pointGainEvent={pointGainEvent}
        fcm={fcm}
        questionBank={{
          meta: bankMeta,
          syncing: bankSyncing,
          adBusy: ads.adPending,
          message: bankSyncMessage,
          error: bankSyncError,
          onSync: () => void handleManualBankUpdate(),
          onSyncWithAd: (proceed) => {
            ads.showInterstitialThen("question_bank_update", proceed);
          },
        }}
        authSyncing={authSyncing}
        oauthError={authError}
        loginOpenSignal={loginOpenSignal}
        requireAuth={requireAuth}
        requireNicknameEdit={needsOnboardingNickname}
        initialNickname={onboardingTempNickname}
        onNicknameConfirmed={(confirmedNick, confirmedUserId) => {
          const targetId = confirmedUserId || session?.user.id || "";
          if (targetId) setConfirmedNicknameUserId(targetId);
          setSavedGuestNickname(confirmedNick);
          setProfileNickname(confirmedNick);
          setNeedsNickname(false);
          setError("");
        }}
        onSignedOut={() => {
          clearLegacyUnscopedQuizStorage();
          setSyncedSubmissionsUserKey("");
          setSolveModeMap({});
          setProfileNickname("");
          setNeedsNickname(false);
          setStudyStartDate(null);
          setTodayDayNumber(null);
          setConfirmedNicknameUserId("");
          setFavoriteIds([]);
          setSelectedIndexes({});
          setWrongNotes([]);
          setWrongAddedDelta(0);
          setRankMe(null);
          setActiveCommentQuestion(null);
          setWrongOpen(false);
          setPushBanner(null);
          setView("quiz");
          setError("");
          setNotice("");
        }}
        onAdminAdModeChanged={() => setAdModeRefreshKey((current) => current + 1)}
        onOpenBillingRules={(tab = "billing") => {
          setAutomationTarget((prev) => ({ tab, seq: prev.seq + 1 }));
          setView("automation");
        }}
        onAccountWithdrawn={(message) => {
          setSavedGuestNickname("");
          setSolveModeMap({});
          setProfileNickname("");
          setNeedsNickname(false);
          setStudyStartDate(null);
          setTodayDayNumber(null);
          setConfirmedNicknameUserId("");
          setFavoriteIds([]);
          setSelectedIndexes({});
          setWrongNotes([]);
          setWrongAddedDelta(0);
          setRankMe(null);
          setActiveCommentQuestion(null);
          setWrongOpen(false);
          setPushBanner(null);
          setView("quiz");
          setError("");
          setNotice(message);
        }}
        isAuthenticated={canAccessQuiz}
      />

      <PointGainToast
        event={pointGainEvent}
        onDismiss={() => setPointGainEvent(null)}
      />

      <main className="app-content">
        {!network.online && (
          <div className="offline-alert-banner" role="alert">
            <span className="offline-alert-dot" aria-hidden="true" />
            <div className="offline-alert-copy">
              <strong>네트워크 연결이 끊겼습니다</strong>
              <span>
                {network.error || "인터넷 연결 상태를 확인하고 있습니다. 로컬 저장된 데이터로 계속 이용할 수 있습니다."}
              </span>
            </div>
            <button
              type="button"
              className="offline-retry-btn"
              onClick={() => {
                window.location.reload();
              }}
            >
              새로고침
            </button>
          </div>
        )}
        {canAccessQuiz && pushBanner && (
          <div className="push-alert-banner" role="status">
            <Bell size={16} className="push-alert-icon" aria-hidden="true" />
            <div className="push-alert-copy">
              <strong>{pushBanner.intent.title}</strong>
              <span>{pushBanner.intent.body}</span>
            </div>
            <div className="push-alert-actions">
              <button
                type="button"
                className="push-alert-open-btn"
                onClick={() => {
                  const pid = pushBanner.id;
                  setPushBanner(null);
                  void executePushIntent(pushBanner.intent, pid);
                }}
              >
                {pushBanner.intent.kind === "comment_reply" ? "답변 보기" : "풀기"}
              </button>
              <button
                type="button"
                className="push-alert-close-btn"
                onClick={() => setPushBanner(null)}
                aria-label="알림 배너 닫기"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}
        <StatusAlerts error={error} notice={notice} />

        {!authReady || anonIssuing ? (
          <section className="auth-gate-card" aria-live="polite">
            <img
              className="auth-gate-icon"
              src="/assets/app/auction-quiz-app-icon.png"
              alt=""
              aria-hidden="true"
            />
            <h2 className="auth-gate-title">세션 확인 중...</h2>
            <p className="auth-gate-desc">로그인 상태를 확인한 뒤 다음 단계로 이동합니다.</p>
          </section>
        ) : !canAccessQuiz ? null : view === "create" ? (
          <CreateQuestionView
            userKey={userKey}
            accessToken={session?.access_token}
            onCreated={(created) => {
              if (created?.id) void upsertLocalQuestions([created]);
              setCategory("anyone");
              setQuizReloadKey((current) => current + 1);
            }}
          />
        ) : view === "admin" ? (
          <AdminView accessToken={session?.access_token} onKvSynced={() => void handleManualBankUpdate()} />
        ) : view === "automation" ? (
          <AdminAutomationView
            accessToken={session?.access_token}
            initialTab={automationTarget.tab}
            initialTabSignal={automationTarget.seq}
            onAdModeUpdated={() => setAdModeRefreshKey((current) => current + 1)}
          />
        ) : view === "version" ? (
          <AdminVersionView
            accessToken={session?.access_token}
            deviceInfo={fcm.deviceInfo}
            isBridgeAvailable={fcm.isBridgeAvailable}
          />
        ) : view === "diagnosis" ? (
          <DiagnosisView
            accessToken={session?.access_token}
            userKey={activeUserKey || userKey}
            currentLevel={currentUserLevel}
            currentPoints={rankMe?.totalPoints ?? 0}
            currentTierLabel={resolvedHeaderRank?.tierLabel}
            lv3MinPoints={lv3MinPoints}
            rankLoading={canAccessQuiz && rankMe === null}
            hasTopBannerSpacer={Boolean(
              activeBannerPlacement === "diagnosis_top" &&
                ads.bannerStates.top?.visible &&
                ads.bannerStates.top.overlay,
            )}
            onStartDailyQuiz={() => {
              setCategory("essential");
              setView("quiz");
            }}
          />
        ) : view === "rank" ? (
          <RankView
            loading={rankLoading}
            users={leaderboard}
            isAdmin={isAdmin}
            adminToken={effectiveAdminToken}
            currentUserId={session?.user.id}
            resettingUserKey={resettingUserKey}
            deletingUserKey={deletingUserKey}
            includeInactive={includeInactiveUsers}
            onToggleIncludeInactive={setIncludeInactiveUsers}
            onResetUser={(targetUserKey) => void resetUserActivity(targetUserKey)}
            onDeleteUser={(targetUserKey, deleteAuthUser) => void deleteUser(targetUserKey, deleteAuthUser)}
            onNotice={setNotice}
            onError={setError}
            onAdModeChanged={(targetUserKey) => {
              if (targetUserKey === session?.user.id) {
                setAdModeRefreshKey((current) => current + 1);
              }
            }}
            rules={rankRules}
            myRank={myRank}
            todaySummary={rankMe?.today ?? myRank?.today}
            hasBottomBannerSpacer={Boolean(
              activeBannerPlacement === "rank_bottom" &&
                ads.bannerStates.bottom?.visible &&
                ads.bannerStates.bottom.overlay,
            )}
          />
        ) : (
          <QuizView
            day={activeDay}
            category={category}
            loading={loading}
            submitting={submitting}
            questions={questions}
            selectedIndexes={selectedIndexes}
            favoriteIds={favoriteIds}
            isAdmin={isAdmin}
            emptyMessage={serverMeta.message}
            onDayChange={changeDay}
            onToggleFavorite={(question) => void toggleFavorite(question.id)}
            onSelectOption={selectOption}
            onSubmit={() => void submitAnswers()}
            accessToken={session?.access_token}
            onOpenComments={(question) => void openComments(question)}
            onSwitchCategory={(nextCat) => {
              setCategory(nextCat);
              setWrongAddedDelta(0);
            }}
            onOpenCreate={() => setView("create")}
            resetSignal={quizResetSignal}
            focusQuestionId={focusQuestionId}
            focusQuestionSignal={focusQuestionSignal}
            dayProgress={{
              days: dayProgressDays,
              solvedDayCount,
              completedDayCount,
            }}
            practiceProgress={{
              days: practiceProgressDays,
              solvedDayCount: practiceSolvedCount,
              completedDayCount: practiceCompletedCount,
            }}
            practiceTotalRounds={practiceTotalRounds}
            onOpenPracticePicker={refreshPracticeProgress}
            studyStartDate={studyStartDate}
            todayDayNumber={todayDayNumber}
            kstTodayStr={kstTodayStr}
            userKey={activeUserKey || userKey}
            onOpenDayPicker={refreshDayProgress}
            onUpdateStudyStartDate={handleUpdateStudyStartDate}
            onServerStartDateSynced={(syncedStart, syncedTodayDay) => {
              setStudyStartDate(syncedStart);
              setStoredStartDate(syncedStart, activeUserKey || userKey);
              if (typeof syncedTodayDay === "number" && Number.isFinite(syncedTodayDay)) {
                setTodayDayNumber(syncedTodayDay);
              }
            }}
            userCreatedAt={session?.user?.created_at}
            adBusy={ads.adPending}
            onNextDayWithAd={(proceed) => {
              ads.showInterstitialThen("next_day", proceed);
            }}
            onPracticeWithAd={(proceed) => {
              ads.showInterstitialThen("practice_after_daily", proceed);
            }}
            onResetDay={() => void resetDay()}
          />
        )}
      </main>

      {canAccessQuiz && activeCommentQuestion && (
        <CommentsModal
          question={activeCommentQuestion}
          comments={comments}
          loading={commentsLoading}
          session={session}
          isAdmin={isAdmin}
          commentContent={commentContent}
          replyParentId={replyParentId}
          highlightCommentId={highlightCommentId}
          highlightReplyId={highlightReplyId}
          onChangeContent={setCommentContent}
          onSetReplyParent={setReplyParentId}
          onSubmit={(event) => void submitComment(event)}
          onDelete={(id) => void deleteComment(id)}
          onClose={() => {
            setActiveCommentQuestion(null);
            setHighlightCommentId(null);
            setHighlightReplyId(null);
          }}
        />
      )}

      {canAccessQuiz && wrongOpen && (
        <WrongNotesModal
          notes={wrongNotes}
          onDeleteNote={deleteWrongNote}
          onDeleteSelected={deleteSelectedWrongNotes}
          onClearAll={clearWrongNotes}
          onRetry={() => {
            setWrongOpen(false);
            setWrongAddedDelta(0);
            setCategory("wrong");
            setView("quiz");
          }}
          onClose={() => setWrongOpen(false)}
        />
      )}

      {canAccessQuiz && (
        <TierUpModal
          event={tierUpEvent}
          onClose={() => setTierUpEvent(null)}
          onOpenRank={() => setView("rank")}
        />
      )}
    </div>
  );
}
