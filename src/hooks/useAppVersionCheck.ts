import { useEffect, useRef } from "react";
import { API_BASE } from "../api";

const APP_VERSION_SIG_KEY = "auction_quiz_app_version_sig_v1";
const APP_VERSION_RELOAD_GUARD_KEY = "auction_quiz_app_version_reload_guard_v1";
const FOREGROUND_RECHECK_INTERVAL_MS = 30_000;

type AppVersionApiResponse = {
  ok?: boolean;
  id?: number | null;
  version?: string;
  minVersion?: string | null;
  forceUpdate?: boolean;
  updatedAt?: string | null;
};

type StoredVersionSignature = {
  id: number | null;
  version: string;
  updatedAt: string;
};

type VersionReloadBridge = {
  forceReload?: () => void;
  reloadWebView?: () => void;
  reload?: () => void;
};

function parseVersionParts(version: string): number[] | null {
  const cleaned = version.trim().replace(/^v/i, "");
  if (!cleaned) return null;
  const parts = cleaned.split(".").map((part) => {
    const match = part.match(/\d+/);
    return match ? Number.parseInt(match[0], 10) : Number.NaN;
  });
  return parts.some((n) => Number.isNaN(n)) ? null : parts;
}

function compareVersionStrings(a: string, b: string): number | null {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  if (!pa || !pb) return null;
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

function isOAuthCallbackUrl(): boolean {
  if (typeof window === "undefined") return false;
  const combined = `${window.location.search}${window.location.hash}`;
  return /(?:^|[?&#])(code|access_token|refresh_token|error_code|error_description)=/.test(combined);
}

function readStoredSignature(): StoredVersionSignature | null {
  try {
    const raw = localStorage.getItem(APP_VERSION_SIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredVersionSignature>;
    if (!parsed || typeof parsed !== "object" || typeof parsed.version !== "string") return null;
    return {
      id: typeof parsed.id === "number" ? parsed.id : null,
      version: parsed.version,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
}

function saveStoredSignature(sig: StoredVersionSignature): void {
  try {
    localStorage.setItem(APP_VERSION_SIG_KEY, JSON.stringify(sig));
  } catch {
    // Ignore storage quota errors.
  }
}

function hasAlreadyReloadedFor(sigKey: string): boolean {
  try {
    const raw = sessionStorage.getItem(APP_VERSION_RELOAD_GUARD_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { key?: string; at?: number };
    return parsed.key === sigKey && typeof parsed.at === "number" && Date.now() - parsed.at < 60_000;
  } catch {
    return false;
  }
}

function markReloadedFor(sigKey: string): void {
  try {
    sessionStorage.setItem(
      APP_VERSION_RELOAD_GUARD_KEY,
      JSON.stringify({ key: sigKey, at: Date.now() }),
    );
  } catch {
    // Ignore sessionStorage errors.
  }
}

async function performHardReload(): Promise<void> {
  const bridge = (window as Window & { AuctionQuizApp?: VersionReloadBridge }).AuctionQuizApp;
  try {
    if (typeof bridge?.forceReload === "function") {
      bridge.forceReload();
      return;
    }
    if (typeof bridge?.reloadWebView === "function") {
      bridge.reloadWebView();
      return;
    }
    if (typeof bridge?.reload === "function") {
      bridge.reload();
      return;
    }
  } catch {
    // Fall back to standard browser cache revalidation & reload.
  }

  try {
    if ("caches" in window) {
      const cacheKeys = await window.caches.keys();
      await Promise.all(cacheKeys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Ignore Cache API errors in restricted WebViews.
  }

  try {
    const baseUrl = window.location.href.split("#")[0];
    await fetch(baseUrl, { cache: "reload", credentials: "same-origin" });
  } catch {
    // Proceed with reload even if pre-revalidation fails.
  }

  window.location.reload();
}

export function useAppVersionCheck(options?: { disabled?: boolean }) {
  const disabled = Boolean(options?.disabled);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const inFlightRef = useRef(false);
  const lastCheckAtRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;

    async function checkAndReloadIfNeeded() {
      if (!active || disabledRef.current || inFlightRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (isOAuthCallbackUrl()) return;

      inFlightRef.current = true;
      lastCheckAtRef.current = Date.now();
      try {
        const res = await fetch(`${API_BASE}/api/app-version?_ts=${Date.now()}`, {
          cache: "no-store",
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as AppVersionApiResponse;
        if (!data.ok || !data.version || !active) return;

        const nextSig: StoredVersionSignature = {
          id: typeof data.id === "number" ? data.id : null,
          version: String(data.version).trim(),
          updatedAt: String(data.updatedAt || ""),
        };
        if (!nextSig.version) return;

        const prevSig = readStoredSignature();
        if (!prevSig) {
          saveStoredSignature(nextSig);
          return;
        }

        const isSame =
          prevSig.version === nextSig.version &&
          prevSig.id === nextSig.id &&
          prevSig.updatedAt === nextSig.updatedAt;
        if (isSame) return;

        const isForce = data.forceUpdate === true;
        const minCmp =
          data.minVersion && prevSig.version
            ? compareVersionStrings(prevSig.version, String(data.minVersion))
            : null;
        const isBelowMin = minCmp !== null && minCmp < 0;

        saveStoredSignature(nextSig);

        if (isForce || isBelowMin) {
          const guardKey = `${nextSig.id ?? ""}:${nextSig.version}:${nextSig.updatedAt}`;
          if (hasAlreadyReloadedFor(guardKey)) return;
          markReloadedFor(guardKey);
          await performHardReload();
        }
      } catch {
        // Silently ignore version check network failures so normal app launch proceeds.
      } finally {
        inFlightRef.current = false;
      }
    }

    void checkAndReloadIfNeeded();

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheckAtRef.current < FOREGROUND_RECHECK_INTERVAL_MS) return;
      void checkAndReloadIfNeeded();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);
}
