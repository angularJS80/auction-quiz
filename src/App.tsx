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
import { AdminView } from "./components/AdminView";
import { CreateQuestionView } from "./components/CreateQuestionView";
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
  const [quizReloadKey, setQuizReloadKey] = useState(0);
  const [rankRules, setRankRules] = useState<Record<string, unknown> | null>(null);
  const [rankMe, setRankMe] = useState<{
    totalPoints?: number;
    position?: number | null;
    tier?: { label?: string; key?: string };
  } | null>(null);
  const [wrongOpen, setWrongOpen] = useState(false);
  const [activeCommentQuestion, setActiveCommentQuestion] = useState<QuizQuestion | null>(null);
  const [comments, setComments] = useState<Array<{ id: string | number; content: string; authorName?: string; userKey?: string; replies?: Array<{ id: string | number; content: string; authorName?: string; userKey?: string }> }>>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentContent, setCommentContent] = useState("");
  const [replyParentId, setReplyParentId] = useState<string | number | null>(null);
  const [wrongNotes, setWrongNotes] = useState<Array<{ day: number; no: number; q: string; picked: string; ans: string; ex?: string }>>(() => {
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
  const session = useSupabaseSession();
  const [anonymousUserKey] = useState(getAnonymousUserKey);
  const [view, setView] = useState<"quiz" | "rank" | "admin" | "create">("quiz");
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

  async function toggleFavorite(questionId: string) {
    const shouldFavorite = !favoriteIds.includes(questionId);
    setFavoriteIds((current) =>
      shouldFavorite ? [...current, questionId] : current.filter((id) => id !== questionId),
    );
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
           authorName: (session.user.user_metadata?.nickname as string | undefined) || session.user.email || "익명",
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
   if (!session?.access_token || !window.confirm("의견을 삭제하시겠습니까?")) return;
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
   if (!window.confirm("오답노트 전체를 삭제하시겠습니까?")) return;
   setWrongNotes([]);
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
  const { questions, setQuestions, loading, rankDifficulty } = useQuizQuestions({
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
    onRankUpdate: (rank) => setRankMe(rank),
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
    const normalized = Number.isFinite(nextDay) ? nextDay : 1;
    const next = normalized < 1 ? 365 : normalized > 365 ? 1 : normalized;
    setDay(next);
    localStorage.setItem("auction_quiz_active_day_v1", String(next));
  }

  function resetDay() {
    if (!window.confirm(`${day}일차를 다시 풀겠습니까?`)) return;
    setSelectedIndexes({});
    setNotice("");
    setError("");
    try {
      const answers = JSON.parse(localStorage.getItem("auction_365_ans_daily5_v1") || "{}");
      const submitted = JSON.parse(localStorage.getItem("auction_365_submitted_daily5_v1") || "{}");
      const graded = JSON.parse(localStorage.getItem("auction_365_graded_daily5_v1") || "{}");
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
      // Reload the questions even if legacy records are malformed.
    }
    setQuizReloadKey((current) => current + 1);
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
    <main className="quiz-page">
      <AppHeader
        view={view}
        day={day}
        category={category}
        difficulty={difficulty}
        session={session}
        isAdmin={isAdmin}
        onViewChange={setView}
        onDayChange={changeDay}
        onCategoryChange={setCategory}
        onDifficultyChange={setDifficulty}
        onResetDay={resetDay}
        rankDifficulty={rankDifficulty}
        rankMe={rankMe}
      />

      <StatusAlerts error={error} notice={notice} />

      {view === "create" ? (
        <CreateQuestionView userKey={userKey} accessToken={session?.access_token} onCreated={() => setCategory("anyone")} />
      ) : view === "admin" ? (
        <AdminView accessToken={session?.access_token} />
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
          loading={loading}
          questions={questions}
          selectedIndexes={selectedIndexes}
          favoriteIds={favoriteIds}
          onToggleFavorite={(question) => void toggleFavorite(question.id)}
          onSelectOption={selectOption}
          accessToken={session?.access_token}
          onOpenComments={(question) => void openComments(question)}
        />
      )}

      {activeCommentQuestion && (
        <section className="comments-panel" role="dialog" aria-modal="true" aria-label="의견">
          <div className="comments-heading">
            <h2>의견 · #{activeCommentQuestion.no}</h2>
            <button type="button" onClick={() => setActiveCommentQuestion(null)}>닫기</button>
          </div>
          {commentsLoading ? <p>불러오는 중...</p> : comments.length ? comments.map((comment) => (
            <article key={comment.id}>
              <strong>{comment.authorName || "익명"}</strong>
              <p>{comment.content}</p>
              {session && <button type="button" onClick={() => setReplyParentId(comment.id)}>답글</button>}
              {session && (String(comment.userKey || "") === session.user.id || isAdmin) && (
                <button type="button" onClick={() => void deleteComment(comment.id)}>삭제</button>
              )}
              {comment.replies?.map((reply) => (
                <article className="comment-reply" key={reply.id}>
                  <strong>{reply.authorName || "익명"}</strong>
                  <p>{reply.content}</p>
                  {session && (String(reply.userKey || "") === session.user.id || isAdmin) && (
                    <button type="button" onClick={() => void deleteComment(reply.id)}>삭제</button>
                  )}
                </article>
              ))}
            </article>
          )) : <p>등록된 의견이 없습니다.</p>}
          {session ? (
            <form onSubmit={submitComment}>
              {replyParentId !== null && (
                <div className="comment-reply-banner">
                  답글 작성 중
                  <button type="button" onClick={() => setReplyParentId(null)}>취소</button>
                </div>
              )}
              <textarea value={commentContent} onChange={(event) => setCommentContent(event.target.value)} required />
              <button type="submit">의견 등록</button>
            </form>
          ) : <p>의견을 등록하려면 로그인해 주세요.</p>}
        </section>
      )}

      {view === "quiz" && <button type="button" className="wrong-notes-button" onClick={() => setWrongOpen(true)}>
        오답노트 ({wrongNotes.length})
      </button>}
      {wrongOpen && (
        <section className="wrong-notes-panel" role="dialog" aria-modal="true" aria-label="오답노트">
          <div className="wrong-notes-heading">
            <h2>오답노트</h2>
            <div>
              {wrongNotes.length > 0 && <button type="button" onClick={clearWrongNotes}>전체 삭제</button>}
              <button type="button" onClick={() => setWrongOpen(false)}>닫기</button>
            </div>
          </div>
          {wrongNotes.length ? wrongNotes.map((note, index) => (
            <article key={`${note.day}-${note.no}-${index}`}>
              <div className="wrong-note-item-heading">
                <strong>{note.day}일차 #{note.no}</strong>
                <button type="button" onClick={() => deleteWrongNote(index)}>삭제</button>
              </div>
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
