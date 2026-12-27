import { useEffect, useRef } from "react";
import type { QuestionCategory } from "../types";

export type AuctionQuizPushMessage = {
  id: string;
  title: string | null;
  body: string | null;
  data: Record<string, string>;
  targetUrl: string | null;
  source: "received" | "notification_tap";
};

export type NormalizedPushIntent =
  | {
      kind: "comment_reply";
      questionId: string;
      questionNo: string;
      category?: QuestionCategory;
      day?: number;
      commentId: string;
      replyId: string;
      title: string;
      body: string;
    }
  | {
      kind: "today_question";
      category: QuestionCategory;
      day?: number;
      title: string;
      body: string;
    };

const PUSH_QUERY_KEYS = [
  "pushType",
  "pushId",
  "questionId",
  "questionNo",
  "category",
  "day",
  "commentId",
  "parentId",
  "replyId",
  "replyAuthorName",
  "replyContent",
] as const;

function parseSafeTargetUrlParams(targetUrl: string | null | undefined): URLSearchParams | null {
  if (!targetUrl || typeof targetUrl !== "string") return null;
  try {
    const parsed = new URL(targetUrl, window.location.origin);
    return parsed.searchParams;
  } catch {
    return null;
  }
}

function normalizePushCategory(raw: string | undefined): QuestionCategory | undefined {
  if (raw === "essential" || raw === "practice" || raw === "anyone") return raw;
  return undefined;
}

function parsePositiveDay(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 365 ? parsed : undefined;
}

export function normalizePushIntent(message: AuctionQuizPushMessage): NormalizedPushIntent | null {
  const urlParams = parseSafeTargetUrlParams(message.targetUrl);
  const rawData = message.data && typeof message.data === "object" ? message.data : {};

  const getField = (key: string, altKey?: string): string => {
    const fromData = rawData[key] ?? (altKey ? rawData[altKey] : undefined);
    if (typeof fromData === "string" && fromData.trim()) return fromData.trim();
    const fromUrl = urlParams?.get(key) ?? (altKey ? urlParams?.get(altKey) : null);
    return fromUrl ? fromUrl.trim() : "";
  };

  const pushType = getField("type", "pushType").toLowerCase();
  const questionId = getField("questionId");
  const questionNo = getField("questionNo");
  const commentId = getField("commentId", "parentId");
  const replyId = getField("replyId");
  const category = normalizePushCategory(getField("category"));
  const day = parsePositiveDay(getField("day"));

  if (
    pushType === "comment_reply" ||
    pushType === "comment" ||
    ((questionId || questionNo) && (commentId || replyId))
  ) {
    if (!questionId && !questionNo) return null;
    const replyAuthorName = getField("replyAuthorName");
    const replyContent = getField("replyContent");
    const defaultBody = replyAuthorName && replyContent
      ? `${replyAuthorName}: ${replyContent}`
      : replyContent || "등록하신 의견에 새로운 답변이 달렸습니다.";
    return {
      kind: "comment_reply",
      questionId,
      questionNo,
      category,
      day,
      commentId,
      replyId,
      title: message.title?.trim() || "내 의견에 답변이 달렸습니다",
      body: message.body?.trim() || defaultBody,
    };
  }

  if (
    pushType === "today_question" ||
    pushType === "daily_reminder" ||
    pushType === "today_quiz" ||
    getField("topic").toLowerCase() === "today_question"
  ) {
    return {
      kind: "today_question",
      category: category ?? "essential",
      day,
      title: message.title?.trim() || "오늘의 5문제를 잊지 않으셨죠?",
      body: message.body?.trim() || "오늘의 주택 경매 권리분석 퀴즈를 풀어보세요.",
    };
  }

  return null;
}

function readColdStartPushMessage(): AuctionQuizPushMessage | null {
  try {
    const url = new URL(window.location.href);
    const params = url.searchParams;
    const pushType = params.get("pushType") || params.get("type") || "";
    const questionId = params.get("questionId") || "";
    const questionNo = params.get("questionNo") || "";
    const commentId = params.get("commentId") || params.get("parentId") || "";
    const replyId = params.get("replyId") || "";

    const hasPushLaunch =
      Boolean(pushType) ||
      Boolean((questionId || questionNo) && (commentId || replyId));

    if (!hasPushLaunch) return null;

    const data: Record<string, string> = {};
    params.forEach((value, key) => {
      if (value) data[key] = value;
    });
    if (pushType && !data.type) data.type = pushType;

    const message: AuctionQuizPushMessage = {
      id: params.get("pushId") || `url-${pushType || "push"}-${questionId || questionNo}-${replyId || commentId || "0"}`,
      title: null,
      body: null,
      data,
      targetUrl: url.toString(),
      source: "notification_tap",
    };

    for (const key of PUSH_QUERY_KEYS) {
      params.delete(key);
    }
    if (params.get("type") === pushType) {
      params.delete("type");
    }
    const cleanUrl = `${url.pathname}${params.toString() ? `?${params.toString()}` : ""}${url.hash}`;
    window.history.replaceState(null, "", cleanUrl);

    return message;
  } catch {
    return null;
  }
}

export function useAuctionQuizPush(
  onPush: (message: AuctionQuizPushMessage) => void,
) {
  const onPushRef = useRef(onPush);
  onPushRef.current = onPush;
  const coldStartHandledRef = useRef(false);

  useEffect(() => {
    if (!coldStartHandledRef.current) {
      coldStartHandledRef.current = true;
      const coldStartMessage = readColdStartPushMessage();
      if (coldStartMessage) {
        try {
          const consumed = JSON.parse(localStorage.getItem("auction_quiz_consumed_pushes_v1") || "[]") as string[];
          if (Array.isArray(consumed) && consumed.includes(coldStartMessage.id)) {
            return;
          }
        } catch {}
        onPushRef.current(coldStartMessage);
      }
    }

    const handlePush = (event: Event) => {
      const detail = (event as CustomEvent<AuctionQuizPushMessage | undefined>).detail;
      if (!detail || typeof detail !== "object") return;
      const pushId = typeof detail.id === "string" && detail.id ? detail.id : `push-${Date.now()}`;
      try {
        const consumed = JSON.parse(localStorage.getItem("auction_quiz_consumed_pushes_v1") || "[]") as string[];
        if (Array.isArray(consumed) && consumed.includes(pushId)) {
          return;
        }
      } catch {}

      onPushRef.current({
        id: pushId,
        title: typeof detail.title === "string" ? detail.title : null,
        body: typeof detail.body === "string" ? detail.body : null,
        data: detail.data && typeof detail.data === "object" ? detail.data : {},
        targetUrl: typeof detail.targetUrl === "string" ? detail.targetUrl : null,
        source: detail.source === "notification_tap" ? "notification_tap" : "received",
      });
    };

    window.addEventListener("auction-quiz-push-received", handlePush);
    return () => {
      window.removeEventListener("auction-quiz-push-received", handlePush);
    };
  }, []);
}
