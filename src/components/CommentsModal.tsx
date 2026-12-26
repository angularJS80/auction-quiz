import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Session } from "@supabase/supabase-js";
import type { QuizQuestion } from "../types";
import { useBackAction } from "../hooks/useAndroidBackHandler";

export type CommentItem = {
  id: string | number;
  content: string;
  authorName?: string;
  userKey?: string;
  replies?: Array<{
    id: string | number;
    content: string;
    authorName?: string;
    userKey?: string;
  }>;
};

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
        <span className="inline-confirm">
          <button
            type="button"
            className="danger-btn"
            onClick={() => {
              setConfirmDeleteId(null);
              onDelete(id);
            }}
          >
            확인 삭제
          </button>
          <button type="button" onClick={() => setConfirmDeleteId(null)}>취소</button>
        </span>
      );
    }
    return (
      <button type="button" onClick={() => setConfirmDeleteId(id)}>삭제</button>
    );
  }

  return createPortal(
    <div
      className="modal-backdrop-react"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section ref={panelRef} className="comments-panel modal-card-react" role="dialog" aria-modal="true" aria-label="의견">
        <div className="comments-heading">
          <h2>
            의견 · #{question.no}
            {!loading && comments.length > 0 ? ` (${comments.length})` : ""}
          </h2>
          <button type="button" className="auth-button" onClick={onClose}>닫기</button>
        </div>
        {!loading && comments.length ? (
          comments.map((comment) => {
            const isHighlightedComment =
              highlightCommentId !== null &&
              highlightCommentId !== undefined &&
              String(comment.id) === String(highlightCommentId);

            const renderNode = (
              node: {
                id: string | number;
                content: string;
                authorName?: string;
                userKey?: string;
                replies?: Array<any>;
              },
              isReplyNode = false,
            ) => {
              const targetId = isReplyNode ? highlightReplyId : highlightCommentId;
              const isNodeHighlighted =
                targetId !== null &&
                targetId !== undefined &&
                String(node.id) === String(targetId);

              return (
                <article
                  key={node.id}
                  data-comment-id={String(node.id)}
                  className={[
                    isReplyNode ? "comment-reply" : "",
                    isNodeHighlighted ? "is-push-highlighted" : "",
                  ].filter(Boolean).join(" ")}
                >
                  <div className="comment-author-row">
                    <strong>{node.authorName || "익명"}</strong>
                    {isNodeHighlighted && isReplyNode && <span className="comment-new-badge">새 답변</span>}
                  </div>
                  <p>{node.content}</p>
                  <div className="comment-actions-row">
                    {session && (
                      <button type="button" onClick={() => onSetReplyParent(node.id)}>
                        답글
                      </button>
                    )}
                    {session && (String(node.userKey || "") === session.user.id || isAdmin) && renderDeleteAction(node.id)}
                  </div>
                  {Array.isArray(node.replies) && node.replies.map((child) => renderNode(child, true))}
                </article>
              );
            };

            return (
              <article
                key={comment.id}
                data-comment-id={String(comment.id)}
                className={isHighlightedComment ? "is-push-highlighted" : undefined}
              >
                {renderNode(comment, false)}
              </article>
            );
          })
        ) : (
          <p>등록된 의견이 없습니다.</p>
        )}
        {session ? (
          <form onSubmit={onSubmit}>
            {replyParentId !== null && (
              <div className="comment-reply-banner">
                답글 작성 중
                <button type="button" onClick={() => onSetReplyParent(null)}>취소</button>
              </div>
            )}
            <textarea
              value={commentContent}
              onChange={(event) => onChangeContent(event.target.value)}
              placeholder="문제 풀이나 법리 해석에 대한 의견을 남겨보세요."
              required
            />
            <button type="submit" className="auth-submit">의견 등록</button>
          </form>
        ) : (
          <p>의견을 등록하려면 로그인해 주세요.</p>
        )}
      </section>
    </div>,
    document.body,
  );
}
