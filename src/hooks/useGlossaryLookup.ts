import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "../api";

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
  items?: GlossaryEntry[];
};

type GlossaryLookupResponse = {
  ok?: boolean;
  cached?: boolean;
  generated?: boolean;
  glossary?: GlossaryEntry;
};

function normalizeKey(term: string): string {
  return term.replace(/\s+/g, "").trim().toLowerCase();
}

export function useGlossaryLookup() {
  const [cachedByKey, setCachedByKey] = useState<Record<string, GlossaryEntry>>({});
  const [activeTerm, setActiveTerm] = useState("");
  const [activeEntry, setActiveEntry] = useState<GlossaryEntry | null>(null);
  const [activeMeta, setActiveMeta] = useState<{ cached?: boolean; generated?: boolean }>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const requestIdRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<GlossaryListResponse>("/api/glossary?limit=200")
      .then((data) => {
        if (cancelled || !Array.isArray(data.items)) return;
        setCachedByKey((prev) => {
          const next = { ...prev };
          for (const item of data.items ?? []) {
            if (!item?.term) continue;
            next[normalizeKey(item.term)] = item;
            if (item.normalizedTerm) {
              next[normalizeKey(item.normalizedTerm)] = item;
            }
          }
          return next;
        });
      })
      .catch(() => {
        // Glossary preload is best-effort; on-demand lookup still works.
      });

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
      setLoading(true);
      setActiveMeta({});

      const preloaded = cachedByKey[normalizeKey(term)] ?? null;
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
