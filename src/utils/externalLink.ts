type ExternalBridge = {
  openExternalUrl?: (url: string) => void;
  openExternalBrowser?: (url: string) => void;
  openBrowser?: (url: string) => void;
};

export function isExternalHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || typeof window === "undefined") return false;
  try {
    const parsed = new URL(trimmed, window.location.origin);
    return /^https?:$/i.test(parsed.protocol) && parsed.origin !== window.location.origin;
  } catch {
    return false;
  }
}

export function getExternalBridge(): ExternalBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { AuctionQuizApp?: ExternalBridge }).AuctionQuizApp;
}

export function hasNativeExternalBrowserBridge(): boolean {
  const bridge = getExternalBridge();
  return Boolean(
    bridge &&
      (typeof bridge.openExternalUrl === "function" ||
        typeof bridge.openExternalBrowser === "function" ||
        typeof bridge.openBrowser === "function"),
  );
}

/**
 * Opens an external URL via the Android external-browser bridge if available,
 * or via window.open(..., "_blank", "noopener,noreferrer") on standard browsers.
 */
export function openExternalUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || typeof window === "undefined") return false;
  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (!/^https?:$/i.test(parsed.protocol)) return false;
    const href = parsed.toString();
    const bridge = getExternalBridge();
    if (typeof bridge?.openExternalUrl === "function") {
      bridge.openExternalUrl(href);
      return true;
    }
    if (typeof bridge?.openExternalBrowser === "function") {
      bridge.openExternalBrowser(href);
      return true;
    }
    if (typeof bridge?.openBrowser === "function") {
      bridge.openBrowser(href);
      return true;
    }
    const opened = window.open(href, "_blank", "noopener,noreferrer");
    return Boolean(opened);
  } catch {
    return false;
  }
}
