import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "../api";

export type AndroidDeviceInfo = {
  deviceId?: string;
  platform?: string;
  packageName?: string;
  appVersion?: string;
  appVersionCode?: number | string;
  osVersion?: string;
  sdkInt?: number;
  deviceModel?: string;
  fcmToken?: string | null;
  fcmConfigured?: boolean;
  notificationPermission?: string | boolean | null;
};

export type AuctionQuizNetworkStatus = {
  online: boolean;
  type?: string;
  source?: string;
  error?: string | null;
  timestamp?: string;
};

export type FcmTopicSpec = {
  code: string;
  fcmTopic: string;
  label: string;
  description: string;
  category?: string;
  defaultEnabled?: boolean;
  consentRequired?: boolean;
  active?: boolean;
  sortOrder?: number;
};

type AuctionQuizBridge = {
  exitApp?: () => void;
  getDeviceId?: () => string;
  getDeviceInfo?: () => string | AndroidDeviceInfo;
  getFcmToken?: () => string | null | undefined;
  hasNotificationPermission?: () => boolean;
  requestNotificationPermission?: () => void;
  subscribeTopic?: (topic: string) => void;
  unsubscribeTopic?: (topic: string) => void;
  openNotificationSettings?: () => void;
  openExternalUrl?: (url: string) => void;
  openExternalBrowser?: (url: string) => void;
  openBrowser?: (url: string) => void;
  isNetworkAvailable?: () => boolean;
  getNetworkStatus?: () => string | AuctionQuizNetworkStatus;
};

declare global {
  interface Window {
    AuctionQuizApp?: AuctionQuizBridge;
    __AUCTION_QUIZ_DEVICE__?: AndroidDeviceInfo;
    __AUCTION_QUIZ_NETWORK__?: AuctionQuizNetworkStatus;
  }
}

const LOCAL_MASTER_KEY = "auction_quiz_fcm_master_v1";
const LOCAL_TOPICS_KEY = "auction_quiz_fcm_topics_v1";

const DEFAULT_TOPICS: FcmTopicSpec[] = [
  {
    code: "comment",
    fcmTopic: "comment",
    label: "의견·답변 알림",
    description: "문항에 새로운 의견·답변이 등록되었을 때 알림을 받습니다.",
    category: "community",
    defaultEnabled: true,
    consentRequired: true,
    active: true,
    sortOrder: 1,
  },
  {
    code: "today_question",
    fcmTopic: "today_question",
    label: "오늘의 문제 알림",
    description: "새로운 오늘의 문제가 도착했을 때 알림을 받습니다.",
    category: "quiz",
    defaultEnabled: true,
    consentRequired: true,
    active: true,
    sortOrder: 2,
  },
];

function normalizeToken(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return "";
  return trimmed;
}

function parseDeviceInfo(raw: unknown): AndroidDeviceInfo | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as AndroidDeviceInfo) : null;
    } catch {
      return null;
    }
  }
  return typeof raw === "object" ? (raw as AndroidDeviceInfo) : null;
}

function readLocalMasterPref(): boolean | null {
  try {
    const raw = localStorage.getItem(LOCAL_MASTER_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return null;
  } catch {
    return null;
  }
}

function saveLocalMasterPref(enabled: boolean) {
  try {
    localStorage.setItem(LOCAL_MASTER_KEY, String(enabled));
  } catch {
    // Ignore storage errors if localStorage is unavailable.
  }
}

function readLocalTopicPrefs(): Record<string, boolean> {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_TOPICS_KEY) || "{}");
    if (!raw || typeof raw !== "object") return {};
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "boolean") result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

function saveLocalTopicPrefs(prefs: Record<string, boolean>) {
  try {
    localStorage.setItem(LOCAL_TOPICS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors if localStorage is unavailable.
  }
}

function mergeDeviceInfo(
  base: AndroidDeviceInfo | null,
  override: AndroidDeviceInfo | null,
): AndroidDeviceInfo {
  const merged: AndroidDeviceInfo = { ...(base ?? {}) };
  if (!override) return merged;
  for (const [key, value] of Object.entries(override) as Array<[keyof AndroidDeviceInfo, unknown]>) {
    if (value === undefined || value === null || value === "") continue;
    (merged as Record<string, unknown>)[key] = value;
  }
  return merged;
}

function parsePermissionFlag(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const normalized = raw.trim().toLowerCase();
    if (normalized === "granted" || normalized === "true" || normalized === "allowed" || normalized === "authorized") {
      return true;
    }
    if (normalized === "denied" || normalized === "false" || normalized === "default" || normalized === "blocked") {
      return false;
    }
  }
  return null;
}

function maskTokenPreview(token: string): string {
  if (!token) return "";
  if (token.length <= 16) return `${token} (len=${token.length})`;
  return `${token.slice(0, 8)}...${token.slice(-6)} (len=${token.length})`;
}

function fcmDebugLog(stage: string, payload?: unknown) {
  try {
    const serialized = payload === undefined ? "" : ` ${JSON.stringify(payload)}`;
    console.info(`[AuctionQuizFcm] ${stage}${serialized}`);
  } catch {
    console.info(`[AuctionQuizFcm] ${stage}`);
  }
}

function fcmDebugWarn(stage: string, payload?: unknown) {
  try {
    const serialized = payload === undefined ? "" : ` ${JSON.stringify(payload)}`;
    console.warn(`[AuctionQuizFcm] ${stage}${serialized}`);
  } catch {
    console.warn(`[AuctionQuizFcm] ${stage}`);
  }
}

let lastReadBridgeLogKey = "";

export function formatNativeAppVersion(info?: AndroidDeviceInfo | null): string {
  const version = info?.appVersion ? String(info.appVersion).trim() : "";
  const code =
    info?.appVersionCode !== undefined && info?.appVersionCode !== null && String(info.appVersionCode).trim() !== ""
      ? String(info.appVersionCode).trim()
      : "";
  if (version && code) return `${version} (v${code})`;
  if (version) return version;
  if (code) return `v${code}`;
  return "";
}

function readBridgeState() {
  const bridge = window.AuctionQuizApp;
  const globalDevice = parseDeviceInfo(window.__AUCTION_QUIZ_DEVICE__);
  let rawBridgeDevice: unknown = null;
  let bridgeDevice: AndroidDeviceInfo | null = null;
  try {
    rawBridgeDevice = bridge?.getDeviceInfo?.() ?? null;
    bridgeDevice = parseDeviceInfo(rawBridgeDevice);
  } catch (err) {
    fcmDebugWarn("bridge.getDeviceInfo error", { message: err instanceof Error ? err.message : String(err) });
    bridgeDevice = null;
  }

  const merged = mergeDeviceInfo(globalDevice, bridgeDevice);

  if (!merged.deviceId && bridge?.getDeviceId) {
    try {
      const id = bridge.getDeviceId();
      if (id) merged.deviceId = id;
    } catch {
      // Ignore bridge getter errors.
    }
  }

  let bridgeTokenRaw: unknown = null;
  let token = normalizeToken(merged.fcmToken);
  if (!token && bridge?.getFcmToken) {
    try {
      bridgeTokenRaw = bridge.getFcmToken();
      token = normalizeToken(bridgeTokenRaw);
    } catch {
      token = "";
    }
  }
  if (token) merged.fcmToken = token;

  const rawRecord = merged as Record<string, unknown>;
  let hasPermission =
    parsePermissionFlag(merged.notificationPermission) ??
    parsePermissionFlag(rawRecord.granted) ??
    parsePermissionFlag(rawRecord.hasNotificationPermission) ??
    false;
  let bridgeHasPermissionRaw: unknown = undefined;
  if (bridge?.hasNotificationPermission) {
    try {
      bridgeHasPermissionRaw = bridge.hasNotificationPermission();
      hasPermission = Boolean(bridgeHasPermissionRaw);
    } catch {
      // Keep fallback value.
    }
  }

  if (bridgeDevice && Object.keys(merged).length > 0) {
    window.__AUCTION_QUIZ_DEVICE__ = {
      ...merged,
      notificationPermission: hasPermission ? "granted" : merged.notificationPermission ?? "denied",
    };
  }

  const summaryLogKey = JSON.stringify({
    isBridgeAvailable: Boolean(bridge || globalDevice),
    hasPermission,
    tokenLen: token.length,
    fcmConfigured: merged.fcmConfigured ?? null,
    notificationPermission: merged.notificationPermission ?? null,
  });
  if (lastReadBridgeLogKey !== summaryLogKey) {
    lastReadBridgeLogKey = summaryLogKey;
    fcmDebugLog("readBridgeState", {
      hasBridge: Boolean(bridge),
      hasGlobalDevice: Boolean(globalDevice),
      rawBridgeDevice,
      bridgeHasPermissionRaw,
      bridgeTokenPreview: maskTokenPreview(normalizeToken(bridgeTokenRaw)),
      resolved: {
        isBridgeAvailable: Boolean(bridge || globalDevice),
        canOpenAppSettings: Boolean(bridge?.openNotificationSettings),
        hasPermission,
        fcmTokenPreview: maskTokenPreview(token),
        fcmConfigured: merged.fcmConfigured ?? null,
        notificationPermission: merged.notificationPermission ?? null,
        deviceId: merged.deviceId ?? null,
        appVersion: merged.appVersion ?? null,
        deviceModel: merged.deviceModel ?? null,
      },
    });
  }

  return {
    isBridgeAvailable: Boolean(bridge || globalDevice),
    canOpenAppSettings: Boolean(bridge?.openNotificationSettings),
    deviceInfo: merged,
    fcmToken: token,
    hasPermission,
  };
}

export function useAndroidFcm(session: Session | null) {
  const initial = readBridgeState();
  const [isBridgeAvailable, setIsBridgeAvailable] = useState(initial.isBridgeAvailable);
  const [canOpenAppSettings, setCanOpenAppSettings] = useState(initial.canOpenAppSettings);
  const [deviceInfo, setDeviceInfo] = useState<AndroidDeviceInfo>(initial.deviceInfo);
  const [fcmToken, setFcmToken] = useState(initial.fcmToken);
  const [hasPermission, setHasPermission] = useState(initial.hasPermission);
  const [masterPref, setMasterPref] = useState<boolean>(() => {
    const stored = readLocalMasterPref();
    if (stored !== null) return stored;
    return Boolean(initial.fcmToken && initial.hasPermission);
  });
  const [awaitingToken, setAwaitingToken] = useState(false);
  const [topics, setTopics] = useState<FcmTopicSpec[]>(DEFAULT_TOPICS);
  const [topicEnabled, setTopicEnabled] = useState<Record<string, boolean>>(() => readLocalTopicPrefs());
  const [busyTopicCode, setBusyTopicCode] = useState<string | null>(null);
  const [topicMessage, setTopicMessage] = useState("");
  const [topicError, setTopicError] = useState("");

  const syncedTokenKeyRef = useRef("");
  const pendingMasterOnRef = useRef(false);
  const masterWaitTimerRef = useRef<number | null>(null);
  const openedSettingsRef = useRef(false);
  const userSyncedInSessionRef = useRef(false);
  const resumeTimersRef = useRef<number[]>([]);
  const hasPermissionRef = useRef(initial.hasPermission);
  const masterPrefRef = useRef(masterPref);
  masterPrefRef.current = masterPref;
  const sessionTokenRef = useRef(session?.access_token);
  sessionTokenRef.current = session?.access_token;
  const sessionUserIdRef = useRef(session?.user.id);
  sessionUserIdRef.current = session?.user.id;
  const deviceModelRef = useRef(deviceInfo.deviceModel);
  deviceModelRef.current = deviceInfo.deviceModel;
  const fcmTokenRef = useRef(fcmToken);
  fcmTokenRef.current = fcmToken;
  const topicEnabledRef = useRef(topicEnabled);
  topicEnabledRef.current = topicEnabled;
  const topicsRef = useRef(topics);
  topicsRef.current = topics;
  const pendingTopicRef = useRef<{
    topic: string;
    resolve: (result: { success: boolean; error?: string }) => void;
    timerId: number;
  } | null>(null);

  const hasFcmToken = Boolean(fcmToken);
  const masterEnabled = Boolean(hasFcmToken && hasPermission && masterPref);

  const clearResumeTimers = useCallback(() => {
    for (const timerId of resumeTimersRef.current) {
      window.clearTimeout(timerId);
    }
    resumeTimersRef.current = [];
  }, []);

  const clearMasterWait = useCallback(() => {
    pendingMasterOnRef.current = false;
    if (masterWaitTimerRef.current !== null) {
      window.clearTimeout(masterWaitTimerRef.current);
      masterWaitTimerRef.current = null;
    }
    setAwaitingToken(false);
  }, []);

  const registerTokenIfNeeded = useCallback(async (tokenOverride?: string, modelOverride?: string) => {
    const tokenToUse = tokenOverride ?? fcmTokenRef.current;
    const accessToken = sessionTokenRef.current;
    const userId = sessionUserIdRef.current;
    if (!accessToken || !userId || !tokenToUse) return;
    const syncKey = `${userId}:${tokenToUse}`;
    if (syncedTokenKeyRef.current === syncKey) return;
    syncedTokenKeyRef.current = syncKey;
    try {
      fcmDebugLog("POST /api/fcm/tokens start", {
        tokenPreview: maskTokenPreview(tokenToUse),
        deviceLabel: modelOverride || deviceModelRef.current || "Android WebView",
      });
      await apiRequest<{ ok?: boolean }>("/api/fcm/tokens", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          fcmToken: tokenToUse,
          platform: "android",
          deviceLabel: modelOverride || deviceModelRef.current || "Android WebView",
        }),
      });
      fcmDebugLog("POST /api/fcm/tokens ok");
    } catch (err) {
      syncedTokenKeyRef.current = "";
      fcmDebugWarn("POST /api/fcm/tokens failed", {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }, []);

  const syncSettingsToServer = useCallback(
    async (
      nextMaster: boolean,
      nextTopics: Record<string, boolean>,
      tokenOverride?: string,
      permissionOverride?: boolean,
      modelOverride?: string,
    ) => {
      const tokenToUse = tokenOverride ?? fcmTokenRef.current;
      const accessToken = sessionTokenRef.current;
      if (!accessToken || !tokenToUse) {
        fcmDebugWarn("PUT /api/fcm/settings skipped", {
          hasAccessToken: Boolean(accessToken),
          hasToken: Boolean(tokenToUse),
          nextMaster,
        });
        return;
      }
      await registerTokenIfNeeded(tokenToUse, modelOverride);
      const payload = {
        fcmToken: tokenToUse,
        platform: "android",
        deviceLabel: modelOverride || deviceModelRef.current || "Android WebView",
        enabled: nextMaster,
        permissionStatus: (permissionOverride ?? hasPermissionRef.current) ? "granted" : "default",
        topics: nextTopics,
      };
      fcmDebugLog("PUT /api/fcm/settings start", {
        ...payload,
        fcmToken: maskTokenPreview(tokenToUse),
      });
      try {
        await apiRequest<{ ok?: boolean }>("/api/fcm/settings", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(payload),
        });
        fcmDebugLog("PUT /api/fcm/settings ok", { enabled: nextMaster });
      } catch (err) {
        fcmDebugWarn("PUT /api/fcm/settings failed", {
          message: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
    [registerTokenIfNeeded],
  );

  const subscribeEnabledTopicsOnBridge = useCallback(() => {
    const bridge = window.AuctionQuizApp;
    if (!bridge?.subscribeTopic) return;
    for (const topic of topicsRef.current) {
      if (topicEnabledRef.current[topic.code]) {
        try {
          bridge.subscribeTopic(topic.fcmTopic || topic.code);
        } catch {
          // Ignore per-topic restore error.
        }
      }
    }
  }, []);

  const syncFromBridge = useCallback(
    (options?: { fromResume?: boolean; fromManual?: boolean }) => {
      const prevGranted = hasPermissionRef.current;
      const next = readBridgeState();
      hasPermissionRef.current = next.hasPermission;
      if (next.deviceInfo.deviceModel) {
        deviceModelRef.current = next.deviceInfo.deviceModel;
      }
      if (next.fcmToken) {
        fcmTokenRef.current = next.fcmToken;
      }

      setIsBridgeAvailable(next.isBridgeAvailable);
      setCanOpenAppSettings(next.canOpenAppSettings);
      setDeviceInfo(next.deviceInfo);
      setFcmToken(next.fcmToken);
      setHasPermission(next.hasPermission);

      const justGranted =
        next.hasPermission && (!prevGranted || openedSettingsRef.current || Boolean(options?.fromManual));
      const justRevoked = !next.hasPermission && prevGranted;

      fcmDebugLog("syncFromBridge", {
        options: options ?? {},
        prevGranted,
        nowGranted: next.hasPermission,
        openedSettings: openedSettingsRef.current,
        localMasterPref: readLocalMasterPref(),
        masterPrefRef: masterPrefRef.current,
        hasToken: Boolean(next.fcmToken),
        justGranted,
        justRevoked,
      });

      if (justGranted) {
        openedSettingsRef.current = false;
        clearResumeTimers();
        if (next.fcmToken) {
          userSyncedInSessionRef.current = true;
          clearMasterWait();
          setMasterPref(true);
          saveLocalMasterPref(true);
          masterPrefRef.current = true;
          subscribeEnabledTopicsOnBridge();
          setTopicError("");
          if (options?.fromResume || options?.fromManual) {
            setTopicMessage("기기 알림 설정이 확인되어 알림이 켜졌습니다.");
          }
          void syncSettingsToServer(
            true,
            topicEnabledRef.current,
            next.fcmToken,
            true,
            next.deviceInfo.deviceModel,
          ).catch(() => {});
        } else if (next.deviceInfo.fcmConfigured === false) {
          clearMasterWait();
          setTopicMessage("");
          setTopicError(
            "기기 알림 권한은 허용되었으나 앱에 FCM 설정이 없어 토큰이 발급되지 않았습니다. (fcmConfigured: false)",
          );
        } else {
          pendingMasterOnRef.current = true;
          setAwaitingToken(true);
        }
      } else if (justRevoked) {
        openedSettingsRef.current = false;
        clearResumeTimers();
        clearMasterWait();
        if (next.fcmToken && sessionTokenRef.current) {
          void syncSettingsToServer(
            false,
            topicEnabledRef.current,
            next.fcmToken,
            false,
            next.deviceInfo.deviceModel,
          ).catch(() => {});
        }
      } else if (next.hasPermission && next.fcmToken) {
        if (readLocalMasterPref() === null) {
          setMasterPref(true);
          saveLocalMasterPref(true);
          masterPrefRef.current = true;
        }
        if ((options?.fromResume || options?.fromManual) && masterPrefRef.current && sessionTokenRef.current) {
          void syncSettingsToServer(
            true,
            topicEnabledRef.current,
            next.fcmToken,
            true,
            next.deviceInfo.deviceModel,
          ).catch(() => {});
        }
      } else if (options?.fromManual && !next.hasPermission) {
        setTopicMessage("");
        setTopicError("기기 설정에서 아직 알림이 허용되지 않았습니다.");
      } else if (options?.fromManual && next.hasPermission && !next.fcmToken && next.deviceInfo.fcmConfigured === false) {
        setTopicMessage("");
        setTopicError(
          "기기 알림 권한은 허용되었으나 앱에 FCM 설정이 없어 토큰이 발급되지 않았습니다. (fcmConfigured: false)",
        );
      }

      return next;
    },
    [clearMasterWait, clearResumeTimers, subscribeEnabledTopicsOnBridge, syncSettingsToServer],
  );

  const completePendingMasterOn = useCallback(
    (nextToken: string, nextGranted: boolean) => {
      if (!pendingMasterOnRef.current || !nextToken || !nextGranted) return;
      openedSettingsRef.current = false;
      userSyncedInSessionRef.current = true;
      clearResumeTimers();
      clearMasterWait();
      setMasterPref(true);
      saveLocalMasterPref(true);
      masterPrefRef.current = true;

      subscribeEnabledTopicsOnBridge();

      setTopicError("");
      setTopicMessage("전체 알림이 활성화되었습니다. 아래에서 받을 알림을 선택하세요.");
      void syncSettingsToServer(true, topicEnabledRef.current, nextToken, true).catch(() => {});
    },
    [clearMasterWait, clearResumeTimers, subscribeEnabledTopicsOnBridge, syncSettingsToServer],
  );

  useEffect(() => {
    const initialSnap = syncFromBridge();
    if (initialSnap.fcmToken && initialSnap.hasPermission && readLocalMasterPref() === null) {
      setMasterPref(true);
      saveLocalMasterPref(true);
    }

    function handleDeviceReady(event: Event) {
      const detail = (event as CustomEvent<unknown>).detail;
      fcmDebugLog("event:auction-quiz-device-ready", { detail });
      const directDetail = parseDeviceInfo(detail);
      const nestedDevice = parseDeviceInfo((detail as { device?: unknown } | undefined)?.device);
      const incoming = mergeDeviceInfo(directDetail, nestedDevice);
      if (Object.keys(incoming).length > 0) {
        window.__AUCTION_QUIZ_DEVICE__ = mergeDeviceInfo(
          parseDeviceInfo(window.__AUCTION_QUIZ_DEVICE__),
          incoming,
        );
      }
      const next = syncFromBridge();
      if (next.fcmToken && next.hasPermission && pendingMasterOnRef.current) {
        completePendingMasterOn(next.fcmToken, true);
      }
    }

    function handleFcmToken(event: Event) {
      const detail = (event as CustomEvent<{ fcmToken?: string; device?: AndroidDeviceInfo }>).detail;
      fcmDebugLog("event:auction-quiz-fcm-token", {
        fcmTokenPreview: maskTokenPreview(normalizeToken(detail?.fcmToken)),
        device: detail?.device ?? null,
      });
      const incomingDevice = parseDeviceInfo(detail?.device);
      const nextToken = normalizeToken(detail?.fcmToken ?? incomingDevice?.fcmToken);
      if (incomingDevice || nextToken) {
        window.__AUCTION_QUIZ_DEVICE__ = {
          ...(window.__AUCTION_QUIZ_DEVICE__ ?? {}),
          ...(incomingDevice ?? {}),
          ...(nextToken ? { fcmToken: nextToken } : {}),
        };
      }
      const next = syncFromBridge();
      if (next.fcmToken && (next.hasPermission || pendingMasterOnRef.current)) {
        if (!next.hasPermission) {
          hasPermissionRef.current = true;
          setHasPermission(true);
        }
        completePendingMasterOn(next.fcmToken, true);
      }
    }

    function handlePermissionChanged(event: Event) {
      const detail = (event as CustomEvent<{ granted?: boolean; device?: AndroidDeviceInfo }>).detail;
      fcmDebugLog("event:auction-quiz-permission-changed", { detail });
      const incomingDevice = parseDeviceInfo(detail?.device);
      if (incomingDevice || typeof detail?.granted === "boolean") {
        window.__AUCTION_QUIZ_DEVICE__ = {
          ...(window.__AUCTION_QUIZ_DEVICE__ ?? {}),
          ...(incomingDevice ?? {}),
          ...(typeof detail?.granted === "boolean"
            ? { notificationPermission: detail.granted ? "granted" : "denied" }
            : {}),
        };
      }
      const next = syncFromBridge();
      const granted = typeof detail?.granted === "boolean" ? detail.granted : next.hasPermission;
      if (typeof detail?.granted === "boolean") {
        hasPermissionRef.current = detail.granted;
        setHasPermission(detail.granted);
      }

      if (pendingMasterOnRef.current) {
        if (!granted) {
          clearMasterWait();
          setMasterPref(false);
          saveLocalMasterPref(false);
          setTopicMessage("");
          setTopicError("알림 권한이 거부되었습니다. 기기 설정에서 알림 권한을 허용해 주세요.");
        } else if (next.fcmToken) {
          completePendingMasterOn(next.fcmToken, true);
        }
      }
    }

    function handleTopicChanged(event: Event) {
      const detail = (event as CustomEvent<{
        action?: string;
        topic?: string;
        success?: boolean;
        error?: string;
      }>).detail;
      fcmDebugLog("event:auction-quiz-topic-changed", { detail });
      if (!detail?.topic) return;

      const pending = pendingTopicRef.current;
      if (pending && pending.topic === detail.topic) {
        window.clearTimeout(pending.timerId);
        pendingTopicRef.current = null;
        pending.resolve({
          success: detail.success !== false,
          error: detail.error,
        });
        return;
      }

      if (detail.success !== false && (detail.action === "subscribe" || detail.action === "unsubscribe")) {
        const nextChecked = detail.action === "subscribe";
        const matched = topicsRef.current.find(
          (item) => item.fcmTopic === detail.topic || item.code === detail.topic,
        );
        const key = matched?.code ?? detail.topic;
        setTopicEnabled((prev) => {
          const next = { ...prev, [key]: nextChecked };
          saveLocalTopicPrefs(next);
          return next;
        });
      }
    }

    window.addEventListener("auction-quiz-device-ready", handleDeviceReady);
    window.addEventListener("auction-quiz-fcm-token", handleFcmToken);
    window.addEventListener("auction-quiz-permission-changed", handlePermissionChanged);
    window.addEventListener("auction-quiz-topic-changed", handleTopicChanged);

    return () => {
      window.removeEventListener("auction-quiz-device-ready", handleDeviceReady);
      window.removeEventListener("auction-quiz-fcm-token", handleFcmToken);
      window.removeEventListener("auction-quiz-permission-changed", handlePermissionChanged);
      window.removeEventListener("auction-quiz-topic-changed", handleTopicChanged);
    };
  }, [clearMasterWait, completePendingMasterOn, syncFromBridge]);

  useEffect(() => {
    function handleAppResume(event: Event) {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      fcmDebugLog("handleAppResume", {
        eventType: event.type,
        visibilityState: typeof document !== "undefined" ? document.visibilityState : "unknown",
        openedSettings: openedSettingsRef.current,
      });
      const next = syncFromBridge({ fromResume: true });
      if (
        openedSettingsRef.current ||
        (!next.hasPermission && openedSettingsRef.current) ||
        (next.hasPermission && !next.fcmToken && next.deviceInfo.fcmConfigured !== false)
      ) {
        clearResumeTimers();
        for (const delay of [350, 1200]) {
          const timerId = window.setTimeout(() => {
            if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
            fcmDebugLog("handleAppResume:delayedPoll", { delayMs: delay });
            syncFromBridge({ fromResume: true });
          }, delay);
          resumeTimersRef.current.push(timerId);
        }
      }
    }

    if (typeof window !== "undefined" && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleAppResume);
      window.addEventListener("focus", handleAppResume);
      window.addEventListener("pageshow", handleAppResume);
      return () => {
        clearResumeTimers();
        document.removeEventListener("visibilitychange", handleAppResume);
        window.removeEventListener("focus", handleAppResume);
        window.removeEventListener("pageshow", handleAppResume);
      };
    }
  }, [clearResumeTimers, syncFromBridge]);

  useEffect(() => {
    void apiRequest<{ ok?: boolean; topics?: FcmTopicSpec[] }>("/api/fcm/topics?activeOnly=true")
      .then((data) => {
        if (!Array.isArray(data.topics) || !data.topics.length) return;
        const sorted = data.topics
          .slice()
          .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99))
          .map((item) => ({
            ...item,
            description: String(item.description || "")
              .replace(/\s*\(FCM[^)]*\)\s*/gi, "")
              .trim(),
          }));
        setTopics(sorted);
      })
      .catch(() => {
        // Keep default topic definitions if offline.
      });
  }, []);

  useEffect(() => {
    if (!session?.access_token) {
      syncedTokenKeyRef.current = "";
      return;
    }

    void apiRequest<{ ok?: boolean; enabled?: boolean; topics?: Record<string, boolean> }>("/api/fcm/settings", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((data) => {
        fcmDebugLog("GET /api/fcm/settings ok", {
          enabled: data.enabled,
          topics: data.topics,
          skippedMasterOverwrite:
            userSyncedInSessionRef.current || openedSettingsRef.current || pendingMasterOnRef.current,
        });
        if (
          typeof data.enabled === "boolean" &&
          !userSyncedInSessionRef.current &&
          !openedSettingsRef.current &&
          !pendingMasterOnRef.current
        ) {
          setMasterPref(data.enabled);
          saveLocalMasterPref(data.enabled);
          masterPrefRef.current = data.enabled;
        }
        if (data.topics && typeof data.topics === "object") {
          setTopicEnabled((prev) => {
            const next = { ...prev };
            for (const [key, value] of Object.entries(data.topics ?? {})) {
              if (typeof value === "boolean") next[key] = value;
            }
            saveLocalTopicPrefs(next);
            return next;
          });
        }
      })
      .catch((err) => {
        fcmDebugWarn("GET /api/fcm/settings failed", {
          message: err instanceof Error ? err.message : String(err),
        });
      });
  }, [session?.access_token]);

  useEffect(() => {
    if (!session?.access_token || !fcmToken) return;
    const syncKey = `${session.user.id}:${fcmToken}`;
    if (syncedTokenKeyRef.current === syncKey) return;
    syncedTokenKeyRef.current = syncKey;

    void apiRequest<{ ok?: boolean }>("/api/fcm/tokens", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        fcmToken,
        platform: "android",
        deviceLabel: deviceInfo.deviceModel || "Android WebView",
      }),
    }).catch(() => {
      syncedTokenKeyRef.current = "";
    });
  }, [deviceInfo.deviceModel, fcmToken, session?.access_token, session?.user.id]);

  function toggleMaster(nextChecked: boolean) {
    userSyncedInSessionRef.current = true;
    setTopicError("");
    setTopicMessage("");
    const bridge = window.AuctionQuizApp;

    if (!nextChecked) {
      clearMasterWait();
      setMasterPref(false);
      saveLocalMasterPref(false);

      if (bridge?.unsubscribeTopic) {
        for (const topic of topics) {
          if (topicEnabled[topic.code]) {
            try {
              bridge.unsubscribeTopic(topic.fcmTopic || topic.code);
            } catch {
              // Best-effort unsubscribe when turning master off.
            }
          }
        }
      }

      if (session?.access_token && fcmToken) {
        void syncSettingsToServer(false, topicEnabled).catch(() => {});
      }
      setTopicMessage("전체 알림을 껐습니다.");
      return;
    }

    if (!isBridgeAvailable || !bridge) {
      setTopicError("안드로이드 앱과 연결되지 않아 알림을 설정할 수 없습니다.");
      return;
    }

    const latest = syncFromBridge();
    if (latest.hasPermission && latest.fcmToken) {
      clearMasterWait();
      setMasterPref(true);
      saveLocalMasterPref(true);

      if (bridge.subscribeTopic) {
        for (const topic of topics) {
          if (topicEnabled[topic.code]) {
            try {
              bridge.subscribeTopic(topic.fcmTopic || topic.code);
            } catch {
              // Ignore per-topic restore error.
            }
          }
        }
      }

      if (session?.access_token) {
        void syncSettingsToServer(true, topicEnabled, latest.fcmToken, true).catch(() => {});
      }
      setTopicMessage("전체 알림이 켜졌습니다.");
      return;
    }

    if (latest.hasPermission && !latest.fcmToken && latest.deviceInfo.fcmConfigured === false) {
      clearMasterWait();
      setTopicError(
        "기기 알림 권한은 허용되었으나 앱에 FCM 설정이 없어 토큰이 발급되지 않았습니다. (fcmConfigured: false)",
      );
      return;
    }

    pendingMasterOnRef.current = true;
    setAwaitingToken(true);
    if (masterWaitTimerRef.current !== null) {
      window.clearTimeout(masterWaitTimerRef.current);
    }
    masterWaitTimerRef.current = window.setTimeout(() => {
      if (!pendingMasterOnRef.current) return;
      clearMasterWait();
      setTopicError("안드로이드 앱과 알림 연결이 지연되고 있습니다. 알림 권한을 확인한 뒤 다시 시도해 주세요.");
    }, 15000);

    if (!latest.hasPermission && !bridge.requestNotificationPermission) {
      clearMasterWait();
      setTopicError("앱에서 알림 권한 요청 기능을 지원하지 않습니다.");
      return;
    }

    if (bridge.requestNotificationPermission) {
      try {
        bridge.requestNotificationPermission();
      } catch (caught) {
        clearMasterWait();
        setTopicError(caught instanceof Error ? caught.message : "알림 권한 요청에 실패했습니다.");
      }
    }
  }

  function openAppNotificationSettings() {
    setTopicError("");
    const bridge = window.AuctionQuizApp;
    fcmDebugLog("openAppNotificationSettings", { hasMethod: Boolean(bridge?.openNotificationSettings) });
    if (!bridge?.openNotificationSettings) return;
    openedSettingsRef.current = true;
    try {
      bridge.openNotificationSettings();
    } catch (caught) {
      openedSettingsRef.current = false;
      setTopicError(caught instanceof Error ? caught.message : "기기 알림 설정을 열지 못했습니다.");
    }
  }

  async function toggleTopic(topicSpec: FcmTopicSpec, nextChecked: boolean) {
    const topicCode = topicSpec.code;
    const bridgeTopic = topicSpec.fcmTopic || topicSpec.code;
    if (!masterEnabled || !fcmToken) {
      setTopicError("안드로이드 앱과 알림 연결을 먼저 완료해 주세요.");
      return;
    }
    const bridge = window.AuctionQuizApp;
    if (!bridge || (nextChecked ? !bridge.subscribeTopic : !bridge.unsubscribeTopic)) {
      setTopicError("안드로이드 앱과 알림 설정 동기화를 지원하지 않습니다.");
      return;
    }

    if (pendingTopicRef.current) {
      window.clearTimeout(pendingTopicRef.current.timerId);
      pendingTopicRef.current = null;
    }

    setBusyTopicCode(topicCode);
    setTopicError("");
    setTopicMessage("");

    try {
      const bridgeResult = await new Promise<{ success: boolean; error?: string }>((resolve) => {
        const timerId = window.setTimeout(() => {
          if (pendingTopicRef.current?.topic === bridgeTopic) {
            pendingTopicRef.current = null;
            resolve({ success: false, error: "앱 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요." });
          }
        }, 8000);

        pendingTopicRef.current = {
          topic: bridgeTopic,
          resolve,
          timerId,
        };

        try {
          if (nextChecked) {
            bridge.subscribeTopic?.(bridgeTopic);
          } else {
            bridge.unsubscribeTopic?.(bridgeTopic);
          }
        } catch (caught) {
          window.clearTimeout(timerId);
          pendingTopicRef.current = null;
          resolve({
            success: false,
            error: caught instanceof Error ? caught.message : "알림 토픽 요청에 실패했습니다.",
          });
        }
      });

      if (!bridgeResult.success) {
        throw new Error(bridgeResult.error || "알림 토픽 설정에 실패했습니다.");
      }

      const nextPrefs = { ...topicEnabled, [topicCode]: nextChecked };
      setTopicEnabled(nextPrefs);
      saveLocalTopicPrefs(nextPrefs);

      if (session?.access_token) {
        await syncSettingsToServer(true, nextPrefs);
      }

      setTopicMessage(
        nextChecked
          ? `${topicSpec.label}을 켰습니다.`
          : `${topicSpec.label}을 껐습니다.`,
      );
    } catch (caught) {
      setTopicError(caught instanceof Error ? caught.message : "알림 설정 변경에 실패했습니다.");
    } finally {
      setBusyTopicCode(null);
    }
  }

  return {
    isBridgeAvailable,
    canOpenAppSettings,
    deviceInfo,
    fcmToken,
    hasFcmToken,
    hasPermission,
    masterEnabled,
    awaitingToken,
    topics,
    topicEnabled,
    busyTopicCode,
    topicMessage,
    topicError,
    toggleMaster,
    openAppNotificationSettings,
    refreshPermission: syncFromBridge,
    toggleTopic: (topicSpec: FcmTopicSpec, nextChecked: boolean) => void toggleTopic(topicSpec, nextChecked),
  };
}
