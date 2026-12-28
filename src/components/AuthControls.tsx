import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Session } from "@supabase/supabase-js";
import { ChevronDown, LoaderCircle, LogIn, RefreshCw, X } from "lucide-react";
import { supabase } from "../hooks/useSupabaseSession";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { apiRequest } from "../api";
import {
  generateRandomGuestNickname,
  isAnonymousSession,
  markAnonymousNicknameConfirmed,
  markAnonymousSessionIssued,
} from "../auth";

const PROVIDER_LABELS: Record<"kakao" | "google" | "github", string> = {
  kakao: "카카오",
  google: "Google",
  github: "GitHub",
};

export function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials") || lower.includes("invalid email or password")) {
    return "이메일 또는 비밀번호가 올바르지 않습니다.";
  }
  if (lower.includes("email not confirmed")) {
    return "이메일 인증이 완료되지 않았습니다. 이메일함을 확인해 주세요.";
  }
  if (lower.includes("user not found")) {
    return "등록되지 않은 이메일입니다.";
  }
  if (lower.includes("password should be at least 6 characters")) {
    return "비밀번호는 6자 이상이어야 합니다.";
  }
  if (lower.includes("invalid email")) {
    return "올바른 이메일 형식이 아닙니다.";
  }
  if (lower.includes("rate limit") || lower.includes("over_email_send_rate_limit")) {
    return "요청 횟수가 초과되었습니다. 잠시 후 다시 시도해 주세요.";
  }
  if (lower.includes("already registered") || lower.includes("user already registered")) {
    return "이미 가입된 이메일입니다.";
  }
  if (lower.includes("invalid refresh token") || lower.includes("refresh token not found")) {
    return "로그인 세션이 만료되었습니다. 다시 로그인해 주세요.";
  }
  if (lower.includes("access_denied") || lower.includes("cancel") || lower.includes("denied")) {
    return "소셜 로그인이 취소되었거나 권한 동의가 완료되지 않았습니다.";
  }
  return message;
}

type AuthModalMode = "login" | "signup" | "recovery";

type AuthControlsProps = {
  session: Session | null;
  authSyncing?: boolean;
  oauthError?: string;
  openSignal?: number;
  requireAuth?: boolean;
  requireNicknameEdit?: boolean;
  initialNickname?: string;
  onNicknameConfirmed?: (nickname: string, userId?: string) => void;
};

export function AuthControls({
  session,
  authSyncing,
  oauthError = "",
  openSignal = 0,
  requireAuth = false,
  requireNicknameEdit = false,
  initialNickname = "",
  onNicknameConfirmed,
}: AuthControlsProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<AuthModalMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [nickname, setNickname] = useState("");
  const [initialTempNickname, setInitialTempNickname] = useState("");
  const [rememberMe, setRememberMe] = useState(() => localStorage.getItem("auction_quiz_auth_remember_v1") !== "false");
  const [emailExpanded, setEmailExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checkingNickname, setCheckingNickname] = useState(false);
  const [connectingProvider, setConnectingProvider] = useState<"kakao" | "google" | "github" | null>(null);
  const [message, setMessage] = useState("");
  const [nicknameMessage, setNicknameMessage] = useState("");
  const [nicknameMessageKind, setNicknameMessageKind] = useState<"ok" | "err" | "">("");
  const [recoverySet, setRecoverySet] = useState(false);
  const lastHandledOpenSignalRef = useRef(0);
  const autoCheckedSeedRef = useRef("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (params.get("type") === "recovery") {
      setRecoverySet(true);
      setMode("recovery");
      setOpen(true);
    }
  }, []);

  useEffect(() => {
    const resetConnecting = () => {
      setConnectingProvider(null);
      setBusy(false);
    };
    window.addEventListener("pageshow", resetConnecting);
    return () => window.removeEventListener("pageshow", resetConnecting);
  }, []);

  useEffect(() => {
    if (!connectingProvider) return;
    const startedAt = Date.now();
    const safetyTimer = window.setTimeout(() => {
      setConnectingProvider(null);
      setBusy(false);
      setMessage("소셜 로그인 화면 전환이 지연되고 있습니다. 다시 시도해 주세요.");
    }, 12000);

    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - startedAt < 1200) return;
      setConnectingProvider(null);
      setBusy(false);
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearTimeout(safetyTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [connectingProvider]);

  useEffect(() => {
    if (!oauthError) return;
    setMessage(translateAuthError(oauthError));
    setConnectingProvider(null);
    setBusy(false);
  }, [oauthError]);

  useEffect(() => {
    if (openSignal <= 0 || openSignal === lastHandledOpenSignalRef.current) return;
    lastHandledOpenSignalRef.current = openSignal;
    if (requireNicknameEdit) {
      const seed = initialNickname.trim();
      setInitialTempNickname(seed);
      setNickname((current) => current || seed);
      setNicknameMessage("");
      setNicknameMessageKind("");
    }
    setMode("login");
    setEmailExpanded(false);
    setMessage("");
    setOpen(true);
  }, [openSignal, requireNicknameEdit, initialNickname]);

  useEffect(() => {
    if (!requireNicknameEdit) return;
    const seed = initialNickname.trim();
    if (!seed) return;
    setInitialTempNickname((current) => current || seed);
    setNickname((current) => current || seed);
  }, [requireNicknameEdit, initialNickname]);

  const isAuthRequired = requireAuth || requireNicknameEdit;
  const prevAuthRequiredRef = useRef(false);
  useEffect(() => {
    if (isAuthRequired && !prevAuthRequiredRef.current) {
      setMode("login");
      setEmailExpanded(false);
      setMessage("");
      setNicknameMessage("");
      setNicknameMessageKind("");
      setPassword("");
      setPasswordConfirm("");
      setBusy(false);
      setConnectingProvider(null);
      if (!session) {
        autoCheckedSeedRef.current = "";
        setNickname("");
        setInitialTempNickname("");
      }
    }
    prevAuthRequiredRef.current = isAuthRequired;
  }, [isAuthRequired, session]);

  async function requestNicknameAvailability(value: string, accessToken?: string): Promise<{ ok: boolean; checked: boolean; message: string }> {
    try {
      const data = await apiRequest<{ available?: boolean; valid?: boolean; message?: string }>(
        `/api/nicknames/check?nickname=${encodeURIComponent(value)}`,
        accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
      );
      const isOk = data.valid !== false && data.available !== false;
      const msg =
        data.message ||
        (isOk ? "사용 가능한 닉네임입니다." : "이미 사용 중이거나 사용할 수 없는 닉네임입니다.");
      return { ok: isOk, checked: true, message: msg };
    } catch (caught) {
      return {
        ok: false,
        checked: false,
        message: caught instanceof Error ? caught.message : "닉네임 확인에 실패했습니다.",
      };
    }
  }

  async function resolveAvailableGuestNickname(preferred: string, accessToken?: string): Promise<string> {
    let candidate = preferred.trim() || generateRandomGuestNickname();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const result = await requestNicknameAvailability(candidate, accessToken);
      if (!result.checked || result.ok) {
        return candidate;
      }
      candidate = generateRandomGuestNickname();
    }
    return candidate;
  }

  useEffect(() => {
    if (!open || mode !== "login" || recoverySet) return;
    if (!(!session || requireNicknameEdit)) return;
    const seed = nickname.trim() || initialNickname.trim() || generateRandomGuestNickname();
    if (autoCheckedSeedRef.current === seed) return;
    autoCheckedSeedRef.current = seed;
    let active = true;
    void resolveAvailableGuestNickname(seed, session?.access_token).then((resolved) => {
      if (!active) return;
      autoCheckedSeedRef.current = resolved;
      setNickname((current) => (!current.trim() || current.trim() === seed ? resolved : current));
      setInitialTempNickname((current) => (!current || current === seed ? resolved : current));
    });
    return () => {
      active = false;
    };
  }, [open, mode, recoverySet, session?.access_token, requireNicknameEdit, initialNickname]);

  function openLoginModal() {
    if (requireNicknameEdit) {
      const seed = initialNickname.trim();
      setInitialTempNickname(seed);
      setNickname((current) => current || seed);
      setNicknameMessage("");
      setNicknameMessageKind("");
    }
    setMode("login");
    setEmailExpanded(false);
    setMessage("");
    setOpen(true);
  }

  async function checkNickname(): Promise<{ ok: boolean; checked: boolean; message: string }> {
    const value = nickname.trim();
    if (value.length < 2 || value.length > 20 || value.includes("@")) {
      const msg = "닉네임은 2~20자이며 @를 포함할 수 없습니다.";
      setNicknameMessage(msg);
      setNicknameMessageKind("err");
      return { ok: false, checked: false, message: msg };
    }
    setCheckingNickname(true);
    try {
      const result = await requestNicknameAvailability(value, session?.access_token);
      setNicknameMessage(result.message);
      setNicknameMessageKind(result.ok ? "ok" : "err");
      return result;
    } finally {
      setCheckingNickname(false);
    }
  }

  async function submitOnboardingNickname(event: FormEvent) {
    event.preventDefault();
    const rawValue = nickname.trim();
    const isCustomEdit = Boolean(rawValue && initialTempNickname && rawValue !== initialTempNickname);

    if (isCustomEdit && (rawValue.length < 2 || rawValue.length > 20 || rawValue.includes("@"))) {
      setNicknameMessage("닉네임은 2~20자이며 @를 포함할 수 없습니다.");
      setNicknameMessageKind("err");
      return;
    }
    if (!supabase) {
      setNicknameMessage("Supabase 설정이 필요합니다.");
      setNicknameMessageKind("err");
      return;
    }

    setBusy(true);
    setNicknameMessage("");
    setNicknameMessageKind("");
    try {
      let value = rawValue;
      if (isCustomEdit) {
        const availability = await requestNicknameAvailability(rawValue, session?.access_token);
        if (availability.checked && !availability.ok) {
          setNicknameMessage(availability.message);
          setNicknameMessageKind("err");
          return;
        }
      } else {
        value = await resolveAvailableGuestNickname(rawValue, session?.access_token);
        setNickname(value);
      }

      let activeSession = session;
      if (!activeSession?.access_token) {
        const { data, error: anonError } = await supabase.auth.signInAnonymously({
          options: { data: { nickname: value, nickname_confirmed: false } },
        });
        if (anonError || !data.session?.access_token) {
          throw anonError ?? new Error("게스트 세션을 발급하지 못했습니다.");
        }
        markAnonymousSessionIssued();
        activeSession = data.session;
      }

      await apiRequest<{ nickname?: string }>("/api/profile/nickname", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${activeSession.access_token}`,
        },
        body: JSON.stringify({ nickname: value }),
      });

      const { error } = await supabase.auth.updateUser({
        data: { nickname: value, nickname_confirmed: true },
      });
      if (error) throw error;

      markAnonymousNicknameConfirmed(activeSession.user.id, value);
      onNicknameConfirmed?.(value, activeSession.user.id);
      setOpen(false);
    } catch (caught) {
      setNicknameMessage(translateAuthError(caught instanceof Error ? caught.message : "닉네임 저장에 실패했습니다."));
      setNicknameMessageKind("err");
    } finally {
      setBusy(false);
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
      setMessage(translateAuthError(caught instanceof Error ? caught.message : "재설정 이메일 발송에 실패했습니다."));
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
    setConnectingProvider(provider);
    setMessage("");
    try {
      localStorage.setItem("auction_quiz_auth_remember_v1", String(rememberMe));
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          skipBrowserRedirect: true,
        },
      });
      if (error) throw error;
      if (!data?.url) {
        throw new Error("소셜 로그인 인증 주소를 받지 못했습니다.");
      }
      window.location.assign(data.url);
    } catch (caught) {
      setMessage(translateAuthError(caught instanceof Error ? caught.message : "OAuth 로그인에 실패했습니다."));
      setConnectingProvider(null);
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
        setOpen(false);
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch (caught) {
        setMessage(translateAuthError(caught instanceof Error ? caught.message : "비밀번호 변경에 실패했습니다."));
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
      setMessage(translateAuthError(caught instanceof Error ? caught.message : "인증 요청에 실패했습니다."));
    } finally {
      setBusy(false);
    }
  }

  const hasFullSession = Boolean(session && !isAnonymousSession(session));
  const showNicknameOption = !recoverySet && mode === "login" && (!session || requireNicknameEdit);
  const showOverlay = Boolean(connectingProvider || authSyncing);
  const showModal = (open || isAuthRequired) && (!hasFullSession || recoverySet);

  useBackAction(100, showModal && !isAuthRequired, () => {
    setOpen(false);
    return true;
  });

  if (hasFullSession && !recoverySet && !showOverlay) {
    return null;
  }

  return (
    <div className="auth-controls">
      {!hasFullSession && !isAuthRequired && (
        <button
          type="button"
          className="header-icon-btn"
          onClick={openLoginModal}
          title="로그인"
          aria-label="로그인"
        >
          <LogIn size={16} strokeWidth={2.2} />
        </button>
      )}

      {showModal && createPortal(
        <div
          className="modal-backdrop-react"
          role="presentation"
          onMouseDown={(event) => {
            if (!isAuthRequired && event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            className="auth-modal-card"
            role="dialog"
            aria-modal="true"
            aria-label={recoverySet ? "새 비밀번호 설정" : "로그인"}
            onFocusCapture={(event) => {
              if (!(event.target instanceof HTMLInputElement)) return;
              window.setTimeout(() => {
                event.target.scrollIntoView({ block: "center", behavior: "smooth" });
              }, 100);
            }}
          >
            <div className="modal-card-header">
              <h2>
                {recoverySet
                  ? "새 비밀번호 설정"
                  : mode === "login"
                    ? "로그인"
                    : mode === "signup"
                      ? "회원가입"
                      : "비밀번호 찾기"}
              </h2>
              {!isAuthRequired && (
                <button type="button" className="icon-close-btn" onClick={() => setOpen(false)} aria-label="닫기">
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="auth-form-stack">
                {!recoverySet && mode !== "recovery" && (
                  <label className="auth-remember-row is-shared">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setRememberMe(checked);
                        try {
                          localStorage.setItem("auction_quiz_auth_remember_v1", String(checked));
                        } catch {}
                      }}
                    />
                    <span>로그인 유지</span>
                  </label>
                )}

                {!recoverySet && mode === "login" && (
                  <div className="auth-social-wrap">
                    <span className="auth-section-label">카카오 · 소셜 로그인</span>
                    <div className="oauth-buttons">
                      <button
                        type="button"
                        className={`oauth-btn oauth-kakao${connectingProvider === "kakao" ? " is-connecting" : ""}`}
                        onClick={() => void signInOAuth("kakao")}
                        disabled={busy}
                        title="카카오로 로그인"
                        aria-label="카카오로 로그인"
                      >
                        {connectingProvider === "kakao" ? (
                          <LoaderCircle size={16} className="spin" aria-hidden="true" />
                        ) : (
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <path d="M12 3C6.477 3 2 6.463 2 10.737c0 2.754 1.833 5.17 4.597 6.535l-.932 3.434a.45.45 0 0 0 .684.492l4.027-2.665c.53.07 1.073.108 1.624.108 5.523 0 10-3.463 10-7.737S17.523 3 12 3z" />
                          </svg>
                        )}
                        <span>{connectingProvider === "kakao" ? "연결 중" : "카카오"}</span>
                      </button>
                      <button
                        type="button"
                        className={`oauth-btn oauth-google${connectingProvider === "google" ? " is-connecting" : ""}`}
                        onClick={() => void signInOAuth("google")}
                        disabled={busy}
                        title="Google로 로그인"
                        aria-label="Google로 로그인"
                      >
                        {connectingProvider === "google" ? (
                          <LoaderCircle size={16} className="spin" aria-hidden="true" />
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
                            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
                            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
                          </svg>
                        )}
                        <span>{connectingProvider === "google" ? "연결 중" : "Google"}</span>
                      </button>
                      <button
                        type="button"
                        className={`oauth-btn oauth-github${connectingProvider === "github" ? " is-connecting" : ""}`}
                        onClick={() => void signInOAuth("github")}
                        disabled={busy}
                        title="GitHub로 로그인"
                        aria-label="GitHub로 로그인"
                      >
                        {connectingProvider === "github" ? (
                          <LoaderCircle size={16} className="spin" aria-hidden="true" />
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
                          </svg>
                        )}
                        <span>{connectingProvider === "github" ? "연결 중" : "GitHub"}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      className={`auth-email-toggle${emailExpanded ? " is-open" : ""}`}
                      aria-expanded={emailExpanded}
                      onClick={() => {
                        setEmailExpanded((prev) => !prev);
                        setMessage("");
                      }}
                    >
                      <span>이메일로 로그인</span>
                      <ChevronDown size={15} aria-hidden="true" />
                    </button>
                  </div>
                )}

                {(!(!recoverySet && mode === "login") || emailExpanded) && (
                  <>
                    <form className="auth-form-stack" onSubmit={submit}>
                      {!recoverySet && mode === "login" ? (
                        <div className="auth-credentials-row">
                          <input
                            type="email"
                            value={email}
                            onChange={(event) => setEmail(event.target.value)}
                            autoComplete="email"
                            aria-label="이메일"
                            placeholder="이메일"
                            required
                          />
                          <input
                            type="password"
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            autoComplete="current-password"
                            aria-label="비밀번호"
                            placeholder="비밀번호"
                            minLength={6}
                            required
                          />
                        </div>
                      ) : (
                        <>
                          {!recoverySet && (
                            <label className="field-label">
                              이메일
                              <input
                                type="email"
                                value={email}
                                onChange={(event) => setEmail(event.target.value)}
                                autoComplete="email"
                                placeholder="example@email.com"
                                required
                              />
                            </label>
                          )}
                          {mode === "signup" && !recoverySet && (
                            <>
                              <label className="field-label">
                                닉네임 (필수 · 2~20자)
                                <div className="nickname-check-row">
                                  <input
                                    value={nickname}
                                    onChange={(event) => setNickname(event.target.value)}
                                    autoComplete="nickname"
                                    placeholder="퀴즈·랭킹에 표시할 이름 (2~20자, @ 불가)"
                                    minLength={2}
                                    maxLength={20}
                                    required
                                  />
                                  <button type="button" className="btn-secondary" onClick={() => void checkNickname()}>중복확인</button>
                                </div>
                              </label>
                              {nicknameMessage && <p className="auth-message">{nicknameMessage}</p>}
                            </>
                          )}
                          {(mode !== "recovery" || recoverySet) && (
                            <label className="field-label">
                              {recoverySet ? "새 비밀번호 (6자 이상)" : "비밀번호"}
                              <input
                                type="password"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                autoComplete={recoverySet || mode === "signup" ? "new-password" : "current-password"}
                                placeholder={recoverySet ? "새 비밀번호 입력" : "비밀번호를 입력해 주세요"}
                                minLength={6}
                                required
                              />
                            </label>
                          )}
                          {(mode === "signup" || recoverySet) && (
                            <label className="field-label">
                              {recoverySet ? "새 비밀번호 확인" : "비밀번호 확인"}
                              <input
                                type="password"
                                value={passwordConfirm}
                                onChange={(event) => setPasswordConfirm(event.target.value)}
                                autoComplete="new-password"
                                placeholder="비밀번호를 다시 입력해 주세요"
                                minLength={6}
                                required
                              />
                            </label>
                          )}
                        </>
                      )}

                      {message && <p className="auth-message">{message}</p>}
                      <div className="auth-submit-row">
                        <button type="submit" className="btn-primary auth-submit-btn" disabled={busy}>
                          {busy ? "처리 중..." : recoverySet ? "새 비밀번호 저장" : mode === "login" ? "로그인" : mode === "signup" ? "회원가입" : "재설정 이메일 보내기"}
                        </button>
                        {!recoverySet && mode === "login" && (
                          <button
                            type="button"
                            className="auth-inline-link"
                            onClick={() => {
                              setMode("recovery");
                              setMessage("");
                            }}
                          >
                            비밀번호 재설정
                          </button>
                        )}
                      </div>
                    </form>

                    {!recoverySet && (
                      <div className="auth-bottom-switch">
                        <span>{mode === "login" ? "계정이 없으신가요? " : "이미 계정이 있으신가요? "}</span>
                        <button
                          type="button"
                          className="auth-switch-link"
                          onClick={() => {
                            const nextMode = mode === "login" ? "signup" : "login";
                            setMode(nextMode);
                            if (nextMode === "login") setEmailExpanded(true);
                            setMessage("");
                          }}
                        >
                          {mode === "login" ? "회원가입" : "로그인"}
                        </button>
                      </div>
                    )}
                  </>
                )}

                {showNicknameOption && !emailExpanded && (
                  <div className="auth-nickname-block">
                    <div className="auth-divider">
                      <span>또는 닉네임으로 바로 시작</span>
                    </div>
                    <form className="auth-form-stack" onSubmit={(event) => void submitOnboardingNickname(event)}>
                      <label className="field-label">
                        닉네임 (2~20자, @ 불가)
                        <div className="guest-nick-input-row">
                          <input
                            value={nickname}
                            onChange={(event) => {
                              setNickname(event.target.value);
                              if (nicknameMessage) {
                                setNicknameMessage("");
                                setNicknameMessageKind("");
                              }
                            }}
                            autoComplete="nickname"
                            placeholder="비워두면 자동 추천됩니다"
                            maxLength={20}
                            disabled={busy}
                          />
                          <button
                            type="button"
                            className="btn-secondary guest-nick-shuffle-btn"
                            onClick={() => {
                              const next = generateRandomGuestNickname();
                              setNickname(next);
                              setNicknameMessage("");
                              setNicknameMessageKind("");
                              setCheckingNickname(true);
                              void resolveAvailableGuestNickname(next, session?.access_token)
                                .then((resolved) => {
                                  setNickname(resolved);
                                  setNicknameMessage("사용 가능한 추천 닉네임입니다.");
                                  setNicknameMessageKind("ok");
                                })
                                .finally(() => setCheckingNickname(false));
                            }}
                            disabled={busy || checkingNickname}
                            title="다른 이름 추천"
                            aria-label="다른 이름 추천"
                          >
                            <RefreshCw size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="btn-secondary guest-nick-check-btn"
                            onClick={() => void checkNickname()}
                            disabled={busy || checkingNickname}
                          >
                            {checkingNickname ? "확인 중" : "중복확인"}
                          </button>
                        </div>
                      </label>
                      <p className="guest-nick-desc">
                        원하는 닉네임으로 바꾸거나, 그대로 바로 시작할 수 있습니다. (중복 시 자동 추천)
                      </p>
                      {nicknameMessage && (
                        <p className={`auth-message${nicknameMessageKind === "ok" ? " is-ok" : ""}`}>
                          {nicknameMessage}
                        </p>
                      )}
                      <button
                        type="submit"
                        className="btn-primary guest-nick-submit-btn"
                        disabled={busy || checkingNickname}
                      >
                        {busy && <LoaderCircle size={15} className="spin" aria-hidden="true" />}
                        <span>{busy ? "시작하는 중..." : "바로 시작"}</span>
                      </button>
                    </form>
                  </div>
                )}
              </div>
          </div>
        </div>,
        document.body,
      )}

      {(connectingProvider || authSyncing) && createPortal(
        <div
          className="auth-loading-overlay"
          role="status"
          aria-live="polite"
          aria-label="로그인 처리 중"
        >
          <div className="auth-loading-card">
            <div className="auth-spinner" aria-hidden="true" />
            <p className="auth-loading-title">
              {connectingProvider
                ? `${PROVIDER_LABELS[connectingProvider]} 로그인 연결 중...`
                : "로그인 정보 동기화 중..."}
            </p>
            <p className="auth-loading-sub">
              {connectingProvider
                ? "인증 화면으로 이동하고 있습니다"
                : "잠시만 기다려 주세요"}
            </p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
