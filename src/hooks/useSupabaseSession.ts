import { useEffect, useState } from "react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";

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

export function useSupabaseAuth(): { session: Session | null; authSyncing: boolean; authReady: boolean } {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(() => !supabase);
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

      try {
        if (authCode) {
          await client.auth.exchangeCodeForSession(authCode);
        } else if (hashAccessToken) {
          await client.auth.setSession({
            access_token: hashAccessToken,
            refresh_token: hashRefreshToken || "",
          });
        }

        if (authCode || hashAccessToken) {
          const cleanSearch = new URLSearchParams(window.location.search);
          cleanSearch.delete("code");
          cleanSearch.delete("error");
          cleanSearch.delete("error_code");
          cleanSearch.delete("error_description");
          const search = cleanSearch.toString();
          const cleanHash = hashAccessToken ? "" : window.location.hash;
          window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}${cleanHash}`);
        }

        const { data } = await client.auth.getSession();
        if (disposed) return;
          if (data.session) {
          setSession(data.session);
          try {
            localStorage.removeItem("auction_quiz_auth_session_v1");
            sessionStorage.removeItem("auction_quiz_auth_session_v1");
          } catch {}
          setAuthReady(true);
          return;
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
      if (nextSession) {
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

  return { session, authSyncing, authReady };
}
