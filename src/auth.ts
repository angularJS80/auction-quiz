import type { Session } from "@supabase/supabase-js";

const ADMIN_SUB = "baca379a-6c7d-420e-95d0-30d16b716606";
const GUEST_NICKNAME_KEY = "auction_quiz_guest_nickname_v1";
const GUEST_NICK_CONFIRMED_KEY = "auction_quiz_guest_nick_confirmed_v1";
const PENDING_GUEST_KEY = "auction_quiz_pending_guest_key_v1";
const ANON_SESSION_ISSUED_KEY = "auction_quiz_anon_session_issued_v1";
const CONFIRMED_ANON_USERS_KEY = "auction_quiz_confirmed_anon_users_v1";

export function parseJwtPayload(token?: string) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - base64.length % 4) % 4), "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as { sub?: string; is_anonymous?: boolean };
  } catch {
    return null;
  }
}

export function isAdminSession(session: Session | null) {
  return parseJwtPayload(session?.access_token)?.sub === ADMIN_SUB;
}

export function isAnonymousSession(session: Session | null) {
  if (!session) return false;
  if (session.user.is_anonymous === true) return true;
  return parseJwtPayload(session.access_token)?.is_anonymous === true;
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

export function generateRandomGuestNickname() {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `학습자${num}`;
}

export function getSavedGuestNickname() {
  try {
    return (localStorage.getItem(GUEST_NICKNAME_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function saveGuestNickname(nickname: string) {
  const trimmed = nickname.trim();
  try {
    if (trimmed) {
      localStorage.setItem(GUEST_NICKNAME_KEY, trimmed);
    } else {
      localStorage.removeItem(GUEST_NICKNAME_KEY);
    }
    localStorage.setItem(GUEST_NICK_CONFIRMED_KEY, "true");
  } catch {
    // Ignore storage quota errors.
  }
}

export function isGuestNicknameConfirmed() {
  try {
    return localStorage.getItem(GUEST_NICK_CONFIRMED_KEY) === "true";
  } catch {
    return false;
  }
}

export function hasIssuedAnonymousSession() {
  try {
    return localStorage.getItem(ANON_SESSION_ISSUED_KEY) === "true";
  } catch {
    return false;
  }
}

export function markAnonymousSessionIssued() {
  try {
    localStorage.setItem(ANON_SESSION_ISSUED_KEY, "true");
  } catch {
    // Ignore storage quota errors.
  }
}

function readConfirmedAnonUserIds(): string[] {
  try {
    const raw = localStorage.getItem(CONFIRMED_ANON_USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function isAnonymousNicknameConfirmed(session: Session | null) {
  if (!session) return false;
  if (!isAnonymousSession(session)) return true;
  if (session.user.user_metadata?.nickname_confirmed === true) return true;
  const userId = session.user.id;
  if (!userId) return false;
  return readConfirmedAnonUserIds().includes(userId);
}

export function markAnonymousNicknameConfirmed(userId: string, nickname: string) {
  saveGuestNickname(nickname);
  const trimmedId = userId.trim();
  if (!trimmedId) return;
  try {
    const current = readConfirmedAnonUserIds();
    if (!current.includes(trimmedId)) {
      current.push(trimmedId);
      localStorage.setItem(CONFIRMED_ANON_USERS_KEY, JSON.stringify(current));
    }
  } catch {
    // Ignore storage quota errors.
  }
}

export function getPendingGuestUserKey() {
  try {
    return (localStorage.getItem(PENDING_GUEST_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function setPendingGuestUserKey(userKey: string) {
  const trimmed = userKey.trim();
  if (!trimmed) return;
  try {
    localStorage.setItem(PENDING_GUEST_KEY, trimmed);
  } catch {
    // Ignore storage errors.
  }
}

export function clearPendingGuestUserKey() {
  try {
    localStorage.removeItem(PENDING_GUEST_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export const QUIZ_STORAGE_KEYS = {
  answers: "auction_365_ans_daily5_v1",
  submitted: "auction_365_submitted_daily5_v1",
  graded: "auction_365_graded_daily5_v1",
  wrong: "auction_365_wrong_daily5_v1",
  solveModes: "auction_365_solve_mode_v1",
} as const;

export function getUserScopedStorageKey(baseKey: string, userKey?: string): string {
  const safeUser = (userKey || "").trim();
  return safeUser ? `${baseKey}__${safeUser}` : baseKey;
}

export function clearLegacyUnscopedQuizStorage() {
  for (const key of Object.values(QUIZ_STORAGE_KEYS)) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage errors.
    }
  }
}

export function clearUserQuizStorage(userKey?: string) {
  const safeUser = (userKey || "").trim();
  if (!safeUser) return;
  for (const baseKey of Object.values(QUIZ_STORAGE_KEYS)) {
    try {
      localStorage.removeItem(getUserScopedStorageKey(baseKey, safeUser));
    } catch {
      // Ignore storage errors.
    }
  }
}

export function clearWithdrawnAccountStorage(userId?: string) {
  const localKeys = [
    "auction_quiz_auth_session_v1",
    "auction_quiz_auth_remember_v1",
    GUEST_NICKNAME_KEY,
    GUEST_NICK_CONFIRMED_KEY,
    PENDING_GUEST_KEY,
    ANON_SESSION_ISSUED_KEY,
    CONFIRMED_ANON_USERS_KEY,
    ...(userId ? [`auction_365_favs_${userId}`] : []),
  ];
  for (const key of localKeys) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage errors.
    }
  }
  clearUserQuizStorage(userId);
  clearLegacyUnscopedQuizStorage();
  const sessionKeys = [
    "auction_quiz_auth_session_v1",
    "auction_quiz_auth_oauth_remember_pending_v1",
  ];
  for (const key of sessionKeys) {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Ignore storage errors.
    }
  }
}
