import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Clock,
  CreditCard,
  FlaskConical,
  LoaderCircle,
  Power,
  ReceiptText,
  RefreshCw,
} from "lucide-react";
import {
  apiRequest,
  formatKvSyncSummary,
  getAdminAdMode,
  syncKvCache,
  type AdModeResponse,
} from "../api";
import {
  AiAutoConfigSection,
  type AiAutoConfigData,
  type AiModelOption,
} from "./admin/AiAutoConfigSection";
import {
  StudyAutoConfigSection,
  type StudyAutoConfigData,
  type StudyAutoStats,
} from "./admin/StudyAutoConfigSection";
import {
  GlossaryAutoConfigSection,
  type GlossaryAutoConfigData,
  type GlossaryAutoStats,
} from "./admin/GlossaryAutoConfigSection";
import { AdminAutoSubmitSection } from "./admin/AdminAutoSubmitSection";
import { AdminAdModeSection } from "./admin/AdminAdModeSection";
import { BillingProductSyncCard } from "./admin/BillingProductSyncCard";

type AdminAutomationViewProps = {
  accessToken?: string;
  onAdModeUpdated?: (mode: AdModeResponse) => void;
  initialTab?: AutomationTab;
  initialTabSignal?: number;
};

type AutomationTab = "ai-auto" | "study-auto" | "glossary-auto" | "ad-mode" | "billing" | "orders" | "auto-submit";

const FALLBACK_MODELS: AiModelOption[] = [
  { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
  { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
];

export function AdminAutomationView({
  accessToken,
  onAdModeUpdated,
  initialTab,
  initialTabSignal = 0,
}: AdminAutomationViewProps) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [kvBusy, setKvBusy] = useState(false);
  const [cronBusy, setCronBusy] = useState(false);
  const [useFreshCache, setUseFreshCache] = useState(false);
  const [activeTab, setActiveTab] = useState<AutomationTab>(initialTab ?? "ai-auto");

  useEffect(() => {
    if (initialTab && initialTabSignal > 0) {
      setActiveTab(initialTab);
    }
  }, [initialTab, initialTabSignal]);

  async function handleKvRefresh() {
    if (!accessToken) return;
    setKvBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await syncKvCache(accessToken);
      setMessage(formatKvSyncSummary(result));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "KV 캐시 갱신에 실패했습니다.");
    } finally {
      setKvBusy(false);
    }
  }

  const [aiModels, setAiModels] = useState<AiModelOption[]>(FALLBACK_MODELS);
  const [aiAutoConfig, setAiAutoConfig] = useState<AiAutoConfigData>({});
  const [aiAutoCron, setAiAutoCron] = useState<string | undefined>();
  const [aiAutoSource, setAiAutoSource] = useState<string | undefined>();
  const [aiAutoKey, setAiAutoKey] = useState(0);

  const [studyAutoConfig, setStudyAutoConfig] = useState<StudyAutoConfigData>({});
  const [studyAutoStats, setStudyAutoStats] = useState<StudyAutoStats | null>(null);
  const [studyAutoCron, setStudyAutoCron] = useState<string | undefined>();
  const [studyAutoSource, setStudyAutoSource] = useState<string | undefined>();
  const [studyAutoKey, setStudyAutoKey] = useState(0);

  const [glossaryAutoConfig, setGlossaryAutoConfig] = useState<GlossaryAutoConfigData>({});
  const [glossaryAutoStats, setGlossaryAutoStats] = useState<GlossaryAutoStats | null>(null);
  const [glossaryAutoCron, setGlossaryAutoCron] = useState<string | undefined>();
  const [glossaryAutoSource, setGlossaryAutoSource] = useState<string | undefined>();
  const [glossaryAutoKey, setGlossaryAutoKey] = useState(0);

  const [adMode, setAdMode] = useState<AdModeResponse | null>(null);
  const [adModeKey, setAdModeKey] = useState(0);

  const loadAiModels = useCallback(async () => {
    if (!accessToken) return;
    try {
      const data = await apiRequest<{ models?: AiModelOption[] }>("/api/admin/questions/ai-models", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (Array.isArray(data.models) && data.models.length > 0) {
        setAiModels(data.models);
      }
    } catch {
      // Keep fallback model options if endpoint is unavailable.
    }
  }, [accessToken]);

  const loadAutoConfig = useCallback(async (forceFresh = false) => {
    if (!accessToken) return;
    const path = forceFresh
      ? "/api/admin/questions/ai-auto-config?fresh=true"
      : "/api/admin/questions/ai-auto-config";
    const data = await apiRequest<{
      enabled?: boolean;
      intervalMinutes?: number;
      cronSchedule?: string;
      dataSource?: string;
      availableModels?: AiModelOption[];
      config?: AiAutoConfigData;
    }>(path, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const nextCfg = data.config ?? {
      enabled: data.enabled ?? false,
      intervalMinutes: data.intervalMinutes ?? 60,
    };
    setAiAutoConfig(nextCfg);
    setAiAutoCron(data.cronSchedule);
    setAiAutoSource(data.dataSource);
    if (Array.isArray(data.availableModels) && data.availableModels.length > 0) {
      setAiModels(data.availableModels);
    }
    setAiAutoKey((current) => current + 1);
  }, [accessToken]);

  const loadStudyAutoConfig = useCallback(async (forceFresh = false) => {
    if (!accessToken) return;
    const path = forceFresh
      ? "/api/admin/questions/study-info-auto-config?fresh=true"
      : "/api/admin/questions/study-info-auto-config";
    const data = await apiRequest<{
      enabled?: boolean;
      intervalMinutes?: number;
      cronSchedule?: string;
      dataSource?: string;
      config?: StudyAutoConfigData;
      stats?: StudyAutoStats | null;
    }>(path, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const nextCfg = data.config ?? {
      enabled: data.enabled ?? false,
      intervalMinutes: data.intervalMinutes ?? 60,
    };
    setStudyAutoConfig(nextCfg);
    setStudyAutoStats(data.stats ?? null);
    setStudyAutoCron(data.cronSchedule);
    setStudyAutoSource(data.dataSource);
    setStudyAutoKey((current) => current + 1);
  }, [accessToken]);

  const loadGlossaryAutoConfig = useCallback(async (forceFresh = false) => {
    if (!accessToken) return;
    const path = forceFresh
      ? "/api/admin/glossary/auto-config?fresh=true"
      : "/api/admin/glossary/auto-config";
    const data = await apiRequest<{
      enabled?: boolean;
      intervalMinutes?: number;
      cronSchedule?: string;
      dataSource?: string;
      config?: GlossaryAutoConfigData;
      stats?: GlossaryAutoStats | null;
    }>(path, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const nextCfg = data.config ?? {
      enabled: data.enabled ?? false,
      intervalMinutes: data.intervalMinutes ?? 60,
    };
    setGlossaryAutoConfig(nextCfg);
    setGlossaryAutoStats(data.stats ?? null);
    setGlossaryAutoCron(data.cronSchedule);
    setGlossaryAutoSource(data.dataSource);
    setGlossaryAutoKey((current) => current + 1);
  }, [accessToken]);

  const loadAdMode = useCallback(async (forceFresh = false) => {
    if (!accessToken) return;
    const data = await getAdminAdMode(accessToken, forceFresh);
    setAdMode(data);
    setAdModeKey((current) => current + 1);
  }, [accessToken]);

  const loadAll = useCallback(async (forceFresh = false) => {
    if (!accessToken) return;
    setLoading(true);
    setError("");
    try {
      const results = await Promise.allSettled([
        loadAiModels(),
        loadAutoConfig(forceFresh),
        loadStudyAutoConfig(forceFresh),
        loadGlossaryAutoConfig(forceFresh),
        loadAdMode(forceFresh),
      ]);
      const allFailed = results.slice(1).every((res) => res.status === "rejected");
      if (allFailed) {
        const firstErr = results.slice(1).find((res): res is PromiseRejectedResult => res.status === "rejected");
        setError(
          firstErr?.reason instanceof Error
            ? firstErr.reason.message
            : "자동화 설정을 불러오지 못했습니다.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, loadAdMode, loadAiModels, loadAutoConfig, loadGlossaryAutoConfig, loadStudyAutoConfig]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  async function handleDisableAllCrons() {
    if (!accessToken) return;
    const targets: Array<{
      key: "ai" | "study" | "glossary";
      label: string;
      path: string;
    }> = [];
    if (aiAutoConfig.enabled) {
      targets.push({ key: "ai", label: "문제 자동등록", path: "/api/admin/questions/ai-auto-config" });
    }
    if (studyAutoConfig.enabled) {
      targets.push({ key: "study", label: "학습정보 자동생성", path: "/api/admin/questions/study-info-auto-config" });
    }
    if (glossaryAutoConfig.enabled) {
      targets.push({ key: "glossary", label: "용어수집·해설", path: "/api/admin/glossary/auto-config" });
    }
    if (targets.length === 0) {
      setMessage("이미 모든 자동화 크론이 꺼져 있습니다.");
      return;
    }

    setCronBusy(true);
    setMessage("");
    setError("");
    try {
      const results = await Promise.allSettled(
        targets.map(async (target) => {
          const data = await apiRequest<{ config?: Record<string, unknown> }>(target.path, {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ enabled: false }),
          });
          return { target, data };
        }),
      );
      const disabledLabels: string[] = [];
      const failedLabels: string[] = [];
      for (let i = 0; i < results.length; i += 1) {
        const result = results[i];
        const target = targets[i];
        if (result.status === "fulfilled") {
          disabledLabels.push(target.label);
          const nextCfg = result.value.data.config;
          if (target.key === "ai") {
            setAiAutoConfig((prev) => (nextCfg ? { ...prev, ...nextCfg, enabled: false } : { ...prev, enabled: false }));
            setAiAutoKey((c) => c + 1);
          } else if (target.key === "study") {
            setStudyAutoConfig((prev) => (nextCfg ? { ...prev, ...nextCfg, enabled: false } : { ...prev, enabled: false }));
            setStudyAutoKey((c) => c + 1);
          } else {
            setGlossaryAutoConfig((prev) => (nextCfg ? { ...prev, ...nextCfg, enabled: false } : { ...prev, enabled: false }));
            setGlossaryAutoKey((c) => c + 1);
          }
        } else {
          failedLabels.push(target.label);
        }
      }
      if (disabledLabels.length > 0) {
        setMessage(`자동화 크론을 껐습니다: ${disabledLabels.join(", ")}`);
      }
      if (failedLabels.length > 0) {
        setError(`중지에 실패한 항목: ${failedLabels.join(", ")}`);
      }
    } finally {
      setCronBusy(false);
    }
  }

  if (!accessToken) {
    return (
      <section className="admin-page">
        <div className="page-head-card">
          <p className="page-head-sub">관리자 로그인이 필요합니다.</p>
        </div>
      </section>
    );
  }

  const aiIntervalText = aiAutoConfig.intervalMinutes
    ? `${aiAutoConfig.intervalMinutes}분`
    : "-";
  const studyMissing = studyAutoStats?.missingCount;
  const glossaryMissing = glossaryAutoStats?.termOnlyCount ?? glossaryAutoStats?.missingCount;

  const activeCronCount =
    Number(Boolean(aiAutoConfig.enabled)) +
    Number(Boolean(studyAutoConfig.enabled)) +
    Number(Boolean(glossaryAutoConfig.enabled));

  return (
    <section className="admin-page">
      <div className="admin-top-bar">
        <h2>자동화 설정</h2>
        <div className="admin-top-actions">
          <label className="admin-checkbox-row admin-fresh-checkbox">
            <input
              type="checkbox"
              checked={useFreshCache}
              onChange={(event) => setUseFreshCache(event.target.checked)}
            />
            <span>D1 직접 조회 (?fresh=true)</span>
          </label>
          <button
            type="button"
            className="auth-button"
            onClick={() => void handleDisableAllCrons()}
            disabled={cronBusy || loading || activeCronCount === 0}
            title={activeCronCount === 0 ? "실행 중인 자동화 크론이 없습니다" : "활성화된 자동화 크론을 모두 중지합니다"}
          >
            <Power size={13} aria-hidden="true" />
            <span>{cronBusy ? "중지 중..." : `전체 크론 끄기${activeCronCount > 0 ? ` (${activeCronCount})` : ""}`}</span>
          </button>
          <button
            type="button"
            className="auth-button"
            onClick={() => void handleKvRefresh()}
            disabled={kvBusy || loading}
          >
            <RefreshCw size={13} className={kvBusy ? "spin" : ""} aria-hidden="true" />
            <span>{kvBusy ? "KV 적재 중..." : "KV 갱신"}</span>
          </button>
          <button
            type="button"
            className="auth-button admin-refresh-btn"
            onClick={() => void loadAll(useFreshCache)}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? "spin" : ""} aria-hidden="true" />
            <span>새로고침</span>
          </button>
        </div>
      </div>

      {error && <p className="form-feedback is-err">{error}</p>}
      {message && <p className="form-feedback is-ok">{message}</p>}

      {loading && aiAutoKey === 0 && studyAutoKey === 0 && glossaryAutoKey === 0 ? (
        <div className="q-card loading-card">
          <LoaderCircle className="spin" size={22} />
          <p>자동화 설정을 불러오는 중...</p>
        </div>
      ) : (
        <>
          <div className="admin-summary">
            <button
              type="button"
              className={`admin-kpi-card admin-kpi-btn${activeTab === "ai-auto" ? " is-active" : ""}`}
              onClick={() => setActiveTab("ai-auto")}
            >
              <span className="stat-metric-label">AI 문제 자동등록</span>
              <strong className={`stat-metric-val${aiAutoConfig.enabled ? " is-accent" : ""}`}>
                {aiAutoConfig.enabled ? "ON" : "OFF"}
              </strong>
              <span className="admin-kpi-sub">{aiIntervalText}</span>
            </button>
            <button
              type="button"
              className={`admin-kpi-card admin-kpi-btn${activeTab === "study-auto" ? " is-active" : ""}`}
              onClick={() => setActiveTab("study-auto")}
            >
              <span className="stat-metric-label">학습정보 자동생성</span>
              <strong className={`stat-metric-val${studyAutoConfig.enabled ? " is-accent" : ""}`}>
                {studyAutoConfig.enabled ? "ON" : "OFF"}
              </strong>
              <span className="admin-kpi-sub">
                {typeof studyMissing === "number" ? `누락 ${studyMissing}` : "-"}
              </span>
            </button>
            <button
              type="button"
              className={`admin-kpi-card admin-kpi-btn${activeTab === "glossary-auto" ? " is-active" : ""}`}
              onClick={() => setActiveTab("glossary-auto")}
            >
              <span className="stat-metric-label">용어수집 · 해설</span>
              <strong className={`stat-metric-val${glossaryAutoConfig.enabled ? " is-accent" : ""}`}>
                {glossaryAutoConfig.enabled ? "ON" : "OFF"}
              </strong>
              <span className="admin-kpi-sub">
                {typeof glossaryMissing === "number" ? `대기 ${glossaryMissing}` : "-"}
              </span>
            </button>
            <button
              type="button"
              className={`admin-kpi-card admin-kpi-btn${activeTab === "ad-mode" ? " is-active" : ""}`}
              onClick={() => setActiveTab("ad-mode")}
            >
              <span className="stat-metric-label">전체 광고</span>
              <strong className={`stat-metric-val${(adMode?.globalEnabled ?? adMode?.enabled) ? " is-accent" : ""}`}>
                {adMode ? ((adMode.globalEnabled ?? adMode.enabled) ? "ON" : "OFF") : "-"}
              </strong>
              <span className="admin-kpi-sub">
                {adMode?.testMode ? "테스트 광고" : "실광고"}
              </span>
            </button>
          </div>

          <div className="admin-tool-bar" role="tablist" aria-label="자동화 항목">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ai-auto"}
              className={`admin-tool-btn${aiAutoConfig.enabled ? " is-emerald" : ""}${activeTab === "ai-auto" ? " is-active" : ""}`}
              onClick={() => setActiveTab("ai-auto")}
            >
              <Clock size={13} aria-hidden="true" />
              <span>문제 자동등록 {aiAutoConfig.enabled ? "ON" : "OFF"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "study-auto"}
              className={`admin-tool-btn${studyAutoConfig.enabled ? " is-emerald" : ""}${activeTab === "study-auto" ? " is-active" : ""}`}
              onClick={() => setActiveTab("study-auto")}
            >
              <BookOpen size={13} aria-hidden="true" />
              <span>학습정보 {studyAutoConfig.enabled ? "ON" : "OFF"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "glossary-auto"}
              className={`admin-tool-btn${glossaryAutoConfig.enabled ? " is-emerald" : ""}${activeTab === "glossary-auto" ? " is-active" : ""}`}
              onClick={() => setActiveTab("glossary-auto")}
            >
              <BookOpen size={13} aria-hidden="true" />
              <span>용어수집 {glossaryAutoConfig.enabled ? "ON" : "OFF"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ad-mode"}
              className={`admin-tool-btn${(adMode?.globalEnabled ?? adMode?.enabled) ? " is-emerald" : ""}${activeTab === "ad-mode" ? " is-active" : ""}`}
              onClick={() => setActiveTab("ad-mode")}
            >
              <Power size={13} aria-hidden="true" />
              <span>광고 모드 {adMode ? ((adMode.globalEnabled ?? adMode.enabled) ? "ON" : "OFF") : "-"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "billing"}
              className={`admin-tool-btn${activeTab === "billing" ? " is-active" : ""}`}
              onClick={() => setActiveTab("billing")}
            >
              <CreditCard size={13} aria-hidden="true" />
              <span>결제 상품</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "orders"}
              className={`admin-tool-btn${activeTab === "orders" ? " is-active" : ""}`}
              onClick={() => setActiveTab("orders")}
            >
              <ReceiptText size={13} aria-hidden="true" />
              <span>전체 주문내역</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "auto-submit"}
              className={`admin-tool-btn${activeTab === "auto-submit" ? " is-active" : ""}`}
              onClick={() => setActiveTab("auto-submit")}
            >
              <FlaskConical size={13} aria-hidden="true" />
              <span>자동 제출</span>
            </button>
          </div>

          {activeTab === "ai-auto" && (
            <AiAutoConfigSection
              key={`ai-auto-${aiAutoKey}`}
              accessToken={accessToken}
              models={aiModels}
              config={aiAutoConfig}
              cronSchedule={aiAutoCron}
              dataSource={aiAutoSource}
              onUpdated={(nextCfg, nextCron, nextModels) => {
                setAiAutoConfig(nextCfg);
                if (nextCron !== undefined) setAiAutoCron(nextCron);
                if (Array.isArray(nextModels) && nextModels.length > 0) setAiModels(nextModels);
              }}
              onMessage={setMessage}
              onAfterRun={async () => {
                await loadAutoConfig(useFreshCache).catch(() => {});
              }}
            />
          )}

          {activeTab === "study-auto" && (
            <StudyAutoConfigSection
              key={`study-auto-${studyAutoKey}`}
              accessToken={accessToken}
              models={aiModels}
              config={studyAutoConfig}
              stats={studyAutoStats}
              cronSchedule={studyAutoCron}
              dataSource={studyAutoSource}
              onUpdated={(nextCfg, nextStats) => {
                setStudyAutoConfig(nextCfg);
                if (nextStats !== undefined) setStudyAutoStats(nextStats);
              }}
              onMessage={setMessage}
              onAfterRun={async () => {
                await loadStudyAutoConfig(useFreshCache).catch(() => {});
              }}
            />
          )}

          {activeTab === "glossary-auto" && (
            <GlossaryAutoConfigSection
              key={`glossary-auto-${glossaryAutoKey}`}
              accessToken={accessToken}
              models={aiModels}
              config={glossaryAutoConfig}
              stats={glossaryAutoStats}
              cronSchedule={glossaryAutoCron}
              dataSource={glossaryAutoSource}
              onUpdated={(nextCfg, nextStats) => {
                setGlossaryAutoConfig(nextCfg);
                if (nextStats !== undefined) setGlossaryAutoStats(nextStats);
              }}
              onMessage={setMessage}
              onAfterRun={async () => {
                await loadGlossaryAutoConfig(useFreshCache).catch(() => {});
              }}
            />
          )}

          {activeTab === "ad-mode" && (
            <AdminAdModeSection
              key={`ad-mode-${adModeKey}`}
              accessToken={accessToken}
              adMode={adMode}
              onUpdated={(next) => {
                setAdMode(next);
                onAdModeUpdated?.(next);
              }}
              onMessage={setMessage}
              onError={setError}
            />
          )}

          {activeTab === "billing" && (
            <BillingProductSyncCard accessToken={accessToken} section="products" />
          )}

          {activeTab === "orders" && (
            <BillingProductSyncCard accessToken={accessToken} section="orders" />
          )}

          {activeTab === "auto-submit" && (
            <AdminAutoSubmitSection onMessage={setMessage} />
          )}
        </>
      )}
    </section>
  );
}
