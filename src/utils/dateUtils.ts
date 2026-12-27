/**
 * KST (Asia/Seoul) Date utilities for 365 Auction Quiz calendar & curriculum mapping.
 */

const STORAGE_KEY_START_DATE = "auction_quiz_start_date_v1";

/**
 * Returns YYYY-MM-DD in KST (Asia/Seoul).
 */
export function getKstDateString(date: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return formatter.format(date);
  } catch {
    // Fallback if timezone formatting is unsupported in edge environments
    const d = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Parses YYYY-MM-DD into a local Date at midnight.
 */
export function parseDateString(dateStr: string): Date {
  const parts = dateStr.split("-").map((v) => Number.parseInt(v, 10));
  const year = parts[0] || 2026;
  const month = (parts[1] || 1) - 1;
  const day = parts[2] || 1;
  return new Date(year, month, day);
}

/**
 * Calculates calendar days difference: to - from.
 */
export function getDaysBetween(fromStr: string, toStr: string): number {
  const from = parseDateString(fromStr);
  const to = parseDateString(toStr);
  const msDiff = to.getTime() - from.getTime();
  return Math.round(msDiff / (1000 * 60 * 60 * 24));
}

/**
 * Adds (or subtracts) days from a YYYY-MM-DD string, returning YYYY-MM-DD.
 */
export function addDays(dateStr: string, days: number): string {
  const d = parseDateString(dateStr);
  d.setDate(d.getDate() + days);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Formats YYYY-MM-DD into Korean display: "YYYY.MM.DD".
 */
export function formatDateKorean(dateStr: string): string {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-");
  if (!y || !m || !d) return dateStr;
  return `${y}.${m}.${d}`;
}

/**
 * Maps a specific calendar date (YYYY-MM-DD) to a curriculum day (1..365) based on start date.
 * Returns null if outside 1..365.
 */
export function getCurriculumDayFromDate(startDateStr: string, targetDateStr: string): number {
  const diff = getDaysBetween(startDateStr, targetDateStr);
  return diff + 1;
}

/**
 * Returns the calendar date for a given curriculum day number.
 */
export function getDateFromCurriculumDay(startDateStr: string, dayNumber: number): string {
  return addDays(startDateStr, dayNumber - 1);
}

function getStartDateStorageKey(userKey?: string): string {
  const safeUser = (userKey || "").trim();
  return safeUser ? `${STORAGE_KEY_START_DATE}:${safeUser}` : STORAGE_KEY_START_DATE;
}

/**
 * Reads the stored study start date, or initializes it with a sensible default:
 * 1. Saved user-scoped localStorage value
 * 2. User account createdAt date (converted to KST YYYY-MM-DD)
 * 3. Or calculated backward from current active day so current day corresponds to today.
 */
export function getStoredStartDate(
  userCreatedAt?: string,
  currentDay: number = 1,
  userKey?: string,
): string {
  if (typeof window === "undefined") return getKstDateString();
  const storageKey = getStartDateStorageKey(userKey);
  try {
    const saved = localStorage.getItem(storageKey) || localStorage.getItem(STORAGE_KEY_START_DATE);
    if (saved && /^\d{4}-\d{2}-\d{2}$/.test(saved)) {
      return saved;
    }
  } catch {
    // Local storage access error fallback
  }

  const todayStr = getKstDateString();
  let defaultStart = todayStr;

  if (userCreatedAt && typeof userCreatedAt === "string") {
    const createdDate = new Date(userCreatedAt);
    const parsed = Number.isNaN(createdDate.getTime())
      ? userCreatedAt.slice(0, 10)
      : getKstDateString(createdDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(parsed) && parsed <= todayStr) {
      defaultStart = parsed;
    }
  } else if (currentDay > 1 && currentDay <= 365) {
    defaultStart = addDays(todayStr, -(currentDay - 1));
  }

  try {
    localStorage.setItem(storageKey, defaultStart);
  } catch {
    // Ignore storage write failure
  }

  return defaultStart;
}

/**
 * Saves a new study start date to user-scoped localStorage.
 */
export function setStoredStartDate(startDateStr: string, userKey?: string): void {
  if (typeof window === "undefined" || !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) return;
  try {
    localStorage.setItem(getStartDateStorageKey(userKey), startDateStr);
  } catch {
    // Ignore storage write failure
  }
}
