// [임시 비활성화: 오답 지우기/비우기 재활성화 시 useEffect, useState, Trash2 주석 해제]
// import { useEffect, useState } from "react";
// import { Trash2 } from "lucide-react";
import { createPortal } from "react-dom";
import { RotateCcw, X } from "lucide-react";
import { useBackAction } from "../hooks/useAndroidBackHandler";

export type WrongNoteItem = {
  questionId?: string;
  day: number | string;
  no: number;
  q: string;
  picked: string;
  ans: string;
  ex?: string;
};

type WrongNotesModalProps = {
  notes: WrongNoteItem[];
  onDeleteNote?: (index: number) => void;
  onDeleteSelected?: (indices: number[]) => void;
  onClearAll?: () => void;
  onRetry?: () => void;
  onClose: () => void;
};

export function WrongNotesModal({
  notes,
  /* [임시 비활성화: 오답 지우기 / 오답 비우기 기능 - 나중에 재활성화 시 복원]
  onDeleteNote,
  onDeleteSelected,
  onClearAll,
  */
  onRetry,
  onClose,
}: WrongNotesModalProps) {
  /* [임시 비활성화: 오답 비우기 확인 및 선택 인덱스 상태 - 나중에 재활성화 시 복원]
  const [confirmClear, setConfirmClear] = useState(false);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);

  useEffect(() => {
    setSelectedIndices((current) => current.filter((idx) => idx >= 0 && idx < notes.length));
  }, [notes.length]);

  function toggleSelection(sourceIndex: number) {
    setSelectedIndices((current) =>
      current.includes(sourceIndex)
        ? current.filter((idx) => idx !== sourceIndex)
        : [...current, sourceIndex],
    );
  }
  */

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
            📝 오답 노트{" "}
            <span className="wrong-notes-total-label">
              전체 <span className="accent-num">{notes.length}</span>건
            </span>
          </h2>
          <div className="wrong-notes-head-actions">
            {/* [임시 비활성화] 선택 삭제 버튼 - 나중에 재활성화 시 복원
            {selectedIndices.length > 0 && onDeleteSelected && (
              <button
                type="button"
                className="danger-btn"
                onClick={() => {
                  const targets = selectedIndices.slice();
                  setSelectedIndices([]);
                  onDeleteSelected(targets);
                }}
              >
                선택 삭제 ({selectedIndices.length})
              </button>
            )}
            */}
            {/* [임시 비활성화] 오답 비우기 버튼 - 나중에 재활성화 시 복원
            {notes.length > 0 && (
              confirmClear ? (
                <span className="inline-confirm">
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => {
                      setConfirmClear(false);
                      setSelectedIndices([]);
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
            */}
            {notes.length > 0 && onRetry && (
              <button
                type="button"
                className="wrong-retry-btn"
                onClick={onRetry}
                aria-label="오답 다시풀기"
              >
                <RotateCcw size={13} strokeWidth={2.4} aria-hidden="true" />
                <span>다시풀기</span>
              </button>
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
                // const isChecked = selectedIndices.includes(sourceIndex);
                return (
                  <article
                    className="wrong-item"
                    key={`${note.questionId || note.no}-${note.day}-${sourceIndex}`}
                  >
                    <div className="wrong-item-top-row">
                      {/* [임시 비활성화] 오답 선택 체크박스 - 나중에 재활성화 시 복원
                      {onDeleteSelected ? (
                        <label className="wrong-select-label">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelection(sourceIndex)}
                            aria-label={`${dayLabel} #${note.no} 오답 선택`}
                          />
                          <span className="wrong-item-tag">[{dayLabel} · #{note.no}]</span>
                        </label>
                      ) : (
                        <span className="wrong-item-tag">[{dayLabel} · #{note.no}]</span>
                      )}
                      */}
                      <span className="wrong-item-tag">[{dayLabel} · #{note.no}]</span>

                      {/* [임시 비활성화] 개별 오답 지우기 버튼 - 나중에 재활성화 시 복원
                      <button
                        type="button"
                        className="wrong-delete-btn"
                        onClick={() => onDeleteNote && onDeleteNote(sourceIndex)}
                        title="이 오답 삭제"
                        aria-label="이 오답 삭제"
                      >
                        <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
                      </button>
                      */}
                    </div>
                    <p className="wrong-item-q">{note.q}</p>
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
