import { useEffect, useRef, useState } from "react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { clearBillingAccessToken, syncBillingAccessToken } from "./useAndroidBilling";

export const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  "https://wxrqseanitmsdgbcdwxj.supabase.co";
export const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  "sb_publishable_Q3ydPaKKCz0iMNeGSwU4Qg_Io3LeaA_";

export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

export function useSupabaseAuth(): {
  session: Session | null;
  authSyncing: boolean;
  authReady: boolean;
  authError: string;
} {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(() => !supabase);
  const [authError, setAuthError] = useState("");
  const latestAccessTokenRef = useRef<string | null>(null);
  latestAccessTokenRef.current = session?.access_token ?? null;
  const [authSyncing, setAuthSyncing] = useState(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    return Boolean(searchParams.get("code") || hashParams.get("access_token"));
  });

  useEffect(() => {
    if (!supabase) {
      setAuthSyncing(false);
      setAuthReady(true);
      return;
    }
    const client = supabase;

    let disposed = false;
    async function initializeSession() {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const authCode = searchParams.get("code");
      const hashAccessToken = hashParams.get("access_token");
      const hashRefreshToken = hashParams.get("refresh_token");
      const urlError =
        searchParams.get("error_description") ||
        hashParams.get("error_description") ||
        searchParams.get("error") ||
        hashParams.get("error") ||
        "";

      try {
        // Wait for Supabase's internal _initialize() (detectSessionInUrl) first
        // so single-use PKCE codes or implicit hash tokens are not exchanged twice.
        let { data } = await client.auth.getSession();

        if (!data.session && authCode) {
          const { data: exchanged, error: exchangeError } = await client.auth.exchangeCodeForSession(authCode);
          if (exchangeError) {
            if (!disposed && !urlError) {
              setAuthError(exchangeError.message || "소셜 로그인 인증 코드 확인에 실패했습니다.");
            }
          } else if (exchanged.session) {
            data = { session: exchanged.session };
          }
        } else if (!data.session && hashAccessToken) {
          const { data: restored, error: setSessionError } = await client.auth.setSession({
            access_token: hashAccessToken,
            refresh_token: hashRefreshToken || "",
          });
          if (setSessionError) {
            if (!disposed && !urlError) {
              setAuthError(setSessionError.message || "소셜 로그인 세션을 복원하지 못했습니다.");
            }
          } else if (restored.session) {
            data = { session: restored.session };
          }
        }

        if (urlError && !data.session && !disposed) {
          setAuthError(urlError);
        }

        if (authCode || hashAccessToken || urlError) {
          const cleanSearch = new URLSearchParams(window.location.search);
          cleanSearch.delete("code");
          cleanSearch.delete("error");
          cleanSearch.delete("error_code");
          cleanSearch.delete("error_description");
          const search = cleanSearch.toString();
          const hasAuthHash = Boolean(
            hashAccessToken || hashParams.get("error") || hashParams.get("error_description"),
          );
          const cleanHash = hasAuthHash ? "" : window.location.hash;
          window.history.replaceState(
            window.history.state,
            "",
            `${window.location.pathname}${search ? `?${search}` : ""}${cleanHash}`,
          );
        }

        if (!data.session) {
          const refreshed = await client.auth.getSession();
          data = refreshed.data;
        }

        if (disposed) return;
        if (data.session) {
          setSession(data.session);
          syncBillingAccessToken(data.session.access_token);
          setAuthError("");
          try {
            localStorage.removeItem("auction_quiz_auth_session_v1");
            sessionStorage.removeItem("auction_quiz_auth_session_v1");
          } catch {}
          setAuthReady(true);
          return;
        }
      } catch (caught) {
        if (!disposed) {
          setAuthError(
            caught instanceof Error
              ? caught.message
              : urlError || "소셜 로그인 처리 중 오류가 발생했습니다.",
          );
        }
      } finally {
        if (!disposed) setAuthSyncing(false);
      }

      for (const storage of [localStorage, sessionStorage]) {
        try {
          const raw = storage.getItem("auction_quiz_auth_session_v1");
          if (!raw) continue;
          const legacy = JSON.parse(raw) as { access_token?: string; refresh_token?: string };
          if (!legacy.access_token || !legacy.refresh_token) continue;
          const { data: migrated, error } = await client.auth.setSession({
            access_token: legacy.access_token,
            refresh_token: legacy.refresh_token,
          });
          if (!error && migrated.session) {
            setSession(migrated.session);
            syncBillingAccessToken(migrated.session.access_token);
            try {
              localStorage.removeItem("auction_quiz_auth_session_v1");
              sessionStorage.removeItem("auction_quiz_auth_session_v1");
            } catch {}
            setAuthReady(true);
            return;
          }
        } catch {
          // Continue with the next legacy storage location.
        }
      }
      if (!disposed) setAuthReady(true);
    }

    void initializeSession();
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.access_token) {
        syncBillingAccessToken(nextSession.access_token);
      } else {
        clearBillingAccessToken();
      }
      if (nextSession) {
        setAuthError("");
        try {
          localStorage.removeItem("auction_quiz_auth_session_v1");
          sessionStorage.removeItem("auction_quiz_auth_session_v1");
        } catch {}
      }
    });

    return () => {
      disposed = true;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session?.access_token) {
      syncBillingAccessToken(session.access_token);
    } else if (authReady) {
      clearBillingAccessToken();
    }
  }, [authReady, session?.access_token]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleBridgeReady = () => {
      const token = latestAccessTokenRef.current;
      if (token) {
        syncBillingAccessToken(token);
      }
    };
    window.addEventListener("auction-quiz-billing-ready", handleBridgeReady);
    window.addEventListener("auction-quiz-device-ready", handleBridgeReady);
    return () => {
      window.removeEventListener("auction-quiz-billing-ready", handleBridgeReady);
      window.removeEventListener("auction-quiz-device-ready", handleBridgeReady);
    };
  }, []);

  return { session, authSyncing, authReady, authError };
}
