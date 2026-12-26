import { useState } from "react";
import { createPortal } from "react-dom";
import { Trash2, X } from "lucide-react";
import { useBackAction } from "../hooks/useAndroidBackHandler";

export type WrongNoteItem = {
  day: number | string;
  no: number;
  q: string;
  picked: string;
  ans: string;
  ex?: string;
};

type WrongNotesModalProps = {
  notes: WrongNoteItem[];
  onDeleteNote: (index: number) => void;
  onClearAll: () => void;
  onClose: () => void;
};

export function WrongNotesModal({
  notes,
  onDeleteNote,
  onClearAll,
  onClose,
}: WrongNotesModalProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  useBackAction(90, true, onClose);

  return createPortal(
    <div
      className="modal-backdrop-react"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="wrong-notes-panel modal-card-react" role="dialog" aria-modal="true" aria-label="오답 노트">
        <div className="wrong-notes-heading">
          <h2>
            📝 오답 노트 (<span className="accent-num">{notes.length}</span>)
          </h2>
          <div className="wrong-notes-head-actions">
            {notes.length > 0 && (
              confirmClear ? (
                <span className="inline-confirm">
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => {
                      setConfirmClear(false);
                      onClearAll();
                    }}
                  >
                    전체 삭제
                  </button>
                  <button type="button" className="auth-button" onClick={() => setConfirmClear(false)}>취소</button>
                </span>
              ) : (
                <button type="button" className="auth-button" onClick={() => setConfirmClear(true)}>
                  오답 비우기
                </button>
              )
            )}
            <button type="button" className="auth-button wrong-close-btn" onClick={onClose} aria-label="닫기">
              <X size={14} aria-hidden="true" />
              <span>닫기</span>
            </button>
          </div>
        </div>

        <div className="wrong-notes-list">
          {notes.length ? (
            notes
              .slice()
              .reverse()
              .map((note, reverseIndex) => {
                const sourceIndex = notes.length - 1 - reverseIndex;
                const dayLabel = note.day === "관심" ? "관심" : `${note.day}일`;
                return (
                  <article className="wrong-item" key={`${note.day}-${note.no}-${sourceIndex}`}>
                    <button
                      type="button"
                      className="wrong-delete-btn"
                      onClick={() => onDeleteNote(sourceIndex)}
                      title="이 오답 삭제"
                      aria-label="이 오답 삭제"
                    >
                      <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
                    </button>
                    <p className="wrong-item-q">
                      <span className="wrong-item-tag">[{dayLabel} · #{note.no}]</span>
                      {note.q}
                    </p>
                    {note.picked && note.picked.trim() !== note.ans.trim() && (
                      <p className="wrong-item-picked">내 선택: {note.picked}</p>
                    )}
                    <p className="wrong-item-ans">정답: {note.ans}</p>
                    {note.ex && note.ex.trim() !== note.ans.trim() && (
                      <p className="wrong-note-explain">{note.ex}</p>
                    )}
                  </article>
                );
              })
          ) : (
            <div className="wrong-notes-empty">아직 기록된 오답이 없습니다.</div>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
