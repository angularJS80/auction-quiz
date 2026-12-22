import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../hooks/useSupabaseSession";
import { apiRequest } from "../api";

type AuthControlsProps = {
  session: Session | null;
  profileNickname?: string;
  needsNickname?: boolean;
  onNicknameUpdated?: (nickname: string) => void;
};

export function AuthControls({ session, profileNickname, needsNickname, onNicknameUpdated }: AuthControlsProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"login" | "signup" | "recovery">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [nickname, setNickname] = useState("");
  const [rememberMe, setRememberMe] = useState(() => localStorage.getItem("auction_quiz_auth_remember_v1") !== "false");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [nicknameMessage, setNicknameMessage] = useState("");
  const [recoverySet, setRecoverySet] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (params.get("type") === "recovery") {
      setRecoverySet(true);
      setMode("recovery");
      setOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    const current = profileNickname || (session.user.user_metadata?.nickname as string | undefined) || "";
    if (current) setNickname(current);
  }, [session, profileNickname]);

  async function checkNickname() {
    const value = nickname.trim();
    if (value.length < 2 || value.length > 20 || value.includes("@")) {
      setNicknameMessage("닉네임은 2~20자이며 @를 포함할 수 없습니다.");
      return;
    }
    try {
      const data = await apiRequest<{ available?: boolean; valid?: boolean; message?: string }>(
        `/api/nicknames/check?nickname=${encodeURIComponent(value)}`,
      );
      setNicknameMessage(data.message || (data.valid !== false && data.available ? "사용 가능한 닉네임입니다." : "이미 사용 중이거나 사용할 수 없는 닉네임입니다."));
    } catch (caught) {
      setNicknameMessage(caught instanceof Error ? caught.message : "닉네임 확인에 실패했습니다.");
    }
  }

  async function requestRecovery() {
    if (!supabase) {
      setMessage("Supabase 설정이 필요합니다.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}${window.location.pathname}`,
      });
      if (error) throw error;
      setMessage("비밀번호 재설정 이메일을 보냈습니다.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "재설정 이메일 발송에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function signInOAuth(provider: "kakao" | "google" | "github") {
    if (!supabase) {
      setMessage("Supabase 설정이 필요합니다.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}${window.location.pathname}` },
      });
      if (error) throw error;
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "OAuth 로그인에 실패했습니다.");
      setBusy(false);
    }
  }

  async function saveNicknameProfile() {
    if (!session || !supabase) return;
    const value = nickname.trim();
    if (value.length < 2 || value.length > 20 || value.includes("@")) {
      setNicknameMessage("닉네임은 2~20자이며 @를 포함할 수 없습니다.");
      return;
    }
    setBusy(true);
    setNicknameMessage("");
    try {
      await apiRequest<{ nickname?: string }>("/api/profile/nickname", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ nickname: value }),
      });
      const { error } = await supabase.auth.updateUser({ data: { nickname: value } });
      if (error) throw error;
      onNicknameUpdated?.(value);
      setNicknameMessage("닉네임을 저장했습니다.");
    } catch (caught) {
      setNicknameMessage(caught instanceof Error ? caught.message : "닉네임 저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (recoverySet) {
      if (!supabase || !session) {
        setMessage("복구 세션이 만료되었습니다.");
        return;
      }
      if (password.length < 6) {
        setMessage("비밀번호는 6자 이상이어야 합니다.");
        return;
      }
      if (password !== passwordConfirm) {
        setMessage("비밀번호 확인이 일치하지 않습니다.");
        return;
      }
      setBusy(true);
      setMessage("");
      try {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setMessage("새 비밀번호가 저장되었습니다.");
        setRecoverySet(false);
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch (caught) {
        setMessage(caught instanceof Error ? caught.message : "비밀번호 변경에 실패했습니다.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (mode === "recovery") {
      await requestRecovery();
      return;
    }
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
      localStorage.setItem("auction_quiz_auth_remember_v1", String(rememberMe));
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
    try {
      localStorage.removeItem("auction_quiz_auth_session_v1");
      sessionStorage.removeItem("auction_quiz_auth_session_v1");
      localStorage.removeItem("auction_quiz_auth_remember_v1");
      sessionStorage.removeItem("auction_quiz_auth_oauth_remember_pending_v1");
    } catch {}
    setBusy(false);
  }

  if (session) {
    if (recoverySet) {
      return (
        <div className="auth-controls">
          <form className="auth-popover recovery-popover" onSubmit={submit}>
            <h3>새 비밀번호 설정</h3>
            <label>
              새 비밀번호
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required />
            </label>
            <label>
              새 비밀번호 확인
              <input type="password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} minLength={6} required />
            </label>
            {message && <p className="auth-message">{message}</p>}
            <button type="submit" className="auth-submit" disabled={busy}>{busy ? "저장 중..." : "새 비밀번호 저장"}</button>
          </form>
        </div>
      );
    }
    const nicknameLabel =
      profileNickname ||
      (session.user.user_metadata?.nickname as string | undefined) ||
      session.user.email ||
      "로그인 사용자";
    return (
      <div className="auth-controls">
        <span className="auth-user">{nicknameLabel}</span>
        <form className="auth-profile-nickname" onSubmit={(event) => { event.preventDefault(); void saveNicknameProfile(); }}>
          <input
            aria-label="닉네임"
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            placeholder={needsNickname ? "닉네임 설정 필요" : "닉네임"}
            minLength={2}
            maxLength={20}
          />
          <button type="submit" disabled={busy}>닉네임 저장</button>
        </form>
        {(nicknameMessage || needsNickname) && (
          <p className="auth-message">{nicknameMessage || "랭킹 표시를 위해 닉네임을 설정해 주세요."}</p>
        )}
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
            <button type="button" className={mode === "recovery" ? "active" : ""} onClick={() => setMode("recovery")}>비밀번호 찾기</button>
          </div>
          {mode === "signup" && (
            <>
              <label>
                닉네임
                <div className="nickname-check-row">
                  <input value={nickname} onChange={(event) => setNickname(event.target.value)} minLength={2} maxLength={20} required />
                  <button type="button" onClick={() => void checkNickname()}>중복확인</button>
                </div>
              </label>
              {nicknameMessage && <p className="auth-message">{nicknameMessage}</p>}
            </>
          )}
          <label>
            이메일
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          {(mode !== "recovery" || recoverySet) && (
            <label>
              비밀번호
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} required />
            </label>
          )}
          {(mode === "signup" || recoverySet) && (
            <label>
              비밀번호 확인
              <input type="password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} minLength={6} required />
            </label>
          )}
          {mode !== "recovery" && (
            <>
              <label className="auth-remember-row">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(event) => setRememberMe(event.target.checked)}
                />
                <span>로그인 상태 유지</span>
              </label>
              <div className="oauth-buttons">
                <button type="button" onClick={() => void signInOAuth("kakao")} disabled={busy}>카카오</button>
                <button type="button" onClick={() => void signInOAuth("google")} disabled={busy}>Google</button>
                <button type="button" onClick={() => void signInOAuth("github")} disabled={busy}>GitHub</button>
              </div>
            </>
          )}
          {message && <p className="auth-message">{message}</p>}
          <button type="submit" className="auth-submit" disabled={busy}>
            {busy ? "처리 중..." : recoverySet ? "새 비밀번호 저장" : mode === "login" ? "로그인" : mode === "signup" ? "회원가입" : "재설정 이메일 보내기"}
          </button>
        </form>
      )}
    </div>
  );
}
