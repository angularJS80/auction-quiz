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
  notificationPermission?: string | boolean | null;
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
  getDeviceId?: () => string;
  getDeviceInfo?: () => string | AndroidDeviceInfo;
  getFcmToken?: () => string | null | undefined;
  hasNotificationPermission?: () => boolean;
  requestNotificationPermission?: () => void;
  subscribeTopic?: (topic: string) => void;
  unsubscribeTopic?: (topic: string) => void;
  openNotificationSettings?: () => void;
};

declare global {
  interface Window {
    AuctionQuizApp?: AuctionQuizBridge;
    __AUCTION_QUIZ_DEVICE__?: AndroidDeviceInfo;
  }
}

const LOCAL_TOPICS_KEY = "auction_quiz_fcm_topics_v1";

const DEFAULT_COMMENT_TOPIC: FcmTopicSpec = {
  code: "comment",
  fcmTopic: "comment",
  label: "의견·답변 알림",
  description: "문항에 새로운 의견·답변이 등록되었을 때 알림을 받습니다.",
  category: "community",
  defaultEnabled: true,
  consentRequired: true,
  active: true,
  sortOrder: 1,
};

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

function readBridgeState() {
  const bridge = window.AuctionQuizApp;
  const globalDevice = parseDeviceInfo(window.__AUCTION_QUIZ_DEVICE__);
  let bridgeDevice: AndroidDeviceInfo | null = null;
  try {
    bridgeDevice = parseDeviceInfo(bridge?.getDeviceInfo?.());
  } catch {
    bridgeDevice = null;
  }

  const merged: AndroidDeviceInfo = {
    ...(globalDevice ?? {}),
    ...(bridgeDevice ?? {}),
  };

  if (!merged.deviceId && bridge?.getDeviceId) {
    try {
      const id = bridge.getDeviceId();
      if (id) merged.deviceId = id;
    } catch {
      // Ignore bridge getter errors.
    }
  }

  let token = normalizeToken(merged.fcmToken);
  if (!token && bridge?.getFcmToken) {
    try {
      token = normalizeToken(bridge.getFcmToken());
    } catch {
      token = "";
    }
  }
  if (token) merged.fcmToken = token;

  let hasPermission =
    merged.notificationPermission === true || merged.notificationPermission === "granted";
  if (bridge?.hasNotificationPermission) {
    try {
      hasPermission = Boolean(bridge.hasNotificationPermission());
    } catch {
      // Keep fallback value.
    }
  }

  return {
    isBridgeAvailable: Boolean(bridge || globalDevice),
    deviceInfo: merged,
    fcmToken: token,
    hasPermission,
  };
}

export function useAndroidFcm(session: Session | null) {
  const initial = readBridgeState();
  const [isBridgeAvailable, setIsBridgeAvailable] = useState(initial.isBridgeAvailable);
  const [deviceInfo, setDeviceInfo] = useState<AndroidDeviceInfo>(initial.deviceInfo);
  const [fcmToken, setFcmToken] = useState(initial.fcmToken);
  const [hasPermission, setHasPermission] = useState(initial.hasPermission);
  const [commentTopic, setCommentTopic] = useState<FcmTopicSpec>(DEFAULT_COMMENT_TOPIC);
  const [topicEnabled, setTopicEnabled] = useState<Record<string, boolean>>(() => readLocalTopicPrefs());
  const [topicBusy, setTopicBusy] = useState(false);
  const [topicMessage, setTopicMessage] = useState("");
  const [topicError, setTopicError] = useState("");

  const syncedTokenKeyRef = useRef("");
  const pendingTopicRef = useRef<{
    topic: string;
    expectedEnabled: boolean;
    resolve: (result: { success: boolean; error?: string }) => void;
    timerId: number;
  } | null>(null);

  const syncFromBridge = useCallback(() => {
    const next = readBridgeState();
    setIsBridgeAvailable(next.isBridgeAvailable);
    setDeviceInfo(next.deviceInfo);
    setFcmToken(next.fcmToken);
    setHasPermission(next.hasPermission);
  }, []);

  useEffect(() => {
    syncFromBridge();

    function handleDeviceReady(event: Event) {
      const detail = (event as CustomEvent<unknown>).detail;
      const incoming =
        parseDeviceInfo((detail as { device?: unknown } | undefined)?.device) ??
        parseDeviceInfo(detail);
      if (incoming) {
        window.__AUCTION_QUIZ_DEVICE__ = {
          ...(window.__AUCTION_QUIZ_DEVICE__ ?? {}),
          ...incoming,
        };
      }
      syncFromBridge();
    }

    function handleFcmToken(event: Event) {
      const detail = (event as CustomEvent<{ fcmToken?: string; device?: AndroidDeviceInfo }>).detail;
      const incomingDevice = parseDeviceInfo(detail?.device);
      const nextToken = normalizeToken(detail?.fcmToken ?? incomingDevice?.fcmToken);
      if (incomingDevice || nextToken) {
        window.__AUCTION_QUIZ_DEVICE__ = {
          ...(window.__AUCTION_QUIZ_DEVICE__ ?? {}),
          ...(incomingDevice ?? {}),
          ...(nextToken ? { fcmToken: nextToken } : {}),
        };
      }
      syncFromBridge();
    }

    function handlePermissionChanged(event: Event) {
      const detail = (event as CustomEvent<{ granted?: boolean; device?: AndroidDeviceInfo }>).detail;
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
      syncFromBridge();
      if (typeof detail?.granted === "boolean") {
        setHasPermission(detail.granted);
      }
    }

    function handleTopicChanged(event: Event) {
      const detail = (event as CustomEvent<{
        action?: string;
        topic?: string;
        success?: boolean;
        error?: string;
      }>).detail;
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
        setTopicEnabled((prev) => {
          const next = { ...prev, [detail.topic!]: nextChecked };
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
    void apiRequest<{ ok?: boolean; topics?: FcmTopicSpec[] }>("/api/fcm/topics?activeOnly=true")
      .then((data) => {
        const found = data.topics?.find((item) => item.code === "comment" || item.fcmTopic === "comment");
        if (found) setCommentTopic(found);
      })
      .catch(() => {
        // Keep default comment topic specification if offline.
      });
  }, []);

  useEffect(() => {
    if (!session?.access_token) {
      syncedTokenKeyRef.current = "";
      return;
    }

    void apiRequest<{ ok?: boolean; topics?: Record<string, boolean> }>("/api/fcm/settings", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((data) => {
        if (data.topics && typeof data.topics.comment === "boolean") {
          setTopicEnabled((prev) => {
            const next = { ...prev, comment: Boolean(data.topics?.comment) };
            saveLocalTopicPrefs(next);
            return next;
          });
        }
      })
      .catch(() => {
        // Keep local topic preferences if settings fetch fails.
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

  function requestPermission() {
    setTopicError("");
    setTopicMessage("");
    const bridge = window.AuctionQuizApp;
    if (!bridge?.requestNotificationPermission) {
      setTopicError("안드로이드 앱에서만 알림 권한을 요청할 수 있습니다.");
      return;
    }
    try {
      bridge.requestNotificationPermission();
    } catch (caught) {
      setTopicError(caught instanceof Error ? caught.message : "알림 권한 요청에 실패했습니다.");
    }
  }

  async function toggleTopic(topicSpec: FcmTopicSpec, nextChecked: boolean) {
    const topicCode = topicSpec.code;
    const bridgeTopic = topicSpec.fcmTopic || topicSpec.code;
    if (!fcmToken) {
      setTopicError("FCM 토큰이 발급된 뒤 알림을 설정할 수 있습니다.");
      return;
    }
    const bridge = window.AuctionQuizApp;
    if (!bridge || (nextChecked ? !bridge.subscribeTopic : !bridge.unsubscribeTopic)) {
      setTopicError("안드로이드 앱 브리지에서 토픽 설정을 지원하지 않습니다.");
      return;
    }

    if (pendingTopicRef.current) {
      window.clearTimeout(pendingTopicRef.current.timerId);
      pendingTopicRef.current = null;
    }

    setTopicBusy(true);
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
          expectedEnabled: nextChecked,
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
        await apiRequest<{ ok?: boolean }>("/api/fcm/settings", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            fcmToken,
            platform: "android",
            deviceLabel: deviceInfo.deviceModel || "Android WebView",
            enabled: nextChecked,
            permissionStatus: hasPermission ? "granted" : "default",
            topics: { [topicCode]: nextChecked },
          }),
        });
      }

      setTopicMessage(
        nextChecked
          ? `${topicSpec.label}을 켰습니다.`
          : `${topicSpec.label}을 껐습니다.`,
      );
    } catch (caught) {
      setTopicError(caught instanceof Error ? caught.message : "알림 설정 변경에 실패했습니다.");
    } finally {
      setTopicBusy(false);
    }
  }

  return {
    isBridgeAvailable,
    deviceInfo,
    fcmToken,
    hasFcmToken: Boolean(fcmToken),
    hasPermission,
    commentTopic,
    commentEnabled: Boolean(topicEnabled[commentTopic.code]),
    topicBusy,
    topicMessage,
    topicError,
    requestPermission,
    toggleCommentTopic: (nextChecked: boolean) => void toggleTopic(commentTopic, nextChecked),
  };
}
