import { useEffect, useState } from "react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

export function useSupabaseSession(): Session | null {
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    if (!supabase) return;

    let disposed = false;
    void supabase.auth.getSession().then(async ({ data }) => {
      if (disposed) return;
      if (data.session) {
        setSession(data.session);
        try {
          localStorage.removeItem("auction_quiz_auth_session_v1");
          sessionStorage.removeItem("auction_quiz_auth_session_v1");
        } catch {}
        return;
      }

      for (const storage of [localStorage, sessionStorage]) {
        try {
          const raw = storage.getItem("auction_quiz_auth_session_v1");
          if (!raw) continue;
          const legacy = JSON.parse(raw) as { access_token?: string; refresh_token?: string };
          if (!legacy.access_token || !legacy.refresh_token) continue;
          const { data: migrated, error } = await supabase.auth.setSession({
            access_token: legacy.access_token,
            refresh_token: legacy.refresh_token,
          });
          if (!error && migrated.session) {
            setSession(migrated.session);
            try {
              localStorage.removeItem("auction_quiz_auth_session_v1");
              sessionStorage.removeItem("auction_quiz_auth_session_v1");
            } catch {}
            return;
          }
        } catch {
          // Continue with the next legacy storage location.
        }
      }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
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

  return session;
}
