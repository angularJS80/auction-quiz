import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, RefreshCw, UserCheck } from "lucide-react";
import { apiRequest } from "../api";
import { generateRandomGuestNickname, saveGuestNickname } from "../auth";
import { supabase } from "../hooks/useSupabaseSession";

type GuestNicknameModalProps = {
  defaultNickname: string;
  onConfirmed: (result: { nickname: string; anonymousAuthActive: boolean }) => void;
  onOpenLogin: () => void;
};

type NicknameCheckResult = {
  available?: boolean;
  valid?: boolean;
  message?: string;
};

function validateNickname(value: string) {
  if (value.length < 2 || value.length > 20 || value.includes("@")) {
    return "닉네임은 2~20자이며 @를 포함할 수 없습니다.";
  }
  return "";
}

export function GuestNicknameModal({
  defaultNickname,
  onConfirmed,
  onOpenLogin,
}: GuestNicknameModalProps) {
  const [nickname, setNickname] = useState(defaultNickname);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [feedbackKind, setFeedbackKind] = useState<"ok" | "err" | "">("");

  async function checkAvailability(value: string): Promise<{ ok: boolean; checked: boolean; message: string }> {
    try {
      const data = await apiRequest<NicknameCheckResult>(
        `/api/nicknames/check?nickname=${encodeURIComponent(value)}`,
      );
      const isOk = data.valid !== false && data.available !== false;
      return {
        ok: isOk,
        checked: true,
        message:
          data.message ||
          (isOk ? "사용 가능한 닉네임입니다." : "이미 사용 중이거나 사용할 수 없는 닉네임입니다."),
      };
    } catch {
      return { ok: true, checked: false, message: "" };
    }
  }

  async function handleCheckClick() {
    const value = nickname.trim();
    const validationError = validateNickname(value);
    if (validationError) {
      setFeedback(validationError);
      setFeedbackKind("err");
      return;
    }

    setChecking(true);
    setFeedback("");
    setFeedbackKind("");
    try {
      const result = await checkAvailability(value);
      if (result.checked) {
        setFeedback(result.message);
        setFeedbackKind(result.ok ? "ok" : "err");
      } else {
        setFeedback("중복 확인에 실패했습니다. 잠시 후 다시 시도해 주세요.");
        setFeedbackKind("err");
      }
    } finally {
      setChecking(false);
    }
  }

  function handleShuffle() {
    setNickname(generateRandomGuestNickname());
    setFeedback("");
    setFeedbackKind("");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const value = nickname.trim();
    const validationError = validateNickname(value);
    if (validationError) {
      setFeedback(validationError);
      setFeedbackKind("err");
      return;
    }

    setSubmitting(true);
    setFeedback("");
    setFeedbackKind("");
    try {
      const availability = await checkAvailability(value);
      if (availability.checked && !availability.ok) {
        setFeedback(availability.message);
        setFeedbackKind("err");
        return;
      }

      let anonymousAuthActive = false;

      if (supabase) {
        try {
          const { data, error } = await supabase.auth.signInAnonymously({
            options: {
              data: { nickname: value },
            },
          });

          if (!error && data.session?.access_token) {
            anonymousAuthActive = true;
            try {
              await apiRequest<{ nickname?: string }>("/api/profile/nickname", {
                method: "PUT",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${data.session.access_token}`,
                },
                body: JSON.stringify({ nickname: value }),
              });
            } catch (nickError) {
              const message = nickError instanceof Error ? nickError.message : "";
              if (/중복|사용 중|이미/.test(message)) {
                setFeedback(message);
                setFeedbackKind("err");
                return;
              }
              // Keep the anonymous session and user_metadata.nickname if profile sync fails temporarily.
            }
          }
        } catch {
          // Gracefully fall back to local guest nickname if anonymous auth is unavailable.
        }
      }

      if (!anonymousAuthActive) {
        setFeedback("게스트 세션 토큰을 발급하지 못했습니다. 로그인 / 회원가입으로 이용해 주세요.");
        setFeedbackKind("err");
        return;
      }

      saveGuestNickname(value);
      onConfirmed({ nickname: value, anonymousAuthActive });
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div className="modal-backdrop-react guest-nick-backdrop" role="presentation">
      <div
        className="auth-modal-card guest-nick-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-nick-title"
      >
        <div className="guest-nick-head">
          <div className="guest-nick-icon" aria-hidden="true">
            <UserCheck size={20} strokeWidth={2.2} />
          </div>
          <div>
            <h2 id="guest-nick-title">닉네임으로 시작하기</h2>
            <p className="guest-nick-desc">
              랭킹에 표시될 이름입니다. 자동 입력된 이름을 그대로 쓰거나 변경할 수 있어요.
            </p>
          </div>
        </div>

        <form className="auth-form-stack" onSubmit={(event) => void handleSubmit(event)}>
          <label className="field-label">
            닉네임 (2~20자, @ 불가)
            <div className="guest-nick-input-row">
              <input
                value={nickname}
                onChange={(event) => {
                  setNickname(event.target.value);
                  if (feedback) {
                    setFeedback("");
                    setFeedbackKind("");
                  }
                }}
                autoComplete="nickname"
                placeholder="예: 학습자1234"
                minLength={2}
                maxLength={20}
                disabled={submitting}
                required
              />
              <button
                type="button"
                className="btn-secondary guest-nick-shuffle-btn"
                onClick={handleShuffle}
                disabled={submitting || checking}
                title="다른 이름 추천"
                aria-label="다른 이름 추천"
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn-secondary guest-nick-check-btn"
                onClick={() => void handleCheckClick()}
                disabled={submitting || checking}
              >
                {checking ? "확인 중" : "중복확인"}
              </button>
            </div>
          </label>

          {feedback && (
            <p className={`auth-message${feedbackKind === "ok" ? " is-ok" : ""}`}>
              {feedback}
            </p>
          )}

          <button type="submit" className="btn-primary guest-nick-submit-btn" disabled={submitting}>
            {submitting && <LoaderCircle size={15} className="spin" aria-hidden="true" />}
            <span>{submitting ? "시작하는 중..." : "확인하고 시작"}</span>
          </button>
        </form>

        <div className="auth-bottom-switch guest-nick-footer">
          <span>이미 계정이 있으신가요? </span>
          <button
            type="button"
            className="auth-switch-link"
            disabled={submitting}
            onClick={onOpenLogin}
          >
            로그인 / 회원가입
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
