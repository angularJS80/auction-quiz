import { API_BASE } from "../api";
import type { QuizQuestion } from "../types";

const IDB_NAME = "auction_quiz_local_bank_v1";
const IDB_VERSION = 1;
const IDB_STORE = "questions";
const META_STORAGE_KEY = "auction_quiz_bank_meta_v1";

const CURRENT_SCHEMA_VERSION = 2;

export type QuestionBankMeta = {
  lastSyncDate: string; // YYYY-MM-DD (KST)
  lastSyncedAt: string; // ISO string
  serverUpdatedAt?: string;
  glossaryServerUpdatedAt?: string | null;
  version?: string | null;
  etag?: string | null;
  metaEtag?: string | null;
  total: number;
  dataSource?: string;
  schemaVersion?: number;
};

export type QuestionBankSyncStatus = "unchanged" | "incremental" | "full";

export type QuestionBankSyncResult = {
  status: QuestionBankSyncStatus;
  meta: QuestionBankMeta;
  updatedCount: number;
  deletedCount: number;
};

export type LocalQuestionSelection = {
  questions: QuizQuestion[];
  poolSize: number;
  missingFavoriteIds: string[];
  missingWrongIds?: string[];
};

type PublicCacheMetaResponse = {
  ok: boolean;
  kvBound?: boolean;
  synced?: boolean;
  version?: string | null;
  serverUpdatedAt?: string | null;
  questionsServerUpdatedAt?: string | null;
  glossaryServerUpdatedAt?: string | null;
  lastDeletedAt?: string | null;
  questionsCount?: number | null;
  glossaryCount?: number | null;
  updatedAt?: string | null;
  etag?: string | null;
  error?: string;
};

type QuestionBundleResponse = {
  ok: boolean;
  dataSource?: string;
  version?: string | null;
  serverUpdatedAt?: string | null;
  sinceUpdatedAt?: string;
  category?: string;
  incremental?: boolean;
  noChanges?: boolean;
  total?: number;
  count?: number;
  deletedIds?: string[];
  questions?: QuizQuestion[];
  error?: string;
};

let inFlightSync: Promise<QuestionBankSyncResult> | null = null;
let cachedDbPromise: Promise<IDBDatabase> | null = null;

export function getTodayKstDate(date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fall back to UTC+9 calculation if Intl timeZone formatting is unavailable.
  }
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

export function getBankMeta(): QuestionBankMeta | null {
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuestionBankMeta>;
    if (typeof parsed.lastSyncDate !== "string" || typeof parsed.lastSyncedAt !== "string") {
      return null;
    }
    return {
      lastSyncDate: parsed.lastSyncDate,
      lastSyncedAt: parsed.lastSyncedAt,
      serverUpdatedAt: typeof parsed.serverUpdatedAt === "string" ? parsed.serverUpdatedAt : undefined,
      glossaryServerUpdatedAt: typeof parsed.glossaryServerUpdatedAt === "string" ? parsed.glossaryServerUpdatedAt : null,
      version: typeof parsed.version === "string" ? parsed.version : null,
      etag: typeof parsed.etag === "string" ? parsed.etag : null,
      metaEtag: typeof parsed.metaEtag === "string" ? parsed.metaEtag : null,
      total: Number(parsed.total) || 0,
      dataSource: typeof parsed.dataSource === "string" ? parsed.dataSource : undefined,
      schemaVersion: typeof parsed.schemaVersion === "number" ? parsed.schemaVersion : 1,
    };
  } catch {
    return null;
  }
}

function saveBankMeta(meta: QuestionBankMeta): void {
  try {
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify({
      ...meta,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    }));
  } catch {
    // Ignore storage errors; IndexedDB remains usable.
  }
}

export function needsDailySync(meta: QuestionBankMeta | null): boolean {
  if (!meta) return true;
  if (meta.schemaVersion !== CURRENT_SCHEMA_VERSION) return true;
  if (meta.total <= 0) return true;
  return meta.lastSyncDate !== getTodayKstDate();
}

function stripUserSubmissionFields(question: QuizQuestion): QuizQuestion {
  return {
    id: String(question.id),
    no: Number(question.no) || 0,
    category: question.category || "essential",
    categoryLabel: question.categoryLabel,
    source: question.source,
    level: question.level,
    topic: question.topic,
    q: question.q,
    options: Array.isArray(question.options) ? question.options : [],
    answer: question.answer,
    explain: question.explain,
    studyInfo: question.studyInfo,
    ...(typeof question.favoriteCount === "number" ? { favoriteCount: question.favoriteCount } : {}),
    ...(typeof question.isComment === "boolean" ? { isComment: question.isComment } : {}),
  };
}

function openBankDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB를 사용할 수 없는 환경입니다."));
  }
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        const store = db.createObjectStore(IDB_STORE, { keyPath: "id" });
        store.createIndex("by_no", "no", { unique: false });
        store.createIndex("by_category", "category", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      cachedDbPromise = null;
      reject(request.error ?? new Error("로컬 문제 저장소를 열지 못했습니다."));
    };
  });
  return cachedDbPromise;
}

function sortByNoAsc(list: QuizQuestion[]): QuizQuestion[] {
  return list.slice().sort((a, b) => {
    const diff = (Number(a.no) || 0) - (Number(b.no) || 0);
    if (diff !== 0) return diff;
    return String(a.id).localeCompare(String(b.id));
  });
}

export async function getLocalQuestions(): Promise<QuizQuestion[]> {
  try {
    const db = await openBankDb();
    return await new Promise<QuizQuestion[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const request = tx.objectStore(IDB_STORE).getAll();
      request.onsuccess = () => {
        const items = Array.isArray(request.result) ? (request.result as QuizQuestion[]) : [];
        resolve(sortByNoAsc(items));
      };
      request.onerror = () => reject(request.error ?? new Error("로컬 문제 조회 실패"));
    });
  } catch {
    return [];
  }
}

export async function getLocalQuestionCount(): Promise<number> {
  try {
    const db = await openBankDb();
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const request = tx.objectStore(IDB_STORE).count();
      request.onsuccess = () => resolve(Number(request.result) || 0);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return 0;
  }
}

export async function findLocalQuestion(
  questionId: string,
  questionNo?: string,
): Promise<QuizQuestion | null> {
  try {
    const db = await openBankDb();
    if (questionId) {
      const byId = await new Promise<QuizQuestion | null>((resolve) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const request = tx.objectStore(IDB_STORE).get(String(questionId));
        request.onsuccess = () => resolve((request.result as QuizQuestion | undefined) ?? null);
        request.onerror = () => resolve(null);
      });
      if (byId) return byId;
    }
    if (questionNo) {
      const targetNo = Number(questionNo);
      if (Number.isFinite(targetNo) && targetNo > 0) {
        const byNo = await new Promise<QuizQuestion | null>((resolve) => {
          const tx = db.transaction(IDB_STORE, "readonly");
          const index = tx.objectStore(IDB_STORE).index("by_no");
          const request = index.get(targetNo);
          request.onsuccess = () => resolve((request.result as QuizQuestion | undefined) ?? null);
          request.onerror = () => resolve(null);
        });
        if (byNo) return byNo;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function replaceLocalQuestions(questions: QuizQuestion[]): Promise<void> {
  if (!questions.length) return;
  const db = await openBankDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    const store = tx.objectStore(IDB_STORE);
    store.clear();
    for (const question of questions) {
      if (!question?.id) continue;
      store.put(stripUserSubmissionFields(question));
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("로컬 문제 저장 실패"));
    tx.onabort = () => reject(tx.error ?? new Error("로컬 문제 저장이 중단되었습니다."));
  });
}

export async function upsertLocalQuestions(questions: QuizQuestion[]): Promise<void> {
  const valid = questions.filter((item) => item && item.id);
  if (!valid.length) return;
  try {
    const db = await openBankDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      for (const question of valid) {
        store.put(stripUserSubmissionFields(question));
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("로컬 문제 병합 실패"));
    });
  } catch {
    // Non-fatal: cache update failure should not interrupt active quiz usage.
  }
}

export async function deleteLocalQuestions(ids: string[]): Promise<void> {
  const valid = ids.map(String).filter(Boolean);
  if (!valid.length) return;
  try {
    const db = await openBankDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      for (const id of valid) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("로컬 문제 삭제 실패"));
    });
  } catch {
    // Non-fatal: deletion sync failure will be corrected on the next full sync.
  }
}

export function selectLocalQuestions(
  allQuestions: QuizQuestion[],
  options: {
    day: number;
    category: "essential" | "anyone" | "wrong" | "favorites";
    difficulty: "rank" | "all" | "하" | "중" | "상";
    favoriteIds: string[];
    wrongTargets?: Array<{ questionId?: string; no?: number }>;
    limit?: number;
  },
): LocalQuestionSelection {
  const { day, category, difficulty, favoriteIds, wrongTargets, limit = 5 } = options;

  if (category === "wrong") {
    const byId = new Map(allQuestions.map((question) => [String(question.id), question]));
    const byNo = new Map(allQuestions.map((question) => [Number(question.no), question]));
    const found: QuizQuestion[] = [];
    const seenIds = new Set<string>();
    const missingWrongIds: string[] = [];
    for (const target of wrongTargets ?? []) {
      const targetId = target.questionId ? String(target.questionId) : "";
      const targetNo = Number(target.no) || 0;
      const match =
        (targetId ? byId.get(targetId) : undefined) ??
        (targetNo > 0 ? byNo.get(targetNo) : undefined);
      if (match) {
        const key = String(match.id);
        if (!seenIds.has(key)) {
          seenIds.add(key);
          found.push(match);
        }
      } else if (targetId) {
        missingWrongIds.push(targetId);
      }
    }
    return {
      questions: sortByNoAsc(found),
      poolSize: allQuestions.length,
      missingFavoriteIds: [],
      missingWrongIds,
    };
  }

  if (category === "favorites") {
    const byId = new Map(allQuestions.map((question) => [String(question.id), question]));
    const found: QuizQuestion[] = [];
    const missingFavoriteIds: string[] = [];
    for (const id of favoriteIds) {
      const key = String(id);
      const match = byId.get(key);
      if (match) found.push(match);
      else missingFavoriteIds.push(key);
    }
    return {
      questions: sortByNoAsc(found),
      poolSize: allQuestions.length,
      missingFavoriteIds,
    };
  }

  let pool = allQuestions.filter((question) => {
    const qCategory = question.category || "essential";
    return qCategory === category;
  });

  if (difficulty === "하" || difficulty === "중" || difficulty === "상") {
    pool = pool.filter((question) => question.level === difficulty);
  }

  const sorted = sortByNoAsc(pool);
  if (!sorted.length) {
    return { questions: [], poolSize: 0, missingFavoriteIds: [] };
  }

  const normalizedDay = Math.max(1, Math.min(365, Math.floor(day) || 1));
  const safeLimit = Math.max(1, limit);
  const startIndex = ((normalizedDay - 1) * safeLimit) % sorted.length;
  const count = Math.min(safeLimit, sorted.length);
  const selected: QuizQuestion[] = [];
  for (let i = 0; i < count; i += 1) {
    selected.push(sorted[(startIndex + i) % sorted.length]);
  }
  return {
    questions: selected,
    poolSize: sorted.length,
    missingFavoriteIds: [],
  };
}

export async function fetchPublicCacheMeta(
  metaEtag?: string | null,
): Promise<{ notModified: boolean; etag: string | null; data?: PublicCacheMetaResponse }> {
  const headers: HeadersInit = {};
  if (metaEtag) headers["If-None-Match"] = metaEtag;
  const response = await fetch(`${API_BASE}/api/cache/meta`, { headers });
  const etag = response.headers.get("ETag") ?? metaEtag ?? null;
  if (response.status === 304) {
    return { notModified: true, etag };
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const data = (await response.json()) as PublicCacheMetaResponse;
  return { notModified: false, etag: data.etag ?? etag, data };
}

export async function syncQuestionBank(options?: {
  force?: boolean;
}): Promise<QuestionBankSyncResult> {
  if (!options?.force && inFlightSync) {
    return inFlightSync;
  }

  const promise = (async (): Promise<QuestionBankSyncResult> => {
    const prevMeta = getBankMeta();
    const needsSchemaMigration = prevMeta?.schemaVersion !== CURRENT_SCHEMA_VERSION;
    const localCount = await getLocalQuestionCount();
    const todayKst = getTodayKstDate();
    const nowIso = new Date().toISOString();

    let nextMetaEtag = needsSchemaMigration ? null : (prevMeta?.metaEtag ?? null);
    let metaQuestionsUpdatedAt: string | null = null;
    let metaGlossaryUpdatedAt: string | null = prevMeta?.glossaryServerUpdatedAt ?? null;
    let metaVersion: string | null = null;

    // 1) Lightweight public meta check (avoids downloading full bundle when unchanged)
    if (!needsSchemaMigration && localCount > 0 && prevMeta?.serverUpdatedAt) {
      try {
        const metaRes = await fetchPublicCacheMeta(prevMeta.metaEtag);
        if (metaRes.notModified) {
          const updatedMeta: QuestionBankMeta = {
            ...prevMeta,
            lastSyncDate: todayKst,
            lastSyncedAt: nowIso,
            metaEtag: metaRes.etag,
            total: localCount,
          };
          saveBankMeta(updatedMeta);
          return {
            status: "unchanged",
            meta: updatedMeta,
            updatedCount: 0,
            deletedCount: 0,
          };
        }
        const metaData = metaRes.data;
        if (metaData?.ok && metaData.synced) {
          nextMetaEtag = metaRes.etag;
          metaQuestionsUpdatedAt =
            metaData.questionsServerUpdatedAt ?? metaData.serverUpdatedAt ?? null;
          metaGlossaryUpdatedAt =
            metaData.glossaryServerUpdatedAt ?? prevMeta.glossaryServerUpdatedAt ?? null;
          metaVersion = metaData.version ?? null;
          const prevServerMs = Date.parse(prevMeta.serverUpdatedAt);
          const deletedMs = metaData.lastDeletedAt ? Date.parse(metaData.lastDeletedAt) : Number.NaN;
          const hasNewDeletion = Boolean(
            metaData.lastDeletedAt &&
              (!Number.isFinite(prevServerMs) || !Number.isFinite(deletedMs) || deletedMs > prevServerMs),
          );
          const versionMatches = !metaVersion || !prevMeta.version || metaVersion === prevMeta.version;
          const countMatches =
            typeof metaData.questionsCount !== "number" || metaData.questionsCount === localCount;
          if (
            metaQuestionsUpdatedAt &&
            metaQuestionsUpdatedAt === prevMeta.serverUpdatedAt &&
            versionMatches &&
            countMatches &&
            !hasNewDeletion
          ) {
            const updatedMeta: QuestionBankMeta = {
              ...prevMeta,
              lastSyncDate: todayKst,
              lastSyncedAt: nowIso,
              glossaryServerUpdatedAt: metaGlossaryUpdatedAt,
              version: metaVersion ?? prevMeta.version ?? null,
              metaEtag: nextMetaEtag,
              total: Number(metaData.questionsCount ?? localCount) || localCount,
            };
            saveBankMeta(updatedMeta);
            return {
              status: "unchanged",
              meta: updatedMeta,
              updatedCount: 0,
              deletedCount: 0,
            };
          }
        } else {
          // Do not cache ETag for unbound/unsynced meta so incremental sync still runs against D1.
          nextMetaEtag = null;
        }
      } catch {
        // Proceed to incremental/full bundle endpoint if meta check fails.
      }
    }

    // 2) Incremental delta sync via /api/questions/bundle?sinceUpdatedAt=...
    if (!needsSchemaMigration && localCount > 0 && prevMeta?.serverUpdatedAt) {
      const params = new URLSearchParams({ sinceUpdatedAt: prevMeta.serverUpdatedAt });
      const response = await fetch(`${API_BASE}/api/questions/bundle?${params.toString()}`);
      if (response.status === 304) {
        const updatedMeta: QuestionBankMeta = {
          ...prevMeta,
          lastSyncDate: todayKst,
          lastSyncedAt: nowIso,
          metaEtag: nextMetaEtag,
          total: localCount,
        };
        saveBankMeta(updatedMeta);
        return {
          status: "unchanged",
          meta: updatedMeta,
          updatedCount: 0,
          deletedCount: 0,
        };
      }
      const data = (await response.json()) as QuestionBundleResponse;
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      if (data.noChanges) {
        const updatedMeta: QuestionBankMeta = {
          ...prevMeta,
          lastSyncDate: todayKst,
          lastSyncedAt: nowIso,
          serverUpdatedAt: data.serverUpdatedAt ?? prevMeta.serverUpdatedAt,
          version: data.version ?? metaVersion ?? prevMeta.version ?? null,
          metaEtag: nextMetaEtag,
          total: Number(data.total ?? localCount) || localCount,
          dataSource: data.dataSource ?? prevMeta.dataSource,
        };
        saveBankMeta(updatedMeta);
        return {
          status: "unchanged",
          meta: updatedMeta,
          updatedCount: 0,
          deletedCount: 0,
        };
      }

      if (data.incremental) {
        const changed = Array.isArray(data.questions) ? data.questions : [];
        const deletedIds = Array.isArray(data.deletedIds) ? data.deletedIds : [];
        if (changed.length > 0) await upsertLocalQuestions(changed);
        if (deletedIds.length > 0) await deleteLocalQuestions(deletedIds);
        const nextTotal =
          typeof data.total === "number" && data.total > 0
            ? data.total
            : await getLocalQuestionCount();
        const updatedMeta: QuestionBankMeta = {
          lastSyncDate: todayKst,
          lastSyncedAt: nowIso,
          serverUpdatedAt: data.serverUpdatedAt ?? metaQuestionsUpdatedAt ?? prevMeta.serverUpdatedAt,
          glossaryServerUpdatedAt: metaGlossaryUpdatedAt,
          version: data.version ?? metaVersion ?? prevMeta.version ?? null,
          // Clear full-bundle ETag after incremental merge since body changed locally.
          etag: null,
          metaEtag: nextMetaEtag,
          total: nextTotal,
          dataSource: data.dataSource ?? prevMeta.dataSource,
        };
        saveBankMeta(updatedMeta);
        return {
          status: "incremental",
          meta: updatedMeta,
          updatedCount: changed.length,
          deletedCount: deletedIds.length,
        };
      }

      // If server returned a full bundle instead of incremental delta, store it directly.
      const fullQuestions = Array.isArray(data.questions) ? data.questions : [];
      if (fullQuestions.length > 0) {
        await replaceLocalQuestions(fullQuestions);
        const updatedMeta: QuestionBankMeta = {
          lastSyncDate: todayKst,
          lastSyncedAt: nowIso,
          serverUpdatedAt: data.serverUpdatedAt ?? metaQuestionsUpdatedAt ?? undefined,
          glossaryServerUpdatedAt: metaGlossaryUpdatedAt,
          version: data.version ?? metaVersion ?? null,
          etag: response.headers.get("ETag") ?? prevMeta.etag ?? null,
          metaEtag: nextMetaEtag,
          total: Number(data.total ?? fullQuestions.length),
          dataSource: data.dataSource,
        };
        saveBankMeta(updatedMeta);
        return {
          status: "full",
          meta: updatedMeta,
          updatedCount: fullQuestions.length,
          deletedCount: 0,
        };
      }
    }

    // 3) Full slim bundle sync via /api/questions/bundle with ETag / If-None-Match (304)
    const headers: HeadersInit = {};
    if (!needsSchemaMigration && localCount > 0 && prevMeta?.etag) {
      headers["If-None-Match"] = prevMeta.etag;
    }
    const response = await fetch(`${API_BASE}/api/questions/bundle`, { headers });
    const responseEtag = response.headers.get("ETag") ?? prevMeta?.etag ?? null;

    if (response.status === 304 && prevMeta) {
      const updatedMeta: QuestionBankMeta = {
        ...prevMeta,
        lastSyncDate: todayKst,
        lastSyncedAt: nowIso,
        glossaryServerUpdatedAt: metaGlossaryUpdatedAt,
        etag: responseEtag,
        metaEtag: nextMetaEtag,
        total: localCount,
      };
      saveBankMeta(updatedMeta);
      return {
        status: "unchanged",
        meta: updatedMeta,
        updatedCount: 0,
        deletedCount: 0,
      };
    }

    const data = (await response.json()) as QuestionBundleResponse;
    if (!response.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${response.status}`);
    }
    const questions = Array.isArray(data.questions) ? data.questions : [];
    if (!questions.length) {
      throw new Error("서버에서 받아온 문항이 비어 있습니다.");
    }

    await replaceLocalQuestions(questions);

    const updatedMeta: QuestionBankMeta = {
      lastSyncDate: todayKst,
      lastSyncedAt: nowIso,
      serverUpdatedAt: data.serverUpdatedAt ?? undefined,
      glossaryServerUpdatedAt: metaGlossaryUpdatedAt,
      version: data.version ?? null,
      etag: responseEtag,
      metaEtag: nextMetaEtag,
      total: Number(data.total ?? questions.length),
      dataSource: data.dataSource,
    };
    saveBankMeta(updatedMeta);

    return {
      status: "full",
      meta: updatedMeta,
      updatedCount: questions.length,
      deletedCount: 0,
    };
  })();

  inFlightSync = promise;
  try {
    return await promise;
  } finally {
    if (inFlightSync === promise) {
      inFlightSync = null;
    }
  }
}
