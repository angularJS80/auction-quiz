/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from "react";
import { getAnonymousUserKey, getGuestNickname, isAdminSession } from "./auth";
import { AppHeader } from "./components/AppHeader";
import { QuizView } from "./components/QuizView";
import { RankView } from "./components/RankView";
import { StatusAlerts } from "./components/StatusAlerts";
import { AdminView } from "./components/AdminView";
import { AdminAutomationView } from "./components/AdminAutomationView";
import { AdminVersionView } from "./components/AdminVersionView";
import { CreateQuestionView } from "./components/CreateQuestionView";
import { CommentsModal, type CommentItem } from "./components/CommentsModal";
import { WrongNotesModal, type WrongNoteItem } from "./components/WrongNotesModal";
import { apiRequest } from "./api";
import { useSupabaseAuth } from "./hooks/useSupabaseSession";
import { useQuizQuestions } from "./hooks/useQuizQuestions";
import { useLeaderboard } from "./hooks/useLeaderboard";
import { useSubmitAnswers } from "./hooks/useSubmitAnswers";
import { useResetUserActivity } from "./hooks/useResetUserActivity";
import { useAndroidFcm } from "./hooks/useAndroidFcm";
import type {
  QuizQuestion,
} from "./types";

export default function App() {
  const [day, setDay] = useState(() => {
    const saved = Number.parseInt(localStorage.getItem("auction_quiz_active_day_v1") || "1", 10);
    return Number.isInteger(saved) && saved >= 1 && saved <= 365 ? saved : 1;
  });
  const [selectedIndexes, setSelectedIndexes] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [category, setCategory] = useState<"essential" | "anyone" | "favorites">("essential");
  const [difficulty, setDifficulty] = useState<"rank" | "all" | "하" | "중" | "상">(() => {
    const saved = localStorage.getItem("auction_365_quiz_diff_mode_v1");
    return saved === "rank" || saved === "all" || saved === "하" || saved === "중" || saved === "상" ? saved : "rank";
  });
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [quizReloadKey] = useState(0);
  const [quizResetSignal, setQuizResetSignal] = useState(0);
  const [rankRules, setRankRules] = useState<Record<string, unknown> | null>(null);
  const [rankMe, setRankMe] = useState<{
    totalPoints?: number;
    position?: number | null;
    tier?: { label?: string; key?: string };
  } | null>(null);
  const [profileNickname, setProfileNickname] = useState("");
  const [needsNickname, setNeedsNickname] = useState(false);
  const [wrongOpen, setWrongOpen] = useState(false);
  const [activeCommentQuestion, setActiveCommentQuestion] = useState<QuizQuestion | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentContent, setCommentContent] = useState("");
  const [replyParentId, setReplyParentId] = useState<string | number | null>(null);
  const [wrongNotes, setWrongNotes] = useState<WrongNoteItem[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("auction_365_wrong_daily5_v1") || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((note) => note && typeof note === "object")
        .map((note) => ({
          day: Number(note.day) || 0,
          no: Number(note.no) || 0,
          q: String(note.q || ""),
          picked: String(note.picked || ""),
          ans: String(note.ans || ""),
          ex: typeof note.ex === "string" ? note.ex : undefined,
        }))
        .filter((note) => note.no > 0);
    } catch {
      return [];
    }
  });
  const [wrongAddedDelta, setWrongAddedDelta] = useState(0);
  const { session, authSyncing } = useSupabaseAuth();
  const fcm = useAndroidFcm(session);
  const [anonymousUserKey] = useState(getAnonymousUserKey);
  const [view, setView] = useState<"quiz" | "rank" | "admin" | "automation" | "version" | "create">("quiz");
  const userKey = session?.user.id ?? anonymousUserKey;
  const isAdmin = isAdminSession(session);
  const effectiveAdminToken = isAdmin ? session?.access_token : "";
  useEffect(() => {
    if (!session?.access_token) {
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
  }, [session?.access_token, anonymousUserKey]);

  useEffect(() => {
    void apiRequest<Record<string, unknown>>("/api/rank/tiers").then(setRankRules).catch(() => {});
  }, []);

  useEffect(() => {
    const path = session?.access_token
      ? "/api/rank/me"
      : `/api/rank/me?userKey=${encodeURIComponent(userKey)}`;
    void apiRequest<{ rank?: typeof rankMe }>(
      path,
      session?.access_token ? { headers: { Authorization: `Bearer ${session.access_token}` } } : undefined,
    ).then((data) => setRankMe(data.rank ?? null)).catch(() => setRankMe(null));
  }, [session?.access_token, userKey]);

  useEffect(() => {
    if (!session?.access_token) {
      setProfileNickname("");
      setNeedsNickname(false);
      return;
    }
    void apiRequest<{ nickname?: string; displayName?: string; needsNickname?: boolean; suggestedNickname?: string }>(
      "/api/me",
      { headers: { Authorization: `Bearer ${session.access_token}` } },
    ).then((me) => {
      const nextNick = String(me.nickname || me.displayName || "").trim();
      setProfileNickname(nextNick);
      setNeedsNickname(Boolean(me.needsNickname));
    }).catch(() => {
      const metaNick = String((session.user.user_metadata?.nickname as string | undefined) || "").trim();
      setProfileNickname(metaNick);
      setNeedsNickname(false);
    });
  }, [session?.access_token, session?.user.user_metadata?.nickname]);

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

  async function openComments(question: QuizQuestion) {
   setActiveCommentQuestion(question);
   setCommentsLoading(true);
   try {
     const data = await apiRequest<{ comments?: Array<{ id: string | number; content: string; authorName?: string; userKey?: string; replies?: Array<{ id: string | number; content: string; authorName?: string; userKey?: string }> }> }>(
       `/api/questions/${encodeURIComponent(question.id)}/comments`,
     );
     setComments(data.comments ?? []);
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
     await apiRequest<{ ok?: boolean }>(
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
     setCommentContent("");
     setReplyParentId(null);
     await openComments(activeCommentQuestion);
   } catch (caught) {
     setError(caught instanceof Error ? caught.message : "의견 등록에 실패했습니다.");
   }
  }

  async function deleteComment(commentId: string | number) {
   if (!session?.access_token) return;
   try {
     await apiRequest<{ ok?: boolean }>(`/api/comments/${encodeURIComponent(String(commentId))}`, {
       method: "DELETE",
       headers: { Authorization: `Bearer ${session.access_token}` },
     });
     if (activeCommentQuestion) await openComments(activeCommentQuestion);
   } catch (caught) {
     setError(caught instanceof Error ? caught.message : "의견 삭제에 실패했습니다.");
   }
  }

  function clearWrongNotes() {
   setWrongNotes([]);
   setWrongAddedDelta(0);
   localStorage.removeItem("auction_365_wrong_daily5_v1");
  }

  function deleteWrongNote(index: number) {
   setWrongNotes((current) => {
     const next = current.filter((_, noteIndex) => noteIndex !== index);
     localStorage.setItem("auction_365_wrong_daily5_v1", JSON.stringify(next));
     return next;
   });
  }

  const onQuizLoadStart = useCallback(() => {
    setNotice("");
    setSelectedIndexes({});
  }, []);
  const { questions, setQuestions, loading, rankDifficulty, serverMeta } = useQuizQuestions({
    day,
    category,
    difficulty,
    session,
    userKey,
    favoriteIds,
    reloadKey: quizReloadKey,
    onError: setError,
    onStart: onQuizLoadStart,
  });
  const { leaderboard, setLeaderboard, myRank, loading: rankLoading } = useLeaderboard({
    enabled: view === "rank",
    session,
    userKey,
    onError: setError,
  });
  const { submitting, submitAnswers } = useSubmitAnswers({
    questions,
    selectedIndexes,
    day,
    category,
    difficulty,
    userKey,
    session,
    setQuestions,
    setSelectedIndexes,
    onError: setError,
    onNotice: setNotice,
    onWrongAnswers: (submittedDay, incoming, correctNos) => {
      setWrongAddedDelta(incoming.length);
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
    onRankUpdate: (rank) => setRankMe(rank),
  });
  const { resettingUserKey, resetUserActivity } = useResetUserActivity({
    adminToken: effectiveAdminToken,
    setLeaderboard,
    onError: setError,
    onNotice: setNotice,
  });

  function changeDay(nextDay: number) {
    const normalized = Number.isFinite(nextDay) ? nextDay : 1;
    const next = normalized < 1 ? 365 : normalized > 365 ? 1 : normalized;
    setDay(next);
    setWrongAddedDelta(0);
    localStorage.setItem("auction_quiz_active_day_v1", String(next));
  }

  function resetDay() {
    setSelectedIndexes({});
    setWrongAddedDelta(0);
    setNotice("");
    setError("");
    try {
      const answers = JSON.parse(localStorage.getItem("auction_365_ans_daily5_v1") || "{}");
      const submitted = JSON.parse(localStorage.getItem("auction_365_submitted_daily5_v1") || "{}");
      const graded = JSON.parse(localStorage.getItem("auction_365_graded_daily5_v1") || "{}");
      questions.forEach((question, index) => {
        const storageKey = category === "favorites" ? `fav_${question.id}` : `${day}_${question.id}`;
        const legacyKey = `${day}_${index}`;
        [answers, submitted, graded].forEach((records) => {
          delete records[storageKey];
          if (category !== "favorites") delete records[legacyKey];
        });
      });
      [answers, submitted, graded].forEach((records) => {
        Object.keys(records).forEach((key) => {
          if (category === "favorites" ? key.startsWith("fav_") : (key === String(day) || key.startsWith(`${day}_`))) {
            delete records[key];
          }
        });
      });
      localStorage.setItem("auction_365_ans_daily5_v1", JSON.stringify(answers));
      localStorage.setItem("auction_365_submitted_daily5_v1", JSON.stringify(submitted));
      localStorage.setItem("auction_365_graded_daily5_v1", JSON.stringify(graded));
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
  }

  useEffect(() => {
    localStorage.setItem("auction_365_quiz_diff_mode_v1", difficulty);
  }, [difficulty]);

  function selectOption(question: QuizQuestion, index: number) {
    if (question.isSubmitted) return;
    setSelectedIndexes((current) => ({ ...current, [question.id]: index }));
    try {
      const storageKey = category === "favorites" ? `fav_${question.id}` : `${day}_${question.id}`;
      const answers = JSON.parse(localStorage.getItem("auction_365_ans_daily5_v1") || "{}");
      answers[storageKey] = index;
      localStorage.setItem("auction_365_ans_daily5_v1", JSON.stringify(answers));
    } catch {
      // Selection state remains available in React even if legacy storage is unavailable.
    }
  }

  return (
    <div className="app-shell">
      <AppHeader
        view={view}
        category={category}
        difficulty={difficulty}
        favoriteCount={favoriteIds.length}
        session={session}
        isAdmin={isAdmin}
        guestNickname={getGuestNickname(anonymousUserKey)}
        profileNickname={profileNickname}
        needsNickname={needsNickname}
        onNicknameUpdated={(nextNick) => {
          setProfileNickname(nextNick);
          setNeedsNickname(false);
        }}
        onViewChange={setView}
        onCategoryChange={(nextCategory) => {
          setCategory(nextCategory);
          setWrongAddedDelta(0);
        }}
        onDifficultyChange={setDifficulty}
        onResetDay={resetDay}
        rankDifficulty={rankDifficulty}
        rankMe={rankMe}
        fcm={fcm}
        authSyncing={authSyncing}
      />

      <main className="app-content">
        <StatusAlerts error={error} notice={notice} />

        {view === "create" ? (
          <CreateQuestionView userKey={userKey} accessToken={session?.access_token} onCreated={() => setCategory("anyone")} />
        ) : view === "admin" ? (
          <AdminView accessToken={session?.access_token} />
        ) : view === "automation" ? (
          <AdminAutomationView accessToken={session?.access_token} />
        ) : view === "version" ? (
          <AdminVersionView accessToken={session?.access_token} />
        ) : view === "rank" ? (
          <RankView
            loading={rankLoading}
            users={leaderboard}
            isAdmin={isAdmin}
            currentUserId={session?.user.id}
            resettingUserKey={resettingUserKey}
            onResetUser={(userKey) => void resetUserActivity(userKey)}
            rules={rankRules}
            myRank={myRank}
          />
        ) : (
          <QuizView
            day={day}
            category={category}
            loading={loading}
            submitting={submitting}
            questions={questions}
            selectedIndexes={selectedIndexes}
            favoriteIds={favoriteIds}
            wrongCount={wrongNotes.length}
            wrongAddedCount={wrongAddedDelta}
            isAdmin={isAdmin}
            emptyMessage={serverMeta.message}
            onDayChange={changeDay}
            onOpenWrongNotes={() => {
              setWrongAddedDelta(0);
              setWrongOpen(true);
            }}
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
          />
        )}
      </main>

      {activeCommentQuestion && (
        <CommentsModal
          question={activeCommentQuestion}
          comments={comments}
          loading={commentsLoading}
          session={session}
          isAdmin={isAdmin}
          commentContent={commentContent}
          replyParentId={replyParentId}
          onChangeContent={setCommentContent}
          onSetReplyParent={setReplyParentId}
          onSubmit={(event) => void submitComment(event)}
          onDelete={(id) => void deleteComment(id)}
          onClose={() => setActiveCommentQuestion(null)}
        />
      )}

      {wrongOpen && (
        <WrongNotesModal
          notes={wrongNotes}
          onDeleteNote={deleteWrongNote}
          onClearAll={clearWrongNotes}
          onClose={() => setWrongOpen(false)}
        />
      )}
    </div>
  );
}
