import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Session } from "@supabase/supabase-js";
import type { QuizQuestion } from "../types";
import { useBackAction } from "../hooks/useAndroidBackHandler";

export type CommentItem = {
  id: string | number;
  content: string;
  authorName?: string;
  userKey?: string;
  parentId?: string | number | null;
  replies?: CommentItem[];
};

type FlattenedReply = {
  node: CommentItem;
  depth: number;
  parentAuthorName: string;
};

function flattenReplies(root: CommentItem): FlattenedReply[] {
  const result: FlattenedReply[] = [];

  const walk = (parent: CommentItem, depth: number) => {
    if (!Array.isArray(parent.replies) || parent.replies.length === 0) return;
    const parentAuthorName = (parent.authorName || "익명").trim() || "익명";
    for (const child of parent.replies) {
      result.push({ node: child, depth, parentAuthorName });
      walk(child, depth + 1);
    }
  };

  walk(root, 1);
  return result;
}

type CommentsModalProps = {
  question: QuizQuestion;
  comments: CommentItem[];
  loading: boolean;
  session: Session | null;
  isAdmin: boolean;
  commentContent: string;
  replyParentId: string | number | null;
  highlightCommentId?: string | number | null;
  highlightReplyId?: string | number | null;
  onChangeContent: (value: string) => void;
  onSetReplyParent: (id: string | number | null) => void;
  onSubmit: (event: React.FormEvent) => void;
  onDelete: (id: string | number) => void;
  onClose: () => void;
};

export function CommentsModal({
  question,
  comments,
  loading,
  session,
  isAdmin,
  commentContent,
  replyParentId,
  highlightCommentId,
  highlightReplyId,
  onChangeContent,
  onSetReplyParent,
  onSubmit,
  onDelete,
  onClose,
}: CommentsModalProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | number | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  useBackAction(90, true, onClose);

  const authorById = useMemo(() => {
    const map = new Map<string, string>();
    const register = (items: CommentItem[]) => {
      for (const item of items) {
        map.set(String(item.id), (item.authorName || "익명").trim() || "익명");
        if (Array.isArray(item.replies) && item.replies.length > 0) {
          register(item.replies);
        }
      }
    };
    register(comments);
    return map;
  }, [comments]);

  useEffect(() => {
    if (loading || !comments.length) return;
    const targetId = highlightReplyId ?? highlightCommentId;
    if (targetId === null || targetId === undefined || String(targetId).trim() === "") return;
    const container = panelRef.current;
    if (!container) return;
    const elements = container.querySelectorAll<HTMLElement>("[data-comment-id]");
    for (const el of elements) {
      if (el.dataset.commentId === String(targetId)) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        break;
      }
    }
  }, [comments, highlightCommentId, highlightReplyId, loading]);

  function renderDeleteAction(id: string | number) {
    if (confirmDeleteId === id) {
      return (
        <span className="inline-confirm comment-confirm-group">
          <button
            type="button"
            className="comment-action-btn is-danger"
            onClick={() => {
              setConfirmDeleteId(null);
              onDelete(id);
            }}
          >
            확인 삭제
          </button>
          <button
            type="button"
            className="comment-action-btn"
            onClick={() => setConfirmDeleteId(null)}
          >
            취소
          </button>
        </span>
      );
    }
    return (
      <button
        type="button"
        className="comment-action-btn"
        onClick={() => setConfirmDeleteId(id)}
      >
        삭제
      </button>
    );
  }

  const replyTargetAuthor =
    replyParentId !== null ? authorById.get(String(replyParentId)) || "" : "";

  return createPortal(
    <div
      className="modal-backdrop-react"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={panelRef}
        className="comments-panel modal-card-react"
        role="dialog"
        aria-modal="true"
        aria-label="의견"
      >
        <div className="comments-heading">
          <h2>
            의견 · #{question.no}
            {!loading && comments.length > 0 ? ` (${comments.length})` : ""}
          </h2>
          <button type="button" className="auth-button" onClick={onClose}>
            닫기
          </button>
        </div>

        <div className="comment-thread-list">
          {!loading && comments.length ? (
            comments.map((comment) => {
              const isHighlightedComment =
                highlightCommentId !== null &&
                highlightCommentId !== undefined &&
                String(comment.id) === String(highlightCommentId);
              const flatReplies = flattenReplies(comment);
              const canDeleteRoot = Boolean(
                session && (String(comment.userKey || "") === session.user.id || isAdmin),
              );

              return (
                <div
                  key={comment.id}
                  data-comment-id={String(comment.id)}
                  className={[
                    "comment-thread-card",
                    isHighlightedComment ? "is-push-highlighted" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <div className="comment-root-body">
                    <div className="comment-author-row">
                      <strong className="comment-author-name">{comment.authorName || "익명"}</strong>
                    </div>
                    <p className="comment-content-text">{comment.content}</p>
                    <div className="comment-actions-row">
                      {session && (
                        <button
                          type="button"
                          className="comment-action-btn"
                          onClick={() => onSetReplyParent(comment.id)}
                        >
                          답글
                        </button>
                      )}
                      {canDeleteRoot && renderDeleteAction(comment.id)}
                    </div>
                  </div>

                  {flatReplies.length > 0 && (
                    <div className="comment-replies-list" role="list" aria-label="답글 목록">
                      {flatReplies.map(({ node, depth, parentAuthorName }) => {
                        const isReplyHighlighted =
                          highlightReplyId !== null &&
                          highlightReplyId !== undefined &&
                          String(node.id) === String(highlightReplyId);
                        const canDeleteReply = Boolean(
                          session && (String(node.userKey || "") === session.user.id || isAdmin),
                        );

                        return (
                          <div
                            key={node.id}
                            role="listitem"
                            data-comment-id={String(node.id)}
                            className={[
                              "comment-reply-item",
                              isReplyHighlighted ? "is-push-highlighted" : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                          >
                            <div className="comment-author-row">
                              <strong className="comment-author-name">
                                {node.authorName || "익명"}
                              </strong>
                              {isReplyHighlighted && (
                                <span className="comment-new-badge">새 답변</span>
                              )}
                            </div>
                            <p className="comment-content-text">
                              {depth >= 2 && (
                                <span className="comment-mention">@{parentAuthorName}</span>
                              )}
                              {node.content}
                            </p>
                            <div className="comment-actions-row">
                              {session && (
                                <button
                                  type="button"
                                  className="comment-action-btn"
                                  onClick={() => onSetReplyParent(node.id)}
                                >
                                  답글
                                </button>
                              )}
                              {canDeleteReply && renderDeleteAction(node.id)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <p className="comment-empty-text">등록된 의견이 없습니다.</p>
          )}
        </div>

        {session ? (
          <form onSubmit={onSubmit}>
            {replyParentId !== null && (
              <div className="comment-reply-banner">
                <span>
                  {replyTargetAuthor ? `${replyTargetAuthor}님에게 답글 작성 중` : "답글 작성 중"}
                </span>
                <button
                  type="button"
                  className="comment-reply-cancel-btn"
                  onClick={() => onSetReplyParent(null)}
                >
                  취소
                </button>
              </div>
            )}
            <textarea
              value={commentContent}
              onChange={(event) => onChangeContent(event.target.value)}
              placeholder="문제 풀이나 법리 해석에 대한 의견을 남겨보세요."
              required
            />
            <button type="submit" className="auth-submit">
              의견 등록
            </button>
          </form>
        ) : (
          <p className="comment-empty-text">의견을 등록하려면 로그인해 주세요.</p>
        )}
      </section>
    </div>,
    document.body,
  );
}
