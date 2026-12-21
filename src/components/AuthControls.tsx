import { useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../hooks/useSupabaseSession";

type AuthControlsProps = {
  session: Session | null;
};

export function AuthControls({ session }: AuthControlsProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [nickname, setNickname] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase) {
      setMessage("Supabase 설정이 필요합니다.");
      return;
    }
    if (mode === "signup" && password !== passwordConfirm) {
      setMessage("비밀번호가 일치하지 않습니다.");
      return;
    }
    if (mode === "signup" && nickname.trim().length < 2) {
      setMessage("닉네임은 2자 이상 입력해 주세요.");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        setOpen(false);
      } else {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { nickname: nickname.trim() } },
        });
        if (error) throw error;
        setMessage("가입 요청이 완료되었습니다. 이메일 확인 후 로그인해 주세요.");
      }
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "인증 요청에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    await supabase.auth.signOut();
    setBusy(false);
  }

  if (session) {
    const nicknameLabel =
      (session.user.user_metadata?.nickname as string | undefined) ||
      session.user.email ||
      "로그인 사용자";
    return (
      <div className="auth-controls">
        <span className="auth-user">{nicknameLabel}</span>
        <button type="button" className="auth-button" onClick={() => void signOut()} disabled={busy}>
          로그아웃
        </button>
      </div>
    );
  }

  return (
    <div className="auth-controls">
      <button type="button" className="auth-button" onClick={() => setOpen((current) => !current)}>
        로그인
      </button>
      {open && (
        <form className="auth-popover" onSubmit={submit}>
          <div className="auth-tabs">
            <button type="button" className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>로그인</button>
            <button type="button" className={mode === "signup" ? "active" : ""} onClick={() => setMode("signup")}>회원가입</button>
          </div>
          {mode === "signup" && (
            <label>
              닉네임
              <input value={nickname} onChange={(event) => setNickname(event.target.value)} minLength={2} maxLength={20} required />
            </label>
          )}
          <label>
            이메일
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <label>
            비밀번호
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required />
          </label>
          {mode === "signup" && (
            <label>
              비밀번호 확인
              <input type="password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} minLength={6} required />
            </label>
          )}
          {message && <p className="auth-message">{message}</p>}
          <button type="submit" className="auth-submit" disabled={busy}>
            {busy ? "처리 중..." : mode === "login" ? "로그인" : "회원가입"}
          </button>
        </form>
      )}
    </div>
  );
}
