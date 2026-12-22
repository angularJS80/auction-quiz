import { useState } from "react";

export type WrongNoteItem = {
  day: number;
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

  return (
    <div
      className="modal-backdrop-react"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="wrong-notes-panel modal-card-react" role="dialog" aria-modal="true" aria-label="오답노트">
        <div className="wrong-notes-heading">
          <h2>오답노트 ({notes.length})</h2>
          <div>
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
                    전체 삭제 확인
                  </button>
                  <button type="button" onClick={() => setConfirmClear(false)}>취소</button>
                </span>
              ) : (
                <button type="button" className="auth-button" onClick={() => setConfirmClear(true)}>전체 삭제</button>
              )
            )}
            <button type="button" className="auth-button" onClick={onClose}>닫기</button>
          </div>
        </div>
        {notes.length ? (
          notes.map((note, index) => (
            <article key={`${note.day}-${note.no}-${index}`}>
              <div className="wrong-note-item-heading">
                <strong>D{note.day} · #{note.no}</strong>
                <button type="button" onClick={() => onDeleteNote(index)}>삭제</button>
              </div>
              <p>{note.q}</p>
              <p>선택: {note.picked}</p>
              <p>정답: {note.ans}</p>
              {note.ex && <p className="wrong-note-explain">{note.ex}</p>}
            </article>
          ))
        ) : (
          <p>저장된 오답이 없습니다.</p>
        )}
      </section>
    </div>
  );
}
