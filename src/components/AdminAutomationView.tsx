import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Clock,
  FlaskConical,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { apiRequest } from "../api";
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

type AdminAutomationViewProps = {
  accessToken?: string;
};

type AutomationTab = "ai-auto" | "study-auto" | "glossary-auto" | "auto-submit";

const FALLBACK_MODELS: AiModelOption[] = [
  { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
  { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
];

export function AdminAutomationView({ accessToken }: AdminAutomationViewProps) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [kvBusy, setKvBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<AutomationTab>("ai-auto");

  async function handleKvRefresh() {
    if (!accessToken) return;
    setKvBusy(true);
    setMessage("");
    setError("");
    try {
      await Promise.allSettled([
        apiRequest("/api/admin/questions/study-info-auto-config/run-now", {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
        apiRequest("/api/admin/glossary/auto-config/run-now", {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      ]);
      setMessage("최근 문제 학습 용어 및 KV 캐시가 성공적으로 갱신되었습니다.");
      await loadAll();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "KV 갱신에 실패했습니다.");
    } finally {
      setKvBusy(false);
    }
  }

  const [aiModels, setAiModels] = useState<AiModelOption[]>(FALLBACK_MODELS);
  const [aiAutoConfig, setAiAutoConfig] = useState<AiAutoConfigData>({});
  const [aiAutoCron, setAiAutoCron] = useState<string | undefined>();
  const [aiAutoKey, setAiAutoKey] = useState(0);

  const [studyAutoConfig, setStudyAutoConfig] = useState<StudyAutoConfigData>({});
  const [studyAutoStats, setStudyAutoStats] = useState<StudyAutoStats | null>(null);
  const [studyAutoKey, setStudyAutoKey] = useState(0);

  const [glossaryAutoConfig, setGlossaryAutoConfig] = useState<GlossaryAutoConfigData>({});
  const [glossaryAutoStats, setGlossaryAutoStats] = useState<GlossaryAutoStats | null>(null);
  const [glossaryAutoKey, setGlossaryAutoKey] = useState(0);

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

  const loadAutoConfig = useCallback(async () => {
    if (!accessToken) return;
    const data = await apiRequest<{
      enabled?: boolean;
      intervalMinutes?: number;
      cronSchedule?: string;
      availableModels?: AiModelOption[];
      config?: AiAutoConfigData;
    }>("/api/admin/questions/ai-auto-config", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const nextCfg = data.config ?? {
      enabled: data.enabled ?? false,
      intervalMinutes: data.intervalMinutes ?? 60,
    };
    setAiAutoConfig(nextCfg);
    setAiAutoCron(data.cronSchedule);
    if (Array.isArray(data.availableModels) && data.availableModels.length > 0) {
      setAiModels(data.availableModels);
    }
    setAiAutoKey((current) => current + 1);
  }, [accessToken]);

  const loadStudyAutoConfig = useCallback(async () => {
    if (!accessToken) return;
    const data = await apiRequest<{
      enabled?: boolean;
      intervalMinutes?: number;
      config?: StudyAutoConfigData;
      stats?: StudyAutoStats | null;
    }>("/api/admin/questions/study-info-auto-config", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const nextCfg = data.config ?? {
      enabled: data.enabled ?? false,
      intervalMinutes: data.intervalMinutes ?? 60,
    };
    setStudyAutoConfig(nextCfg);
    setStudyAutoStats(data.stats ?? null);
    setStudyAutoKey((current) => current + 1);
  }, [accessToken]);

  const loadGlossaryAutoConfig = useCallback(async () => {
    if (!accessToken) return;
    const data = await apiRequest<{
      enabled?: boolean;
      intervalMinutes?: number;
      config?: GlossaryAutoConfigData;
      stats?: GlossaryAutoStats | null;
    }>("/api/admin/glossary/auto-config", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const nextCfg = data.config ?? {
      enabled: data.enabled ?? false,
      intervalMinutes: data.intervalMinutes ?? 60,
    };
    setGlossaryAutoConfig(nextCfg);
    setGlossaryAutoStats(data.stats ?? null);
    setGlossaryAutoKey((current) => current + 1);
  }, [accessToken]);

  const loadAll = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError("");
    try {
      const results = await Promise.allSettled([
        loadAiModels(),
        loadAutoConfig(),
        loadStudyAutoConfig(),
        loadGlossaryAutoConfig(),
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
  }, [accessToken, loadAiModels, loadAutoConfig, loadGlossaryAutoConfig, loadStudyAutoConfig]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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

  return (
    <section className="admin-page">
      <div className="admin-top-bar">
        <h2>자동화 설정</h2>
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            type="button"
            className="auth-button"
            onClick={() => void handleKvRefresh()}
            disabled={kvBusy || loading}
          >
            <RefreshCw size={13} className={kvBusy ? "spin" : ""} aria-hidden="true" />
            <span>{kvBusy ? "KV 갱신 중..." : "KV 갱신"}</span>
          </button>
          <button
            type="button"
            className="auth-button admin-refresh-btn"
            onClick={() => void loadAll()}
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
              onUpdated={(nextCfg, nextCron, nextModels) => {
                setAiAutoConfig(nextCfg);
                if (nextCron !== undefined) setAiAutoCron(nextCron);
                if (Array.isArray(nextModels) && nextModels.length > 0) setAiModels(nextModels);
              }}
              onMessage={setMessage}
              onAfterRun={async () => {
                await loadAutoConfig().catch(() => {});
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
              onUpdated={(nextCfg, nextStats) => {
                setStudyAutoConfig(nextCfg);
                if (nextStats !== undefined) setStudyAutoStats(nextStats);
              }}
              onMessage={setMessage}
              onAfterRun={async () => {
                await loadStudyAutoConfig().catch(() => {});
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
              onUpdated={(nextCfg, nextStats) => {
                setGlossaryAutoConfig(nextCfg);
                if (nextStats !== undefined) setGlossaryAutoStats(nextStats);
              }}
              onMessage={setMessage}
              onAfterRun={async () => {
                await loadGlossaryAutoConfig().catch(() => {});
              }}
            />
          )}

          {activeTab === "auto-submit" && (
            <AdminAutoSubmitSection onMessage={setMessage} />
          )}
        </>
      )}
    </section>
  );
}
