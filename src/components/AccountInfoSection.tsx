import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { LogOut } from "lucide-react";
import { supabase } from "../hooks/useSupabaseSession";
import { apiRequest } from "../api";
import {
  clearLegacyUnscopedQuizStorage,
  clearUserQuizStorage,
  isAnonymousSession,
  saveGuestNickname,
} from "../auth";

type NicknameSectionProps = {
  session: Session | null;
  guestNickname?: string;
  profileNickname?: string;
  needsNickname?: boolean;
  onNicknameUpdated?: (nickname: string) => void;
};

export function NicknameSection({
  session,
  guestNickname,
  profileNickname,
  needsNickname,
  onNicknameUpdated,
}: NicknameSectionProps) {
  const isAnonymous = isAnonymousSession(session);
  const isGuest = !session || isAnonymous;
  const [nickname, setNickname] = useState(
    () => (session
      ? (profileNickname || (session.user.user_metadata?.nickname as string | undefined) || guestNickname || "")
      : (guestNickname || "")),
  );
  const [nicknameMessage, setNicknameMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session) {
      const current = profileNickname || (session.user.user_metadata?.nickname as string | undefined) || guestNickname || "";
      if (current) setNickname(current);
      return;
    }
    if (guestNickname) setNickname(guestNickname);
  }, [session, profileNickname, guestNickname]);

  async function checkNickname() {
    const value = nickname.trim();
    if (value.length < 2 || value.length > 20 || value.includes("@")) {
      setNicknameMessage("닉네임은 2~20자이며 @를 포함할 수 없습니다.");
      return;
    }
    try {
      const data = await apiRequest<{ available?: boolean; valid?: boolean; message?: string }>(
        `/api/nicknames/check?nickname=${encodeURIComponent(value)}`,
        session?.access_token ? { headers: { Authorization: `Bearer ${session.access_token}` } } : undefined,
      );
      setNicknameMessage(
        data.message
          || (data.valid !== false && data.available
            ? "사용 가능한 닉네임입니다."
            : "이미 사용 중이거나 사용할 수 없는 닉네임입니다."),
      );
    } catch (caught) {
      setNicknameMessage(caught instanceof Error ? caught.message : "닉네임 확인에 실패했습니다.");
    }
  }

  async function saveNicknameProfile() {
    const value = nickname.trim();
    if (value.length < 2 || value.length > 20 || value.includes("@")) {
      setNicknameMessage("닉네임은 2~20자이며 @를 포함할 수 없습니다.");
      return;
    }
    if (!session || !supabase) {
      saveGuestNickname(value);
      onNicknameUpdated?.(value);
      setNicknameMessage("닉네임을 저장했습니다.");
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
      if (isAnonymous) saveGuestNickname(value);
      onNicknameUpdated?.(value);
      setNicknameMessage("닉네임을 저장했습니다.");
    } catch (caught) {
      setNicknameMessage(caught instanceof Error ? caught.message : "닉네임 저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="drawer-section-head">
        <h3>닉네임</h3>
        {isGuest ? (
          <span className="drawer-section-hint">게스트</span>
        ) : (
          needsNickname && <span className="drawer-section-hint is-warn">설정 필요</span>
        )}
      </div>
      <form
        className="auth-form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void saveNicknameProfile();
        }}
      >
        <div className="nickname-inline-row">
          <input
            aria-label="닉네임"
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            placeholder="닉네임 (2~20자)"
            minLength={2}
            maxLength={20}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void checkNickname()}
          >
            중복확인
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            저장
          </button>
        </div>
        {(nicknameMessage || (session && needsNickname)) && (
          <p className="auth-message">
            {nicknameMessage || "랭킹 표시를 위해 닉네임을 설정해 주세요."}
          </p>
        )}
      </form>
    </section>
  );
}

type LogoutSectionProps = {
  session: Session;
  fcmToken?: string;
  onSignedOut?: () => void;
};

export function LogoutSection({ session, fcmToken, onSignedOut }: LogoutSectionProps) {
  const [busy, setBusy] = useState(false);

  async function signOut() {
    if (!supabase) return;
    const signingOutUserId = session.user.id;
    setBusy(true);
    if (session.access_token && fcmToken) {
      try {
        await apiRequest<{ ok?: boolean }>(
          `/api/fcm/tokens?fcmToken=${encodeURIComponent(fcmToken)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${session.access_token}` },
          },
        );
      } catch {
        // Proceed with local sign-out even if token cleanup fails.
      }
    }
    await supabase.auth.signOut();
    clearUserQuizStorage(signingOutUserId);
    clearLegacyUnscopedQuizStorage();
    try {
      localStorage.removeItem("auction_quiz_auth_session_v1");
      sessionStorage.removeItem("auction_quiz_auth_session_v1");
      localStorage.removeItem("auction_quiz_auth_remember_v1");
      sessionStorage.removeItem("auction_quiz_auth_oauth_remember_pending_v1");
    } catch {}
    setBusy(false);
    onSignedOut?.();
  }

  return (
    <section className="drawer-logout-section">
      <button
        type="button"
        className="btn-secondary drawer-logout-btn"
        onClick={() => void signOut()}
        disabled={busy}
      >
        <LogOut size={14} aria-hidden="true" />
        <span>로그아웃</span>
      </button>
    </section>
  );
}
