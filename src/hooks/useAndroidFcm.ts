import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "../api";

export type NotificationChannelStatus = {
  fcmTopic: string;
  channelId?: string;
  name?: string;
  enabled: boolean;
  importance?: number;
};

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
  notificationChannels?: NotificationChannelStatus[] | unknown;
  isOnline?: boolean;
  networkType?: string;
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
    if (Array.isArray(value) && value.length === 0 && Array.isArray((merged as Record<string, unknown>)[key]) && ((merged as Record<string, unknown>)[key] as unknown[]).length > 0) {
      continue;
    }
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

function normalizeChannelKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function extractChannelEnabledValue(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") return parsePermissionFlag(raw);
  if (raw && typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    const direct =
      parsePermissionFlag(record.enabled) ??
      parsePermissionFlag(record.allowed) ??
      parsePermissionFlag(record.granted) ??
      parsePermissionFlag(record.isEnabled);
    if (direct !== null) return direct;
    if (typeof record.blocked === "boolean") return !record.blocked;
    if (typeof record.isBlocked === "boolean") return !record.isBlocked;
    if (typeof record.importance === "number") return record.importance > 0;
  }
  return null;
}

function matchTopicCode(candidateRaw: string, topics: FcmTopicSpec[]): string | null {
  const candidate = normalizeChannelKey(candidateRaw);
  if (!candidate) return null;

  for (const topic of topics) {
    const codeKey = normalizeChannelKey(topic.code);
    const fcmKey = normalizeChannelKey(topic.fcmTopic || "");
    if (candidate === codeKey || (fcmKey && candidate === fcmKey)) {
      return topic.code;
    }
  }

  // Match compound channel IDs (e.g. "auction_quiz_today_question", "channel_comment") longest-key first.
  const ordered = topics
    .slice()
    .sort((a, b) => Math.max(b.code.length, (b.fcmTopic || "").length) - Math.max(a.code.length, (a.fcmTopic || "").length));
  for (const topic of ordered) {
    const keys = [normalizeChannelKey(topic.code), normalizeChannelKey(topic.fcmTopic || "")].filter(Boolean);
    for (const key of keys) {
      if (
        candidate.endsWith(`_${key}`) ||
        candidate.startsWith(`${key}_`) ||
        candidate.includes(`_${key}_`)
      ) {
        return topic.code;
      }
    }
  }
  return null;
}

function extractChannelPrefs(rawChannels: unknown, topics: FcmTopicSpec[]): Record<string, boolean> {
  if (!rawChannels || typeof rawChannels !== "object") return {};
  const result: Record<string, boolean> = {};

  if (Array.isArray(rawChannels)) {
    for (const item of rawChannels) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const enabled = extractChannelEnabledValue(record);
      if (enabled === null) continue;
      const candidateFields = [
        record.code,
        record.topic,
        record.fcmTopic,
        record.topicCode,
        record.channelKey,
        record.id,
        record.channelId,
      ];
      for (const field of candidateFields) {
        if (typeof field !== "string") continue;
        const matched = matchTopicCode(field, topics);
        if (matched) {
          result[matched] = enabled;
          break;
        }
      }
    }
    return result;
  }

  for (const [key, value] of Object.entries(rawChannels as Record<string, unknown>)) {
    const enabled = extractChannelEnabledValue(value);
    if (enabled === null) continue;
    let matched = matchTopicCode(key, topics);
    if (!matched && value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      for (const field of [record.code, record.topic, record.fcmTopic, record.topicCode, record.id, record.channelId]) {
        if (typeof field !== "string") continue;
        matched = matchTopicCode(field, topics);
        if (matched) break;
      }
    }
    if (matched) {
      result[matched] = enabled;
    }
  }
  return result;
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
      notificationPermission: hasPermission ? "granted" : "denied",
    };
  }

  const summaryLogKey = JSON.stringify({
    isBridgeAvailable: Boolean(bridge || globalDevice),
    hasPermission,
    tokenLen: token.length,
    fcmConfigured: merged.fcmConfigured ?? null,
    notificationPermission: merged.notificationPermission ?? null,
    notificationChannels: merged.notificationChannels ?? null,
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
        canRequestPermission: Boolean(bridge?.requestNotificationPermission),
        hasPermission,
        fcmTokenPreview: maskTokenPreview(token),
        fcmConfigured: merged.fcmConfigured ?? null,
        notificationPermission: merged.notificationPermission ?? null,
        notificationChannels: merged.notificationChannels ?? null,
        deviceId: merged.deviceId ?? null,
        appVersion: merged.appVersion ?? null,
        deviceModel: merged.deviceModel ?? null,
      },
    });
  }

  return {
    isBridgeAvailable: Boolean(bridge || globalDevice),
    canOpenAppSettings: Boolean(bridge?.openNotificationSettings),
    canRequestPermission: Boolean(bridge?.requestNotificationPermission),
    deviceInfo: merged,
    fcmToken: token,
    hasPermission,
  };
}

export function useAndroidFcm(session: Session | null) {
  const initial = readBridgeState();
  const initialChannelPrefs = extractChannelPrefs(initial.deviceInfo.notificationChannels, DEFAULT_TOPICS);
  const [isBridgeAvailable, setIsBridgeAvailable] = useState(initial.isBridgeAvailable);
  const [canOpenAppSettings, setCanOpenAppSettings] = useState(initial.canOpenAppSettings);
  const [canRequestPermission, setCanRequestPermission] = useState(initial.canRequestPermission);
  const [deviceInfo, setDeviceInfo] = useState<AndroidDeviceInfo>(initial.deviceInfo);
  const [fcmToken, setFcmToken] = useState(initial.fcmToken);
  const [hasPermission, setHasPermission] = useState(initial.hasPermission);
  const [backendSynced, setBackendSynced] = useState(false);
  const [topics, setTopics] = useState<FcmTopicSpec[]>(DEFAULT_TOPICS);
  const [topicEnabled, setTopicEnabled] = useState<Record<string, boolean>>(() => ({
    ...readLocalTopicPrefs(),
    ...initialChannelPrefs,
  }));
  const [hasChannelStatus, setHasChannelStatus] = useState(Object.keys(initialChannelPrefs).length > 0);
  const [topicMessage, setTopicMessage] = useState("");
  const [topicError, setTopicError] = useState("");

  const syncedTokenKeyRef = useRef("");
  const syncedSettingsKeyRef = useRef("");
  const lastSyncedBridgeTopicsKeyRef = useRef("");
  const channelOverridesRef = useRef<Record<string, boolean>>(initialChannelPrefs);
  const openedSettingsRef = useRef(false);
  const resumeTimersRef = useRef<number[]>([]);
  const hasPermissionRef = useRef(initial.hasPermission);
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

  const hasFcmToken = Boolean(fcmToken);
  const masterEnabled = Boolean(isBridgeAvailable && hasPermission);

  const clearResumeTimers = useCallback(() => {
    for (const timerId of resumeTimersRef.current) {
      window.clearTimeout(timerId);
    }
    resumeTimersRef.current = [];
  }, []);

  const buildEffectiveTopics = useCallback(
    (granted: boolean, topicPrefsOverride?: Record<string, boolean>) => {
      const prefs = topicPrefsOverride ?? topicEnabledRef.current;
      const result: Record<string, boolean> = {};
      for (const topic of topicsRef.current) {
        const saved = prefs[topic.code];
        result[topic.code] = granted ? (typeof saved === "boolean" ? saved : topic.defaultEnabled !== false) : false;
      }
      return result;
    },
    [],
  );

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
      granted: boolean,
      tokenOverride?: string,
      modelOverride?: string,
      force = false,
      topicPrefsOverride?: Record<string, boolean>,
    ) => {
      const tokenToUse = tokenOverride ?? fcmTokenRef.current;
      const accessToken = sessionTokenRef.current;
      const userId = sessionUserIdRef.current;
      if (!accessToken || !tokenToUse || !userId) {
        fcmDebugWarn("PUT /api/fcm/settings skipped", {
          hasAccessToken: Boolean(accessToken),
          hasToken: Boolean(tokenToUse),
          granted,
        });
        return false;
      }

      const nextTopics = buildEffectiveTopics(granted, topicPrefsOverride);
      const settingsKey = `${userId}:${tokenToUse}:${granted ? "1" : "0"}:${JSON.stringify(nextTopics)}`;
      if (!force && syncedSettingsKeyRef.current === settingsKey) {
        setBackendSynced(true);
        return true;
      }

      await registerTokenIfNeeded(tokenToUse, modelOverride);
      const payload = {
        fcmToken: tokenToUse,
        platform: "android",
        deviceLabel: modelOverride || deviceModelRef.current || "Android WebView",
        enabled: granted,
        permissionStatus: granted ? "granted" : "default",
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
        syncedSettingsKeyRef.current = settingsKey;
        setBackendSynced(true);
        fcmDebugLog("PUT /api/fcm/settings ok", { enabled: granted, topics: nextTopics });
        return true;
      } catch (err) {
        setBackendSynced(false);
        fcmDebugWarn("PUT /api/fcm/settings failed", {
          message: err instanceof Error ? err.message : String(err),
        });
        return false;
      }
    },
    [buildEffectiveTopics, registerTokenIfNeeded],
  );

  const syncTopicsOnBridge = useCallback(
    (granted: boolean, topicPrefsOverride?: Record<string, boolean>) => {
      const bridge = window.AuctionQuizApp;
      if (!bridge) return;
      const effective = buildEffectiveTopics(granted, topicPrefsOverride);
      const nextKey = `${granted ? "1" : "0"}:${JSON.stringify(effective)}`;
      if (lastSyncedBridgeTopicsKeyRef.current === nextKey) return;
      lastSyncedBridgeTopicsKeyRef.current = nextKey;

      for (const topic of topicsRef.current) {
        const bridgeTopic = topic.fcmTopic || topic.code;
        try {
          if (granted && effective[topic.code]) {
            bridge.subscribeTopic?.(bridgeTopic);
          } else {
            bridge.unsubscribeTopic?.(bridgeTopic);
          }
        } catch {
          // Ignore per-topic bridge sync errors.
        }
      }
    },
    [buildEffectiveTopics],
  );

  const syncFromBridge = useCallback(
    (options?: { fromResume?: boolean }) => {
      const prevGranted = hasPermissionRef.current;
      const next = readBridgeState();
      hasPermissionRef.current = next.hasPermission;
      if (next.deviceInfo.deviceModel) {
        deviceModelRef.current = next.deviceInfo.deviceModel;
      }
      if (next.fcmToken) {
        fcmTokenRef.current = next.fcmToken;
      }

      const channelPrefs = extractChannelPrefs(next.deviceInfo.notificationChannels, topicsRef.current);
      const hasChannels = Object.keys(channelPrefs).length > 0;
      channelOverridesRef.current = channelPrefs;
      setHasChannelStatus(hasChannels);

      let mergedTopicPrefs = topicEnabledRef.current;
      let channelsChanged = false;
      if (hasChannels) {
        const updatedPrefs = { ...topicEnabledRef.current };
        for (const [code, enabled] of Object.entries(channelPrefs)) {
          if (updatedPrefs[code] !== enabled) {
            channelsChanged = true;
          }
          updatedPrefs[code] = enabled;
        }
        mergedTopicPrefs = updatedPrefs;
        if (channelsChanged) {
          topicEnabledRef.current = updatedPrefs;
          setTopicEnabled(updatedPrefs);
          saveLocalTopicPrefs(updatedPrefs);
        }
      }

      setIsBridgeAvailable(next.isBridgeAvailable);
      setCanOpenAppSettings(next.canOpenAppSettings);
      setCanRequestPermission(next.canRequestPermission);
      setDeviceInfo(next.deviceInfo);
      setFcmToken(next.fcmToken);
      setHasPermission(next.hasPermission);

      const justGranted = next.hasPermission && (!prevGranted || openedSettingsRef.current);
      const justRevoked = !next.hasPermission && prevGranted;

      fcmDebugLog("syncFromBridge", {
        options: options ?? {},
        prevGranted,
        nowGranted: next.hasPermission,
        openedSettings: openedSettingsRef.current,
        hasToken: Boolean(next.fcmToken),
        fcmConfigured: next.deviceInfo.fcmConfigured ?? null,
        channelPrefs: hasChannels ? channelPrefs : null,
        channelsChanged,
        justGranted,
        justRevoked,
      });

      if (next.hasPermission) {
        if (justGranted) {
          openedSettingsRef.current = false;
          clearResumeTimers();
        }
        if (next.fcmToken) {
          syncTopicsOnBridge(true, mergedTopicPrefs);
          setTopicError("");
          void syncSettingsToServer(
            true,
            next.fcmToken,
            next.deviceInfo.deviceModel,
            false,
            mergedTopicPrefs,
          ).then((synced) => {
            if ((justGranted || channelsChanged) && synced) {
              setTopicMessage("안드로이드 OS 알림 설정이 서버와 동기화되었습니다.");
            }
          });
        } else {
          setBackendSynced(false);
          setTopicError("");
          if (justGranted || channelsChanged) {
            setTopicMessage(
              next.deviceInfo.fcmConfigured === false
                ? "안드로이드 OS 알림 설정이 반영되었습니다. (앱 FCM 미설정 상태)"
                : "안드로이드 OS 알림이 허용되어 있습니다. 푸시 토큰 확인 시 서버에 동기화됩니다.",
            );
          }
        }
      } else {
        if (justRevoked || channelsChanged) {
          if (justRevoked) {
            openedSettingsRef.current = false;
            clearResumeTimers();
          }
          syncTopicsOnBridge(false, mergedTopicPrefs);
        }
        if (next.fcmToken && (justRevoked || channelsChanged)) {
          void syncSettingsToServer(
            false,
            next.fcmToken,
            next.deviceInfo.deviceModel,
            false,
            mergedTopicPrefs,
          );
        } else if (!next.fcmToken) {
          setBackendSynced(false);
        }
      }

      return next;
    },
    [clearResumeTimers, syncSettingsToServer, syncTopicsOnBridge],
  );

  useEffect(() => {
    syncFromBridge();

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
      syncFromBridge();
    }

    function handleFcmToken(event: Event) {
      const detail = (event as CustomEvent<{
        fcmToken?: string;
        notificationChannels?: unknown;
        device?: AndroidDeviceInfo;
      }>).detail;
      fcmDebugLog("event:auction-quiz-fcm-token", {
        fcmTokenPreview: maskTokenPreview(normalizeToken(detail?.fcmToken)),
        device: detail?.device ?? null,
      });
      const incomingDevice = parseDeviceInfo(detail?.device);
      const nextToken = normalizeToken(detail?.fcmToken ?? incomingDevice?.fcmToken);
      const nextChannels = detail?.notificationChannels ?? incomingDevice?.notificationChannels;
      if (incomingDevice || nextToken || nextChannels !== undefined) {
        window.__AUCTION_QUIZ_DEVICE__ = {
          ...(window.__AUCTION_QUIZ_DEVICE__ ?? {}),
          ...(incomingDevice ?? {}),
          ...(nextToken ? { fcmToken: nextToken } : {}),
          ...(nextChannels !== undefined ? { notificationChannels: nextChannels } : {}),
        };
      }
      syncFromBridge();
    }

    function handlePermissionChanged(event: Event) {
      const detail = (event as CustomEvent<{
        granted?: boolean;
        notificationPermission?: string | boolean;
        notificationChannels?: unknown;
        device?: AndroidDeviceInfo;
      }>).detail;
      fcmDebugLog("event:auction-quiz-permission-changed", { detail });
      const incomingDevice = parseDeviceInfo(detail?.device);
      const grantedFlag =
        typeof detail?.granted === "boolean"
          ? detail.granted
          : parsePermissionFlag(detail?.notificationPermission);
      const nextChannels = detail?.notificationChannels ?? incomingDevice?.notificationChannels;
      if (incomingDevice || grantedFlag !== null || nextChannels !== undefined) {
        window.__AUCTION_QUIZ_DEVICE__ = {
          ...(window.__AUCTION_QUIZ_DEVICE__ ?? {}),
          ...(incomingDevice ?? {}),
          ...(grantedFlag !== null
            ? { notificationPermission: grantedFlag ? "granted" : "denied" }
            : {}),
          ...(nextChannels !== undefined ? { notificationChannels: nextChannels } : {}),
        };
      }
      syncFromBridge();
    }

    function handleTopicChanged(event: Event) {
      const detail = (event as CustomEvent<{
        action?: string;
        topic?: string;
        success?: boolean;
        error?: string | null;
      }>).detail;
      if (detail?.success === false) {
        fcmDebugWarn("event:auction-quiz-topic-changed failed", { detail });
        return;
      }
      fcmDebugLog("event:auction-quiz-topic-changed", { detail });
      if (!detail?.topic) return;
      if (detail.action === "subscribe" || detail.action === "unsubscribe") {
        const nextChecked = detail.action === "subscribe";
        const matched = topicsRef.current.find(
          (item) => item.fcmTopic === detail.topic || item.code === detail.topic,
        );
        const key = matched?.code ?? detail.topic;
        if (typeof channelOverridesRef.current[key] === "boolean") {
          return;
        }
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
  }, [syncFromBridge]);

  useEffect(() => {
    function handleAppResume(event: Event) {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      fcmDebugLog("handleAppResume", {
        eventType: event.type,
        visibilityState: typeof document !== "undefined" ? document.visibilityState : "unknown",
        openedSettings: openedSettingsRef.current,
      });
      const next = syncFromBridge({ fromResume: true });
      if (openedSettingsRef.current || (next.hasPermission && !next.fcmToken && next.deviceInfo.fcmConfigured !== false)) {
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
        topicsRef.current = sorted;
        setTopics(sorted);
        syncFromBridge();
      })
      .catch(() => {
        // Keep default topic definitions if offline.
      });
  }, [syncFromBridge]);

  useEffect(() => {
    if (!session?.access_token) {
      syncedTokenKeyRef.current = "";
      syncedSettingsKeyRef.current = "";
      setBackendSynced(false);
      return;
    }

    if (fcmToken) {
      void syncSettingsToServer(hasPermission, fcmToken, deviceInfo.deviceModel, false);
    }

    void apiRequest<{ ok?: boolean; enabled?: boolean; topics?: Record<string, boolean> }>("/api/fcm/settings", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((data) => {
        fcmDebugLog("GET /api/fcm/settings ok", {
          enabled: data.enabled,
          topics: data.topics,
        });
        if (data.topics && typeof data.topics === "object") {
          setTopicEnabled((prev) => {
            const next = { ...prev };
            for (const [key, value] of Object.entries(data.topics ?? {})) {
              if (typeof value === "boolean" && typeof channelOverridesRef.current[key] !== "boolean") {
                next[key] = value;
              }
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
  }, [deviceInfo.deviceModel, fcmToken, hasPermission, session?.access_token, syncSettingsToServer]);

  function openAppNotificationSettings() {
    setTopicError("");
    setTopicMessage("");
    const bridge = window.AuctionQuizApp;
    fcmDebugLog("openAppNotificationSettings", {
      hasOpenSettings: Boolean(bridge?.openNotificationSettings),
      hasRequestPermission: Boolean(bridge?.requestNotificationPermission),
      hasPermission: hasPermissionRef.current,
    });
    if (bridge?.openNotificationSettings) {
      openedSettingsRef.current = true;
      try {
        bridge.openNotificationSettings();
      } catch (caught) {
        openedSettingsRef.current = false;
        setTopicError(caught instanceof Error ? caught.message : "기기 알림 설정을 열지 못했습니다.");
      }
      return;
    }
    if (!hasPermissionRef.current && bridge?.requestNotificationPermission) {
      openedSettingsRef.current = true;
      try {
        bridge.requestNotificationPermission();
      } catch (caught) {
        openedSettingsRef.current = false;
        setTopicError(caught instanceof Error ? caught.message : "알림 권한 요청에 실패했습니다.");
      }
    }
  }

  return {
    isBridgeAvailable,
    canOpenAppSettings,
    canRequestPermission,
    deviceInfo,
    fcmToken,
    hasFcmToken,
    hasPermission,
    masterEnabled,
    backendSynced,
    hasChannelStatus,
    topics,
    topicEnabled,
    topicMessage,
    topicError,
    openAppNotificationSettings,
    refreshPermission: syncFromBridge,
  };
}
