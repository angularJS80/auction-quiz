import type { Session } from "@supabase/supabase-js";

const ADMIN_SUB = "ee449ea3-1621-440e-b9df-05f8a213ef02";

export function parseJwtPayload(token?: string) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - base64.length % 4) % 4), "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as { sub?: string };
  } catch {
    return null;
  }
}

export function isAdminSession(session: Session | null) {
  return parseJwtPayload(session?.access_token)?.sub === ADMIN_SUB;
}

export function getAnonymousUserKey() {
  const stored = localStorage.getItem("auction_quiz_user_key_v1") ||
    localStorage.getItem("auction_quiz_user_key");
  if (stored) {
    localStorage.setItem("auction_quiz_user_key_v1", stored);
    localStorage.setItem("auction_quiz_user_key", stored);
    return stored;
  }

  const created = typeof crypto.randomUUID === "function"
    ? `u_${crypto.randomUUID()}`
    : `u_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem("auction_quiz_user_key_v1", created);
  localStorage.setItem("auction_quiz_user_key", created);
  return created;
}

export function getGuestNickname(userKey: string) {
  let hash = 0;
  for (let i = 0; i < userKey.length; i += 1) {
    hash = (hash * 31 + userKey.charCodeAt(i)) >>> 0;
  }
  return `학습자${String(hash % 10000).padStart(4, "0")}`;
}
