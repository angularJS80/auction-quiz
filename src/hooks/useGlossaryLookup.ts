import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "../api";
import { fetchPublicCacheMeta, getTodayKstDate } from "../utils/questionBank";

export type GlossaryEntry = {
  id?: number;
  term: string;
  normalizedTerm?: string;
  category?: string;
  summary: string;
  meaning: string;
  easyExplanation: string;
  auctionPoint?: string;
  example?: string;
  relatedTerms?: string[];
  source?: string;
  model?: string | null;
  lookupCount?: number;
};

type GlossaryListResponse = {
  ok?: boolean;
  total?: number;
  items?: GlossaryEntry[];
};

type GlossaryLookupResponse = {
  ok?: boolean;
  cached?: boolean;
  generated?: boolean;
  glossary?: GlossaryEntry;
};

type StoredGlossaryCache = {
  lastSyncDate: string;
  glossaryServerUpdatedAt?: string | null;
  metaEtag?: string | null;
  items: GlossaryEntry[];
};

const GLOSSARY_CACHE_KEY = "auction_quiz_glossary_cache_v1";

function normalizeKey(term: string): string {
  return term.replace(/\s+/g, "").trim().toLowerCase();
}

function indexGlossaryItems(items: GlossaryEntry[]): Record<string, GlossaryEntry> {
  const map: Record<string, GlossaryEntry> = {};
  for (const item of items) {
    if (!item?.term) continue;
    map[normalizeKey(item.term)] = item;
    if (item.normalizedTerm) {
      map[normalizeKey(item.normalizedTerm)] = item;
    }
  }
  return map;
}

function readLocalGlossaryCache(): StoredGlossaryCache | null {
  try {
    const raw = localStorage.getItem(GLOSSARY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGlossaryCache>;
    if (!Array.isArray(parsed.items)) return null;
    return {
      lastSyncDate: typeof parsed.lastSyncDate === "string" ? parsed.lastSyncDate : "",
      glossaryServerUpdatedAt:
        typeof parsed.glossaryServerUpdatedAt === "string" ? parsed.glossaryServerUpdatedAt : null,
      metaEtag: typeof parsed.metaEtag === "string" ? parsed.metaEtag : null,
      items: parsed.items.filter((item) => Boolean(item?.term)),
    };
  } catch {
    return null;
  }
}

function saveLocalGlossaryCache(cache: StoredGlossaryCache): void {
  try {
    localStorage.setItem(GLOSSARY_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore localStorage quota errors; in-memory glossary remains usable.
  }
}

function appendEntryToLocalGlossaryCache(entry: GlossaryEntry): void {
  if (!entry?.term) return;
  const existing = readLocalGlossaryCache();
  const prevItems = existing?.items ?? [];
  const targetKey = normalizeKey(entry.term);
  const nextItems = prevItems.filter((item) => normalizeKey(item.term) !== targetKey);
  nextItems.push(entry);
  saveLocalGlossaryCache({
    lastSyncDate: existing?.lastSyncDate || getTodayKstDate(),
    glossaryServerUpdatedAt: existing?.glossaryServerUpdatedAt ?? null,
    metaEtag: existing?.metaEtag ?? null,
    items: nextItems,
  });
}

async function fetchAllGlossaryItems(): Promise<GlossaryEntry[]> {
  const pageSize = 200;
  const collected: GlossaryEntry[] = [];
  let offset = 0;

  while (offset < 2000) {
    const data = await apiRequest<GlossaryListResponse>(
      `/api/glossary?limit=${pageSize}&offset=${offset}`,
    );
    const pageItems = Array.isArray(data.items) ? data.items : [];
    if (!pageItems.length) break;
    collected.push(...pageItems);
    if (pageItems.length < pageSize) break;
    if (typeof data.total === "number" && collected.length >= data.total) break;
    offset += pageItems.length;
  }

  return collected;
}

export function useGlossaryLookup() {
  const [cachedByKey, setCachedByKey] = useState<Record<string, GlossaryEntry>>(() => {
    const stored = readLocalGlossaryCache();
    return stored?.items.length ? indexGlossaryItems(stored.items) : {};
  });
  const [activeTerm, setActiveTerm] = useState("");
  const [activeEntry, setActiveEntry] = useState<GlossaryEntry | null>(null);
  const [activeMeta, setActiveMeta] = useState<{ cached?: boolean; generated?: boolean }>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const requestIdRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const todayKst = getTodayKstDate();
    const stored = readLocalGlossaryCache();

    async function syncGlossaryCache() {
      const hasLocalItems = Boolean(stored && stored.items.length > 0);
      if (hasLocalItems && stored?.lastSyncDate === todayKst) {
        return;
      }

      let serverGlossaryUpdatedAt = stored?.glossaryServerUpdatedAt ?? null;
      let nextMetaEtag = stored?.metaEtag ?? null;

      if (hasLocalItems) {
        try {
          const metaRes = await fetchPublicCacheMeta(stored?.metaEtag);
          if (cancelled) return;
          if (metaRes.notModified) {
            saveLocalGlossaryCache({
              lastSyncDate: todayKst,
              glossaryServerUpdatedAt: serverGlossaryUpdatedAt,
              metaEtag: metaRes.etag,
              items: stored?.items ?? [],
            });
            return;
          }
          const metaData = metaRes.data;
          if (metaData?.ok && metaData.synced) {
            nextMetaEtag = metaRes.etag;
            serverGlossaryUpdatedAt = metaData.glossaryServerUpdatedAt ?? serverGlossaryUpdatedAt;
            const glossaryCountMatches =
              typeof metaData.glossaryCount !== "number" ||
              (stored?.items.length ?? 0) >= metaData.glossaryCount;
            if (
              stored?.glossaryServerUpdatedAt &&
              serverGlossaryUpdatedAt &&
              stored.glossaryServerUpdatedAt === serverGlossaryUpdatedAt &&
              glossaryCountMatches
            ) {
              saveLocalGlossaryCache({
                lastSyncDate: todayKst,
                glossaryServerUpdatedAt: serverGlossaryUpdatedAt,
                metaEtag: nextMetaEtag,
                items: stored.items,
              });
              return;
            }
          }
        } catch {
          // Proceed to fetch glossary bundle if meta check fails.
        }
      }

      try {
        const items = await fetchAllGlossaryItems();
        if (cancelled || !items.length) return;
        saveLocalGlossaryCache({
          lastSyncDate: todayKst,
          glossaryServerUpdatedAt: serverGlossaryUpdatedAt,
          metaEtag: nextMetaEtag,
          items,
        });
        setCachedByKey((prev) => ({
          ...prev,
          ...indexGlossaryItems(items),
        }));
      } catch {
        // Glossary preload is best-effort; on-demand lookup still works.
      }
    }

    void syncGlossaryCache();

    return () => {
      cancelled = true;
    };
  }, []);

  const knownTerms = useMemo(() => {
    const unique = new Set<string>();
    for (const entry of Object.values(cachedByKey)) {
      if (entry?.term) unique.add(entry.term);
    }
    return Array.from(unique).sort((a, b) => b.length - a.length);
  }, [cachedByKey]);

  const lookupTerm = useCallback(
    async (rawTerm: string, context?: string, options?: { pushHistory?: boolean }) => {
      const term = rawTerm.trim();
      if (!term) return;

      const reqId = ++requestIdRef.current;
      if (options?.pushHistory && activeTerm && normalizeKey(activeTerm) !== normalizeKey(term)) {
        setHistory((prev) => [...prev.slice(-8), activeTerm]);
      } else if (!options?.pushHistory) {
        setHistory([]);
      }

      setActiveTerm(term);
      setError("");
      setActiveMeta({});

      const preloaded = cachedByKey[normalizeKey(term)] ?? null;
      if (preloaded && preloaded.meaning) {
        setActiveEntry(preloaded);
        setActiveMeta({ cached: true, generated: false });
        setLoading(false);
        return;
      }

      setLoading(true);
      if (preloaded) {
        setActiveEntry(preloaded);
      } else {
        setActiveEntry(null);
      }

      try {
        const res = await apiRequest<GlossaryLookupResponse>("/api/glossary/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            term,
            ...(context ? { context } : {}),
            autoGenerate: true,
          }),
        });

        if (requestIdRef.current !== reqId) return;
        if (!res.glossary) {
          throw new Error("용어 설명을 불러오지 못했습니다.");
        }

        const glossary = res.glossary;
        setActiveEntry(glossary);
        setActiveMeta({ cached: res.cached, generated: res.generated });
        appendEntryToLocalGlossaryCache(glossary);
        setCachedByKey((prev) => ({
          ...prev,
          [normalizeKey(term)]: glossary,
          [normalizeKey(glossary.term)]: glossary,
          ...(glossary.normalizedTerm ? { [normalizeKey(glossary.normalizedTerm)]: glossary } : {}),
        }));
      } catch (caught) {
        if (requestIdRef.current !== reqId) return;
        setError(caught instanceof Error ? caught.message : "용어 사전 조회에 실패했습니다.");
      } finally {
        if (requestIdRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [activeTerm, cachedByKey],
  );

  const goBack = useCallback(
    (context?: string) => {
      if (history.length === 0) return;
      const prevTerm = history[history.length - 1];
      setHistory((prev) => prev.slice(0, -1));
      void lookupTerm(prevTerm, context, { pushHistory: false });
    },
    [history, lookupTerm],
  );

  const closeGlossary = useCallback(() => {
    requestIdRef.current += 1;
    setActiveTerm("");
    setActiveEntry(null);
    setLoading(false);
    setError("");
    setHistory([]);
    setActiveMeta({});
  }, []);

  return {
    knownTerms,
    activeTerm,
    activeEntry,
    activeMeta,
    loading,
    error,
    canGoBack: history.length > 0,
    lookupTerm,
    goBack,
    closeGlossary,
  };
}
