import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Session } from "@supabase/supabase-js";
import { AlertTriangle, LoaderCircle, X } from "lucide-react";
import { deleteCurrentUser } from "../api";
import { clearWithdrawnAccountStorage, getGuestNickname } from "../auth";
import { supabase } from "../hooks/useSupabaseSession";
import { clearBillingAccessToken } from "../hooks/useAndroidBilling";
import { useBackAction } from "../hooks/useAndroidBackHandler";

type WithdrawAccountModalProps = {
  open: boolean;
  session: Session;
  isAdmin: boolean;
  expectedNickname?: string;
  onClose: () => void;
  onWithdrawn: (message: string) => void;
};

export function WithdrawAccountModal({
  open,
  session,
  isAdmin,
  expectedNickname,
  onClose,
  onWithdrawn,
}: WithdrawAccountModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [confirmInput, setConfirmInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const targetNickname = (
    expectedNickname ||
    (session.user.user_metadata?.nickname as string | undefined) ||
    getGuestNickname(session.user.id)
  ).trim();

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setConfirmInput("");
    setBusy(false);
    setError("");
  }, [open]);

  useBackAction(90, open, () => {
    if (busy) return true;
    if (step === 2) {
      setStep(1);
      setError("");
      return true;
    }
    onClose();
    return true;
  });

  if (!open) return null;

  const isMatched = Boolean(targetNickname) && confirmInput.trim() === targetNickname;

  async function handleWithdraw(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isAdmin || !isMatched || busy) return;

    setBusy(true);
    setError("");
    try {
      const result = await deleteCurrentUser(session.access_token);
      if (supabase) {
        try {
          await supabase.auth.signOut({ scope: "local" });
        } catch {
          // Account is already deleted on the server; proceed with local cleanup.
        }
      }
      clearBillingAccessToken();
      clearWithdrawnAccountStorage(session.user.id);
      onWithdrawn(
        result.message || "회원 탈퇴가 완료되었습니다. 모든 서비스 데이터와 계정이 삭제되었습니다.",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "회원 탈퇴 처리에 실패했습니다.");
      setBusy(false);
    }
  }

  return createPortal(
    <div
      className="modal-backdrop-react withdraw-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        className="modal-card-react withdraw-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="withdraw-modal-title"
      >
        <div className="modal-card-header">
          <div className="withdraw-modal-heading">
            <span className="withdraw-modal-icon" aria-hidden="true">
              <AlertTriangle size={18} strokeWidth={2.2} />
            </span>
            <div>
              <h2 id="withdraw-modal-title">
                {step === 1 ? "회원 탈퇴 안내" : "닉네임 확인"}
              </h2>
              <span className="withdraw-step-text">{step} / 2 단계</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            disabled={busy}
            aria-label="닫기"
          >
            <X size={16} strokeWidth={2.2} />
          </button>
        </div>

        {step === 1 ? (
          <div className="withdraw-modal-body">
            <p className="withdraw-lead">
              탈퇴 시 아래의 모든 학습 기록과 계정 정보가 즉시 삭제되며 복구할 수 없습니다.
            </p>
            <ul className="withdraw-impact-list">
              <li>프로필 및 닉네임</li>
              <li>랭킹 점수 · 티어 · 연속 학습 기록</li>
              <li>문제 풀이 이력 · 오답노트 · 관심 문제</li>
              <li>작성한 의견 · 답글 및 알림 설정</li>
              <li>로그인 계정 정보</li>
            </ul>
            {isAdmin && (
              <p className="withdraw-admin-note" role="alert">
                관리자 계정은 보안상 자가 탈퇴할 수 없습니다.
              </p>
            )}
            <div className="withdraw-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={onClose}
              >
                취소
              </button>
              <button
                type="button"
                className="btn-danger-solid"
                disabled={isAdmin}
                onClick={() => {
                  setError("");
                  setConfirmInput("");
                  setStep(2);
                }}
              >
                다음 단계
              </button>
            </div>
          </div>
        ) : (
          <form className="withdraw-modal-body" onSubmit={(event) => void handleWithdraw(event)}>
            <p className="withdraw-lead">
              최종 확인을 위해 현재 닉네임 <strong className="withdraw-target-nick">{targetNickname}</strong> 을(를) 동일하게 입력해 주세요.
            </p>
            <label className="withdraw-confirm-field">
              <span>닉네임 입력</span>
              <input
                type="text"
                value={confirmInput}
                onChange={(event) => {
                  setConfirmInput(event.target.value);
                  if (error) setError("");
                }}
                placeholder={targetNickname}
                autoComplete="off"
                autoFocus
                disabled={busy}
              />
            </label>
            {confirmInput.length > 0 && !isMatched && (
              <p className="withdraw-mismatch-hint">입력한 닉네임이 일치하지 않습니다.</p>
            )}
            {error && (
              <p className="withdraw-error-msg" role="alert">
                {error}
              </p>
            )}
            <div className="withdraw-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => {
                  setStep(1);
                  setError("");
                }}
              >
                이전
              </button>
              <button
                type="submit"
                className="btn-danger-solid"
                disabled={!isMatched || busy}
              >
                {busy ? (
                  <>
                    <LoaderCircle size={14} className="spin" aria-hidden="true" />
                    <span>탈퇴 처리 중...</span>
                  </>
                ) : (
                  <span>회원 탈퇴 완료</span>
                )}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>,
    document.body,
  );
}
