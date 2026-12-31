import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Session } from "@supabase/supabase-js";
import {
  Bell,
  BellOff,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  Flame,
  FlaskConical,
  Gauge,
  HeartHandshake,
  KeyRound,
  LoaderCircle,
  Megaphone,
  ReceiptText,
  RefreshCw,
  Settings,
  Settings2,
  Shuffle,
  Smartphone,
  Sparkles,
  Sprout,
  Tag,
  X,
} from "lucide-react";
import { formatNativeAppVersion, type AndroidDeviceInfo, type FcmTopicSpec } from "../hooks/useAndroidFcm";
import {
  formatKvSyncSummary,
  getAdminAdMode,
  getKvCacheStatus,
  syncKvCache,
  updateAdminAdMode,
  type AdModeResponse,
  type KvCacheStatusResponse,
  type UpdateAdModePayload,
} from "../api";
import type { QuestionBankMeta } from "../utils/questionBank";
import { getTodayKstDate } from "../utils/questionBank";
import { isAnonymousSession } from "../auth";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { useIapQuota } from "../hooks/useIapQuota";
import { openExternalUrl } from "../utils/externalLink";
import { LogoutSection, NicknameSection } from "./AccountInfoSection";
import { DeveloperInfoModal } from "./DeveloperInfoModal";
import { WithdrawAccountModal } from "./WithdrawAccountModal";
import { KakaoIntentTestCard } from "./admin/KakaoIntentTestCard";
import { BillingProductSyncCard } from "./admin/BillingProductSyncCard";
import { DrawerProductUsageSection } from "./DrawerProductUsageSection";
import { MagnifierPurchaseSheet } from "./MagnifierPurchaseSheet";
import { PurchaseHistorySheet } from "./PurchaseHistorySheet";

type AppView = "quiz" | "rank" | "diagnosis" | "admin" | "automation" | "version" | "create";
type QuizDifficulty = "rank" | "all" | "하" | "중" | "상";

const DEFAULT_AD_TYPE_LABELS: Array<{ code: string; label: string }> = [
  { code: "banner", label: "배너 광고" },
  { code: "interstitial", label: "전면 광고" },
  { code: "rewarded", label: "보상형 광고" },
  { code: "rewarded_interstitial", label: "보상형 전면 광고" },
  { code: "native", label: "네이티브 광고" },
  { code: "app_open", label: "앱 오프닝 광고" },
];

function resolveDrawerAdTypes(adMode: AdModeResponse | null): Array<{ code: string; label: string; enabled: boolean; effective: boolean }> {
  const labelMap = new Map<string, string>(DEFAULT_AD_TYPE_LABELS.map((item) => [item.code, item.label]));
  const orderedCodes: string[] = [];

  if (Array.isArray(adMode?.supportedAdTypes)) {
    for (const item of adMode.supportedAdTypes) {
      if (typeof item === "string") {
        if (item && !orderedCodes.includes(item)) orderedCodes.push(item);
      } else if (item && typeof item.code === "string") {
        if (item.label) labelMap.set(item.code, item.label);
        if (!orderedCodes.includes(item.code)) orderedCodes.push(item.code);
      }
    }
  }

  for (const key of Object.keys(adMode?.adTypes ?? {})) {
    if (key && !orderedCodes.includes(key)) orderedCodes.push(key);
  }
  for (const fallback of DEFAULT_AD_TYPE_LABELS) {
    if (!orderedCodes.includes(fallback.code)) orderedCodes.push(fallback.code);
  }

  const globalOn = Boolean(adMode?.globalEnabled ?? adMode?.enabled);
  return orderedCodes.map((code) => {
    const enabled = Boolean(adMode?.adTypes?.[code]);
    const effective = Boolean(globalOn && (adMode?.effectiveAdTypes?.[code] ?? enabled));
    return {
      code,
      label: labelMap.get(code) ?? code,
      enabled,
      effective,
    };
  });
}

const THEMES = [
  { id: "default", label: "기본 다크", bg: "#0b0f17", accent: "#f59e0b" },
  { id: "light", label: "클린 라이트", bg: "#ffffff", accent: "#d97706" },
  { id: "sepia", label: "웜 페이퍼", bg: "#f3ece0", accent: "#b45309" },
  { id: "forest", label: "딥 포레스트", bg: "#0a1813", accent: "#34d399" },
] as const;

const DIFFICULTIES: Array<{
  value: QuizDifficulty;
  label: string;
  tone: string;
  Icon: typeof Sparkles;
}> = [
  { value: "rank", label: "자동", tone: "auto", Icon: Sparkles },
  { value: "all", label: "랜덤", tone: "random", Icon: Shuffle },
  { value: "하", label: "하", tone: "easy", Icon: Sprout },
  { value: "중", label: "중", tone: "medium", Icon: Gauge },
  { value: "상", label: "상", tone: "hard", Icon: Flame },
];

function formatBankSyncTimestamp(raw: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${month}.${day} ${hour}:${minute}`;
}

export type MenuFcmState = {
  isBridgeAvailable: boolean;
  canOpenAppSettings: boolean;
  canRequestPermission?: boolean;
  deviceInfo?: AndroidDeviceInfo;
  fcmToken: string;
  hasFcmToken: boolean;
  hasPermission: boolean;
  masterEnabled: boolean;
  backendSynced?: boolean;
  hasChannelStatus?: boolean;
  topics?: FcmTopicSpec[];
  topicEnabled?: Record<string, boolean>;
  topicMessage: string;
  topicError: string;
  openAppNotificationSettings: () => void;
  refreshPermission?: (options?: { fromResume?: boolean }) => {
    hasPermission?: boolean;
    fcmToken?: string;
  };
};

export type MenuQuestionBankState = {
  meta: QuestionBankMeta | null;
  syncing: boolean;
  adBusy?: boolean;
  message: string;
  error: string;
  onSync: () => void;
  onSyncWithAd?: (proceed: () => void) => void;
};

type MenuDrawerProps = {
  view: AppView;
  difficulty: QuizDifficulty;
  session: Session | null;
  isAdmin: boolean;
  guestNickname?: string;
  profileNickname?: string;
  needsNickname?: boolean;
  onNicknameUpdated?: (nickname: string) => void;
  fcm?: MenuFcmState;
  questionBank?: MenuQuestionBankState;
  onViewChange: (view: AppView) => void;
  onDifficultyChange: (difficulty: QuizDifficulty) => void;
  onSignedOut?: () => void;
  onAdminAdModeChanged?: () => void;
  onOpenBillingRules?: (tab?: "billing" | "orders") => void;
  onAccountWithdrawn?: (message: string) => void;
};

export function MenuDrawer({
  view,
  difficulty,
  session,
  isAdmin,
  guestNickname,
  profileNickname,
  needsNickname,
  onNicknameUpdated,
  fcm,
  questionBank,
  onViewChange,
  onDifficultyChange,
  onSignedOut,
  onAdminAdModeChanged,
  onOpenBillingRules,
  onAccountWithdrawn,
}: MenuDrawerProps) {
  const [open, setOpen] = useState(false);
  const [devInfoOpen, setDevInfoOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [devSectionOpen, setDevSectionOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [theme, setTheme] = useState("default");
  const activeDifficulty = DIFFICULTIES.find((item) => item.value === difficulty) ?? DIFFICULTIES[0];
  const ActiveDifficultyIcon = activeDifficulty.Icon;
  const activeTheme = THEMES.find((item) => item.id === theme) ?? THEMES[0];
  const [kvRefreshing, setKvRefreshing] = useState(false);
  const [kvStatus, setKvStatus] = useState<KvCacheStatusResponse | null>(null);
  const [kvMessage, setKvMessage] = useState("");
  const [kvError, setKvError] = useState("");
  const [adminAdMode, setAdminAdMode] = useState<AdModeResponse | null>(null);
  const [adTypesOpen, setAdTypesOpen] = useState(false);
  const [globalAdBusy, setGlobalAdBusy] = useState(false);
  const [globalAdMessage, setGlobalAdMessage] = useState("");
  const [globalAdError, setGlobalAdError] = useState("");
  const [intentTestOpen, setIntentTestOpen] = useState(false);
  const [billingSyncOpen, setBillingSyncOpen] = useState(false);
  const [storeOpen, setStoreOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pendingPurchaseCount, setPendingPurchaseCount] = useState(0);
  const [storeInitialSku, setStoreInitialSku] = useState<string | undefined>("quiz_magnifier");
  const {
    quota: storeQuota,
    loading: storeQuotaLoading,
    refresh: refreshStoreQuota,
    refreshDetailed: refreshStoreDetail,
    grant: grantStoreQuota,
  } = useIapQuota(session?.access_token);
  const globalAdEnabled = adminAdMode ? Boolean(adminAdMode.globalEnabled ?? adminAdMode.enabled) : null;

  useBackAction(80, open, () => {
    setOpen(false);
    return true;
  });

  useEffect(() => {
    const saved = localStorage.getItem("auction_365_theme_v1") || "default";
    const initial = THEMES.some((item) => item.id === saved) ? saved : "default";
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  useEffect(() => {
    if (!open) return;
    fcm?.refreshPermission?.({ fromResume: true });
  }, [open]);

  useEffect(() => {
    if (!open || !isAdmin || !session?.access_token) return;
    let active = true;
    getKvCacheStatus(session.access_token)
      .then((data) => {
        if (active) setKvStatus(data);
      })
      .catch(() => {
        // Status preview is best-effort; clicking KV 갱신 surfaces any auth/binding error.
      });
    getAdminAdMode(session.access_token)
      .then((data) => {
        if (active) {
          setAdminAdMode(data);
          setGlobalAdError("");
        }
      })
      .catch(() => {
        // Keep current toggle state unchanged if preview request fails.
      });
    return () => {
      active = false;
    };
  }, [open, isAdmin, session?.access_token]);

  async function patchAdminAdMode(payload: UpdateAdModePayload, successMessage: string) {
    const token = session?.access_token;
    if (!token) {
      setGlobalAdError("관리자 토큰이 없습니다.");
      return;
    }
    setGlobalAdBusy(true);
    setGlobalAdMessage("");
    setGlobalAdError("");
    try {
      const updated = await updateAdminAdMode(token, payload);
      setAdminAdMode((current) => ({
        ...current,
        ...updated,
        adTypes: updated.adTypes ?? {
          ...(current?.adTypes ?? {}),
          ...(payload.adTypes ?? {}),
        },
      }));
      setGlobalAdMessage(successMessage);
      onAdminAdModeChanged?.();
    } catch (caught) {
      setGlobalAdError(caught instanceof Error ? caught.message : "전체 광고 설정 변경에 실패했습니다.");
    } finally {
      setGlobalAdBusy(false);
    }
  }

  async function handleToggleGlobalAd(nextEnabled: boolean) {
    await patchAdminAdMode(
      { enabled: nextEnabled },
      nextEnabled
        ? "전체 광고를 켰습니다. (개인 광고가 ON인 사용자에게 표시)"
        : "전체 광고를 껐습니다. (개인 설정과 무관하게 중지)",
    );
  }

  async function handleToggleAdType(code: string, label: string, nextChecked: boolean) {
    await patchAdminAdMode(
      { adTypes: { [code]: nextChecked } },
      `${label} 설정을 ${nextChecked ? "ON" : "OFF"}으로 변경했습니다.`,
    );
  }

  async function handleToggleTestMode(nextChecked: boolean) {
    await patchAdminAdMode(
      { testMode: nextChecked },
      `구글 테스트 광고 모드를 ${nextChecked ? "ON" : "OFF"}으로 변경했습니다.`,
    );
  }

  function chooseTheme(nextTheme: string) {
    setTheme(nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
    localStorage.setItem("auction_365_theme_v1", nextTheme);
  }

  async function copyToken() {
    if (!session?.access_token) return;
    await navigator.clipboard.writeText(session.access_token);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleRefreshKv() {
    const token = session?.access_token;
    if (!token) {
      setKvError("관리자 토큰이 없습니다.");
      return;
    }
    setKvRefreshing(true);
    setKvMessage("");
    setKvError("");
    try {
      const result = await syncKvCache(token);
      setKvStatus({
        ok: true,
        kvBound: result.kvBound ?? true,
        bindingName: result.bindingName ?? kvStatus?.bindingName,
        synced: true,
        keys: kvStatus?.keys ?? ["questions_bundle", "glossary_bundle", "cache_meta", "questions_deleted_log"],
        meta: {
          version: result.version ?? null,
          etag: result.etag ?? null,
          updatedAt: result.syncedAt ?? new Date().toISOString(),
          serverUpdatedAt: result.serverUpdatedAt ?? null,
          questionsServerUpdatedAt: result.questionsServerUpdatedAt ?? null,
          glossaryServerUpdatedAt: result.glossaryServerUpdatedAt ?? null,
          lastDeletedAt: result.lastDeletedAt ?? null,
          questionsCount: result.questionsCount,
          glossaryCount: result.glossaryCount,
          syncedBy: result.syncedBy,
          trigger: result.trigger,
          bindingName: result.bindingName,
        },
      });
      setKvMessage(formatKvSyncSummary(result));
      questionBank?.onSync();
    } catch (caught) {
      setKvError(caught instanceof Error ? caught.message : "KV 캐시 갱신에 실패했습니다.");
    } finally {
      setKvRefreshing(false);
    }
  }

  return (
    <div className="menu-drawer-controls">
      <button
        type="button"
        className={`header-menu-btn${session && needsNickname ? " needs-nick" : ""}`}
        onClick={() => setOpen(true)}
        aria-label="설정 열기"
        title="설정"
      >
        <Settings size={17} strokeWidth={2.2} />
      </button>
      {open && createPortal(
        <div
          className="drawer-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <aside className="drawer" role="dialog" aria-modal="true" aria-label="설정">
            <div className="drawer-heading">
              <strong>설정</strong>
              <button type="button" className="icon-close-btn" onClick={() => setOpen(false)} aria-label="닫기">
                <X size={16} strokeWidth={2.2} />
              </button>
            </div>

            <NicknameSection
              session={session}
              guestNickname={guestNickname}
              profileNickname={profileNickname}
              needsNickname={needsNickname}
              onNicknameUpdated={onNicknameUpdated}
            />

            <DrawerProductUsageSection
              accessToken={session?.access_token}
              drawerOpen={open}
              onOpenStore={(targetSku) => {
                setOpen(false);
                setStoreInitialSku(targetSku || "quiz_magnifier");
                setStoreOpen(true);
              }}
            />

            {session && (
              <section>
                <button
                  type="button"
                  className="drawer-collapse-trigger"
                  onClick={() => {
                    setOpen(false);
                    setHistoryOpen(true);
                  }}
                >
                  <h3 className="drawer-history-link-title">
                    <ReceiptText size={14} aria-hidden="true" />
                    <span>결제 내역</span>
                  </h3>
                  <span className="drawer-collapse-right">
                    {pendingPurchaseCount > 0 && (
                      <span className="admin-billing-state-tag">미처리 {pendingPurchaseCount}</span>
                    )}
                    <ChevronRight size={15} aria-hidden="true" />
                  </span>
                </button>
              </section>
            )}

            <section>
              <button
                type="button"
                className={`drawer-collapse-trigger${diffOpen ? " is-open" : ""}`}
                aria-expanded={diffOpen}
                onClick={() => setDiffOpen((current) => !current)}
              >
                <h3>출제 난이도</h3>
                <span className="drawer-collapse-right">
                  <span className="drawer-collapse-value is-theme">
                    <span
                      className={`diff-badge-icon is-compact is-${activeDifficulty.tone}`}
                      aria-hidden="true"
                    >
                      <ActiveDifficultyIcon size={10} strokeWidth={2.5} />
                    </span>
                    <span>{activeDifficulty.label}</span>
                  </span>
                  <ChevronDown size={15} className="drawer-collapse-chevron" aria-hidden="true" />
                </span>
              </button>
              {diffOpen && (
                <div className="drawer-collapse-body">
                  <div className="drawer-diff-grid" role="group" aria-label="출제 난이도 모드">
                    <div className="drawer-diff-row is-modes">
                      {DIFFICULTIES.slice(0, 2).map((item) => {
                        const isActive = difficulty === item.value;
                        const ItemIcon = item.Icon;
                        return (
                          <button
                            type="button"
                            key={item.value}
                            className={`theme-option-btn diff-option-btn${isActive ? " active" : ""}`}
                            aria-pressed={isActive}
                            onClick={() => onDifficultyChange(item.value)}
                          >
                            <span
                              className={`diff-badge-icon is-${item.tone}`}
                              aria-hidden="true"
                            >
                              <ItemIcon size={12} strokeWidth={2.4} />
                            </span>
                            <span className="theme-option-label">{item.label}</span>
                            <span className="theme-option-check" aria-hidden="true">
                              {isActive ? <Check size={14} strokeWidth={2.6} /> : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="drawer-diff-row is-levels">
                      {DIFFICULTIES.slice(2).map((item) => {
                        const isActive = difficulty === item.value;
                        const ItemIcon = item.Icon;
                        return (
                          <button
                            type="button"
                            key={item.value}
                            className={`theme-option-btn diff-option-btn is-level${isActive ? " active" : ""}`}
                            aria-pressed={isActive}
                            onClick={() => onDifficultyChange(item.value)}
                          >
                            <span
                              className={`diff-badge-icon is-${item.tone}`}
                              aria-hidden="true"
                            >
                              <ItemIcon size={11} strokeWidth={2.4} />
                            </span>
                            <span className="theme-option-label">{item.label}</span>
                            <span className="theme-option-check" aria-hidden="true">
                              {isActive ? <Check size={13} strokeWidth={2.6} /> : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="drawer-diff-help">
                    자동: 내 랭크 맞춤 · 랜덤: 전체 난이도 무작위
                  </p>
                </div>
              )}
            </section>

            {fcm && (
              <section>
                <div className={`drawer-notif-head${notifOpen ? " is-open" : ""}`}>
                  <div className="drawer-notif-head-left">
                    <button
                      type="button"
                      className="drawer-notif-title-btn"
                      aria-expanded={notifOpen}
                      onClick={() => setNotifOpen((current) => !current)}
                    >
                      <h3>알림 설정</h3>
                    </button>
                    {fcm.isBridgeAvailable &&
                      (fcm.canOpenAppSettings || (!fcm.hasPermission && fcm.canRequestPermission)) && (
                        <button
                          type="button"
                          className="drawer-notif-settings-btn"
                          onClick={fcm.openAppNotificationSettings}
                          title="안드로이드 기기 알림 설정 열기"
                        >
                          <Settings size={12} aria-hidden="true" />
                          <span>기기 설정</span>
                        </button>
                      )}
                  </div>
                  <button
                    type="button"
                    className={`drawer-notif-toggle-btn${notifOpen ? " is-open" : ""}`}
                    aria-expanded={notifOpen}
                    aria-label={notifOpen ? "알림 설정 접기" : "알림 설정 펼치기"}
                    onClick={() => setNotifOpen((current) => !current)}
                  >
                    {!notifOpen && (
                      <span
                        className={`drawer-fcm-status${
                          fcm.isBridgeAvailable && fcm.hasPermission ? " is-ready" : ""
                        }`}
                      >
                        {!fcm.isBridgeAvailable
                          ? "앱 전용"
                          : fcm.hasPermission
                            ? "알림 켜짐"
                            : "알림 꺼짐"}
                      </span>
                    )}
                    <ChevronDown size={15} className="drawer-collapse-chevron" aria-hidden="true" />
                  </button>
                </div>

                {notifOpen && (
                  <div className="drawer-collapse-body">
                    <div
                      className={`drawer-notif-box${
                        fcm.isBridgeAvailable && fcm.hasPermission ? " is-active" : ""
                      }`}
                    >
                      <div className="drawer-master-row is-readonly">
                        <div className="drawer-master-copy">
                          <span className="drawer-master-title">
                            {fcm.hasPermission ? (
                              <Bell size={15} aria-hidden="true" />
                            ) : (
                              <BellOff size={15} aria-hidden="true" />
                            )}
                            <span>
                              {!fcm.isBridgeAvailable
                                ? "안드로이드 앱 전용"
                                : fcm.hasPermission
                                  ? "안드로이드 OS 알림 허용됨"
                                  : "안드로이드 OS 알림 꺼짐"}
                            </span>
                          </span>
                          <span className="drawer-master-desc">
                            {!fcm.isBridgeAvailable
                              ? "웹 브라우저에서는 기기 알림을 조회할 수 없습니다. 안드로이드 앱에서 OS 알림 상태를 확인·동기화합니다."
                              : fcm.hasPermission
                                ? fcm.backendSynced
                                  ? "기기 알림이 허용되어 있으며 서버와 동기화되었습니다."
                                  : fcm.deviceInfo?.fcmConfigured === false
                                    ? "기기 알림은 허용되어 있으나 현재 앱 빌드에 푸시(FCM) 설정이 없어 서버 동기화 대기 중입니다."
                                    : !fcm.hasFcmToken
                                      ? "기기 알림이 허용되어 있습니다. 푸시 토큰 확인 시 서버에 자동 동기화됩니다."
                                      : "기기 알림이 허용되어 있습니다. 로그인 시 서버와 자동 동기화됩니다."
                                : "기기 알림이 꺼져 있습니다. 상단 '기기 설정'에서 안드로이드 알림을 허용해 주세요."}
                          </span>
                        </div>
                        <div className="drawer-master-control">
                          <span
                            className={`drawer-fcm-status${
                              fcm.isBridgeAvailable && fcm.hasPermission ? " is-ready" : ""
                            }`}
                          >
                            {!fcm.isBridgeAvailable
                              ? "웹"
                              : fcm.hasPermission
                                ? "켜짐"
                                : "꺼짐"}
                          </span>
                        </div>
                      </div>

                      {fcm.isBridgeAvailable && fcm.hasChannelStatus && fcm.topics && fcm.topics.length > 0 && (
                        <div className="drawer-channel-list" aria-label="안드로이드 OS 알림 채널 상태">
                          {fcm.topics.map((topic) => {
                            const isEnabled = Boolean(
                              fcm.hasPermission &&
                                (typeof fcm.topicEnabled?.[topic.code] === "boolean"
                                  ? fcm.topicEnabled[topic.code]
                                  : topic.defaultEnabled !== false),
                            );
                            return (
                              <div
                                key={topic.code}
                                className={`drawer-channel-item${isEnabled ? "" : " is-off"}`}
                              >
                                <span className="drawer-channel-label">{topic.label}</span>
                                <span className={`drawer-fcm-status${isEnabled ? " is-ready" : ""}`}>
                                  {isEnabled ? "켜짐" : "꺼짐"}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {fcm.topicError && <p className="drawer-fcm-feedback is-err">{fcm.topicError}</p>}
                    {fcm.topicMessage && !fcm.topicError && (
                      <p className="drawer-fcm-feedback is-ok">{fcm.topicMessage}</p>
                    )}
                  </div>
                )}
              </section>
            )}


            {questionBank && (
              <section>
                <div className="drawer-section-head">
                  <h3>문제 데이터</h3>
                  <span className="drawer-section-hint">일 1회 자동 동기화</span>
                </div>
                <div className="drawer-bank-box">
                  <div className="drawer-bank-info">
                    <strong>
                      {questionBank.meta && questionBank.meta.total > 0
                        ? `${questionBank.meta.total.toLocaleString("ko-KR")}문항`
                        : "문제 없음"}
                    </strong>
                    {questionBank.meta?.lastSyncedAt ? (
                      <span
                        className="drawer-bank-date"
                        title={questionBank.meta.lastSyncDate === getTodayKstDate() ? "오늘 동기화 완료" : undefined}
                      >
                        {formatBankSyncTimestamp(questionBank.meta.lastSyncedAt)}
                      </span>
                    ) : (
                      <span>업데이트 필요</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="drawer-bank-btn"
                    disabled={questionBank.syncing || questionBank.adBusy}
                    onClick={() => {
                      if (questionBank.onSyncWithAd) {
                        questionBank.onSyncWithAd(questionBank.onSync);
                      } else {
                        questionBank.onSync();
                      }
                    }}
                  >
                    {questionBank.syncing || questionBank.adBusy ? (
                      <LoaderCircle size={13} className="spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw size={13} aria-hidden="true" />
                    )}
                    <span>{questionBank.syncing ? "업데이트 중" : "문제 업데이트"}</span>
                  </button>
                </div>
                {questionBank.message && (
                  <p className="drawer-fcm-feedback is-ok drawer-kv-feedback">{questionBank.message}</p>
                )}
                {questionBank.error && (
                  <p className="drawer-fcm-feedback is-err drawer-kv-feedback">{questionBank.error}</p>
                )}
              </section>
            )}

            <section>
              <button
                type="button"
                className={`drawer-collapse-trigger${themeOpen ? " is-open" : ""}`}
                aria-expanded={themeOpen}
                onClick={() => setThemeOpen((current) => !current)}
              >
                <h3>테마</h3>
                <span className="drawer-collapse-right">
                  <span className="drawer-collapse-value is-theme">
                    <span
                      className="theme-swatch is-compact"
                      style={{ background: activeTheme.bg }}
                      aria-hidden="true"
                    >
                      <span
                        className="theme-swatch-accent"
                        style={{ background: activeTheme.accent }}
                      />
                    </span>
                    <span>{activeTheme.label}</span>
                  </span>
                  <ChevronDown size={15} className="drawer-collapse-chevron" aria-hidden="true" />
                </span>
              </button>
              {themeOpen && (
                <div className="drawer-collapse-body">
                  <div className="drawer-theme-grid" role="group" aria-label="테마 선택">
                    {THEMES.map((item) => {
                      const isActive = theme === item.id;
                      return (
                        <button
                          type="button"
                          key={item.id}
                          className={`theme-option-btn${isActive ? " active" : ""}`}
                          aria-pressed={isActive}
                          onClick={() => chooseTheme(item.id)}
                        >
                          <span
                            className="theme-swatch"
                            style={{ background: item.bg }}
                            aria-hidden="true"
                          >
                            <span
                              className="theme-swatch-accent"
                              style={{ background: item.accent }}
                            />
                          </span>
                          <span className="theme-option-label">{item.label}</span>
                          <span className="theme-option-check" aria-hidden="true">
                            {isActive ? <Check size={14} strokeWidth={2.6} /> : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            <section>
              <button
                type="button"
                className={`drawer-collapse-trigger${devSectionOpen ? " is-open" : ""}`}
                aria-expanded={devSectionOpen}
                onClick={() => setDevSectionOpen((current) => !current)}
              >
                <h3>제휴 및 개발자 정보</h3>
                <span className="drawer-collapse-right">
                  <ChevronDown size={15} className="drawer-collapse-chevron" aria-hidden="true" />
                </span>
              </button>
              {devSectionOpen && (
                <div className="drawer-collapse-body">
                  <button
                    type="button"
                    className="drawer-dev-info-btn"
                    onClick={() => setDevInfoOpen(true)}
                  >
                    <span className="drawer-dev-info-icon" aria-hidden="true">
                      <HeartHandshake size={16} strokeWidth={2.2} />
                    </span>
                    <span className="drawer-dev-info-copy">
                      <strong>개발 이야기 · 제휴 · 후원</strong>
                      <span>무료 앱 운영 · bigcen@naver.com</span>
                    </span>
                    <ChevronRight size={15} className="drawer-dev-info-chevron" aria-hidden="true" />
                  </button>
                </div>
              )}
            </section>

            {isAdmin && (
              <section>
                <h3>관리자 도구</h3>
                {(() => {
                  const adTypeRows = resolveDrawerAdTypes(adminAdMode);
                  const enabledTypeCount = adTypeRows.filter((item) => item.enabled).length;
                  return (
                    <div className={`drawer-admin-ad-box${globalAdEnabled ? " is-active" : ""}`}>
                      <label className={`drawer-master-row${globalAdBusy ? " is-disabled" : ""}`}>
                        <div className="drawer-master-copy">
                          <span className="drawer-master-title">
                            <Megaphone size={15} aria-hidden="true" />
                            <span>전체 광고 {globalAdEnabled === null ? "" : globalAdEnabled ? "ON" : "OFF"}</span>
                          </span>
                          <span className="drawer-master-desc">
                            {globalAdEnabled === null
                              ? "전체 광고 상태 확인 중..."
                              : globalAdEnabled
                                ? "개인 광고 ON 사용자에게 노출"
                                : "꺼짐 · 개인 설정과 무관하게 중지"}
                          </span>
                        </div>
                        <div className="drawer-master-control">
                          {globalAdBusy && (
                            <LoaderCircle size={15} className="spin drawer-master-spinner" aria-hidden="true" />
                          )}
                          <span className="drawer-switch">
                            <input
                              type="checkbox"
                              role="switch"
                              className="drawer-switch-input"
                              checked={Boolean(globalAdEnabled)}
                              disabled={globalAdBusy || globalAdEnabled === null}
                              onChange={(event) => void handleToggleGlobalAd(event.target.checked)}
                              aria-label="전체 광고 사용"
                            />
                            <span className="drawer-switch-track" aria-hidden="true">
                              <span className="drawer-switch-thumb" />
                            </span>
                          </span>
                        </div>
                      </label>

                      <button
                        type="button"
                        className={`drawer-admin-ad-types-toggle${adTypesOpen ? " is-open" : ""}`}
                        aria-expanded={adTypesOpen}
                        disabled={adminAdMode === null}
                        onClick={() => setAdTypesOpen((current) => !current)}
                      >
                        <span>
                          세부 광고 유형 설정 ({enabledTypeCount}/{adTypeRows.length})
                          {adminAdMode?.testMode ? " · 테스트" : ""}
                        </span>
                        <ChevronDown size={14} className="drawer-collapse-chevron" aria-hidden="true" />
                      </button>

                      {adTypesOpen && adminAdMode && (
                        <div className="drawer-admin-ad-subtopics" role="group" aria-label="세부 광고 유형 설정">
                          <label className={`drawer-subtopic-item${globalAdBusy ? " is-disabled" : ""}`}>
                            <div className="drawer-subtopic-copy">
                              <span className="drawer-subtopic-title">테스트 광고 모드 (testMode)</span>
                              <span className="drawer-subtopic-desc">구글 테스트 광고 ID 사용 여부</span>
                            </div>
                            <input
                              type="checkbox"
                              checked={Boolean(adminAdMode.testMode)}
                              disabled={globalAdBusy}
                              onChange={(event) => void handleToggleTestMode(event.target.checked)}
                              aria-label="구글 테스트 광고 모드"
                            />
                          </label>
                          {adTypeRows.map((item) => (
                            <label
                              key={item.code}
                              className={`drawer-subtopic-item${globalAdBusy ? " is-disabled" : ""}`}
                            >
                              <div className="drawer-subtopic-copy">
                                <span className="drawer-subtopic-title">
                                  <span>{item.label}</span>
                                  <span className="drawer-subtopic-desc">({item.code})</span>
                                </span>
                                <span className="drawer-subtopic-desc">
                                  설정 {item.enabled ? "ON" : "OFF"} · 실제 {item.effective ? "ON" : "OFF"}
                                </span>
                              </div>
                              <input
                                type="checkbox"
                                checked={item.enabled}
                                disabled={globalAdBusy}
                                onChange={(event) => void handleToggleAdType(item.code, item.label, event.target.checked)}
                                aria-label={`${item.label} (${item.code})`}
                              />
                            </label>
                          ))}
                        </div>
                      )}

                      {globalAdMessage && (
                        <p className="drawer-fcm-feedback is-ok drawer-kv-feedback">{globalAdMessage}</p>
                      )}
                      {globalAdError && (
                        <p className="drawer-fcm-feedback is-err drawer-kv-feedback">{globalAdError}</p>
                      )}
                    </div>
                  );
                })()}
                {(() => {
                  const nativeAppVersion = formatNativeAppVersion(fcm?.deviceInfo);
                  const deviceModel = fcm?.deviceInfo?.deviceModel?.trim() || "";
                  return (
                    <div className={`drawer-admin-app-ver${nativeAppVersion ? " is-native" : ""}`}>
                      <span className="drawer-admin-app-ver-label">
                        <Smartphone size={13} aria-hidden="true" />
                        <span>앱 버전</span>
                      </span>
                      <span className="drawer-admin-app-ver-value">
                        <strong>{nativeAppVersion || "웹 브라우저"}</strong>
                        {deviceModel ? (
                          <span className="drawer-admin-app-ver-model">{deviceModel}</span>
                        ) : !nativeAppVersion ? (
                          <span className="drawer-admin-app-ver-model">앱 구동 시 표시</span>
                        ) : null}
                      </span>
                    </div>
                  );
                })()}
                <div className="drawer-admin-grid">
                  <button
                    type="button"
                    className={`drawer-admin-btn${view === "admin" ? " is-active" : ""}`}
                    onClick={() => { onViewChange("admin"); setOpen(false); }}
                  >
                    <Settings2 size={14} aria-hidden="true" />
                    <span>문제 관리</span>
                  </button>
                  <button
                    type="button"
                    className={`drawer-admin-btn${view === "automation" ? " is-active" : ""}`}
                    onClick={() => { onViewChange("automation"); setOpen(false); }}
                  >
                    <Clock size={14} aria-hidden="true" />
                    <span>자동화 설정</span>
                  </button>
                  <button
                    type="button"
                    className={`drawer-admin-btn${view === "version" ? " is-active" : ""}`}
                    onClick={() => { onViewChange("version"); setOpen(false); }}
                  >
                    <Tag size={14} aria-hidden="true" />
                    <span>버전 설정</span>
                  </button>
                  <button
                    type="button"
                    className="drawer-admin-btn is-token"
                    onClick={() => void copyToken()}
                  >
                    {copied ? <Check size={14} aria-hidden="true" /> : <KeyRound size={14} aria-hidden="true" />}
                    <span>{copied ? "복사 완료" : "토큰 복사"}</span>
                  </button>
                  <button
                    type="button"
                    className="drawer-admin-btn is-span-full"
                    disabled={kvRefreshing}
                    onClick={() => void handleRefreshKv()}
                  >
                    {kvRefreshing ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
                    <span>{kvRefreshing ? "KV 캐시 적재 중..." : "KV 캐시 갱신"}</span>
                  </button>
                  <button
                    type="button"
                    className={`drawer-admin-btn is-span-full${intentTestOpen ? " is-active" : ""}`}
                    aria-expanded={intentTestOpen}
                    onClick={() => setIntentTestOpen((current) => !current)}
                  >
                    <FlaskConical size={14} aria-hidden="true" />
                    <span>카카오 intent:// 열기 테스트</span>
                    <ChevronDown size={13} className="drawer-collapse-chevron" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`drawer-admin-btn is-span-full${billingSyncOpen ? " is-active" : ""}`}
                    aria-expanded={billingSyncOpen}
                    onClick={() => setBillingSyncOpen((current) => !current)}
                  >
                    <CreditCard size={14} aria-hidden="true" />
                    <span>결제 상품 동기화</span>
                    <ChevronDown size={13} className="drawer-collapse-chevron" aria-hidden="true" />
                  </button>
                  {onOpenBillingRules && (
                    <button
                      type="button"
                      className="drawer-admin-btn is-span-full"
                      onClick={() => {
                        setOpen(false);
                        onOpenBillingRules("orders");
                      }}
                    >
                      <ReceiptText size={14} aria-hidden="true" />
                      <span>전체 사용자 주문내역</span>
                    </button>
                  )}
                </div>
                {intentTestOpen && (
                  <div className="drawer-admin-intent-wrap">
                    <KakaoIntentTestCard isBridgeAvailable={fcm?.isBridgeAvailable} compact />
                  </div>
                )}
                {billingSyncOpen && (
                  <div className="drawer-admin-intent-wrap">
                    <BillingProductSyncCard
                      accessToken={session?.access_token}
                      compact
                      onOpenFullSettings={
                        onOpenBillingRules
                          ? () => {
                              setOpen(false);
                              onOpenBillingRules("billing");
                            }
                          : undefined
                      }
                    />
                  </div>
                )}
                {kvStatus && (
                  <p className="drawer-kv-meta">
                    {kvStatus.kvBound === false
                      ? "KV 미연결"
                      : kvStatus.meta?.updatedAt
                        ? `최근 적재: ${new Date(kvStatus.meta.updatedAt).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })} · 문제 ${Number(kvStatus.meta.questionsCount ?? 0).toLocaleString("ko-KR")} / 용어 ${Number(kvStatus.meta.glossaryCount ?? 0).toLocaleString("ko-KR")}`
                        : "KV 연결됨 · 아직 적재 기록 없음"}
                  </p>
                )}
                {kvMessage && <p className="drawer-fcm-feedback is-ok drawer-kv-feedback">{kvMessage}</p>}
                {kvError && <p className="drawer-fcm-feedback is-err drawer-kv-feedback">{kvError}</p>}
              </section>
            )}

            {session && !isAnonymousSession(session) && (
              <LogoutSection
                session={session}
                fcmToken={fcm?.fcmToken}
                onSignedOut={() => {
                  setOpen(false);
                  onSignedOut?.();
                }}
              />
            )}

            <footer className="drawer-legal-footer">
              <a
                href="https://auction-quiz-homes.vercel.app/"
                target="_blank"
                rel="noopener noreferrer"
                className="drawer-legal-link"
                onClick={(event) => {
                  event.preventDefault();
                  openExternalUrl("https://auction-quiz-homes.vercel.app/");
                }}
              >
                개인정보처리방침
              </a>
              {session && (
                <button
                  type="button"
                  className="drawer-legal-link drawer-withdraw-link"
                  onClick={() => setWithdrawOpen(true)}
                >
                  회원탈퇴
                </button>
              )}
            </footer>
          </aside>
        </div>,
        document.body,
      )}
      <DeveloperInfoModal
        open={devInfoOpen}
        onClose={() => setDevInfoOpen(false)}
      />
      {session && (
        <WithdrawAccountModal
          open={withdrawOpen}
          session={session}
          isAdmin={isAdmin}
          expectedNickname={
            profileNickname ||
            (session.user.user_metadata?.nickname as string | undefined) ||
            guestNickname
          }
          onClose={() => setWithdrawOpen(false)}
          onWithdrawn={(message) => {
            setWithdrawOpen(false);
            setOpen(false);
            onAccountWithdrawn?.(message);
          }}
        />
      )}
      <MagnifierPurchaseSheet
        open={storeOpen}
        initialSku={storeInitialSku}
        onClose={() => {
          setStoreOpen(false);
          void refreshStoreDetail({ includeLogs: true });
        }}
        accessToken={session?.access_token}
        quota={storeQuota}
        quotaLoading={storeQuotaLoading}
        onRefreshQuota={refreshStoreQuota}
        onGrantQuota={async (payload) => {
          const result = await grantStoreQuota(payload);
          void refreshStoreDetail({ includeLogs: true });
          return result;
        }}
        onOpenHistory={() => {
          setStoreOpen(false);
          setHistoryOpen(true);
        }}
      />
      <PurchaseHistorySheet
        open={historyOpen}
        onClose={() => {
          setHistoryOpen(false);
          void refreshStoreDetail({ includeLogs: true });
        }}
        accessToken={session?.access_token}
        onGrantQuota={async (payload) => {
          const result = await grantStoreQuota(payload);
          void refreshStoreDetail({ includeLogs: true });
          return result;
        }}
        onPendingCountChange={setPendingPurchaseCount}
      />
    </div>
  );
}
