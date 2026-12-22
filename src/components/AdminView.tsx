import { useEffect, useState, type FormEvent } from "react";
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
import { ShuffleAnswersSection } from "./admin/ShuffleAnswersSection";
import { AdminAutoSubmitSection } from "./admin/AdminAutoSubmitSection";

type AdminViewProps = { accessToken?: string };

const FALLBACK_MODELS: AiModelOption[] = [
  { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
  { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
];

type AdminQuestion = {
  id?: string;
  no?: number;
  q?: string;
  topic?: string;
  level?: string;
  category?: string;
  options?: string[];
  answer?: number;
  explain?: string;
  studyInfo?: string;
};

type AdminStats = {
  summary?: { totalQuestions?: number; totalSubmissions?: number; correctRate?: number };
  total?: number;
  questions?: AdminQuestion[];
};

export function AdminView({ accessToken }: AdminViewProps) {
  const [data, setData] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<AdminQuestion | null>(null);
  const [actionError, setActionError] = useState("");
  const [aiTopic, setAiTopic] = useState("");
  const [aiCount, setAiCount] = useState(5);
  const [aiCategory, setAiCategory] = useState("essential");
  const [aiLevel, setAiLevel] = useState("");
  const [aiModel, setAiModel] = useState("gemini-2.5-flash");
  const [aiModels, setAiModels] = useState<AiModelOption[]>(FALLBACK_MODELS);
  const [aiMessage, setAiMessage] = useState("");
  const [aiAutoConfig, setAiAutoConfig] = useState<AiAutoConfigData>({});
  const [aiAutoCron, setAiAutoCron] = useState<string | undefined>();
  const [aiAutoKey, setAiAutoKey] = useState(0);
  const [studyAutoConfig, setStudyAutoConfig] = useState<StudyAutoConfigData>({});
  const [studyAutoStats, setStudyAutoStats] = useState<StudyAutoStats | null>(null);
  const [studyAutoKey, setStudyAutoKey] = useState(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statsSearch, setStatsSearch] = useState("");
  const [statsTopic, setStatsTopic] = useState("");
  const [statsLevelFilter, setStatsLevelFilter] = useState("");
  const [statsCategoryFilter, setStatsCategoryFilter] = useState("all");
  const [statsSort, setStatsSort] = useState("no_asc");

  async function generateAiQuestions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken) return;
    setAiMessage("");
    try {
      const body: Record<string, string | number> = {
        count: aiCount,
        category: aiCategory,
        model: aiModel,
      };
      if (aiLevel) body.level = aiLevel;
      if (aiTopic.trim()) body.topic = aiTopic.trim();
      const data = await apiRequest<{ generatedCount?: number; questions?: unknown[] }>("/api/admin/questions/ai-generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(body),
      });
      setAiMessage(`AI 문제가 ${data.generatedCount ?? data.questions?.length ?? aiCount}개 생성되었습니다.`);
      await loadStats();
    } catch (caught) {
      setAiMessage(caught instanceof Error ? caught.message : "AI 문제 생성에 실패했습니다.");
    }
  }

  async function loadAiModels() {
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
  }

  async function loadAutoConfig() {
    if (!accessToken) return;
    try {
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
    } catch {
      // Older API deployments may not expose this optional configuration endpoint.
    }
  }

  async function loadStudyAutoConfig() {
    if (!accessToken) return;
    try {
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
    } catch {
      // Older API deployments may not expose this optional endpoint.
    }
  }

  async function loadStats() {
    if (!accessToken) return;
    setLoading(true);
    setError("");
    try {
      setData(await apiRequest<AdminStats>("/api/admin/questions/stats", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "관리자 통계를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStats();
    void loadAiModels();
    void loadAutoConfig();
    void loadStudyAutoConfig();
  }, [accessToken]);

  async function saveQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !accessToken) return;
    setActionError("");
    const options = (editing.options ?? []).map((option) => option.trim()).filter(Boolean);
    if (options.length < 2) {
      setActionError("보기는 최소 2개 이상 입력해야 합니다.");
      return;
    }
    if (typeof editing.answer !== "number" || editing.answer < 0 || editing.answer >= options.length) {
      setActionError("정답 보기 번호가 올바르지 않습니다.");
      return;
    }
    try {
      await apiRequest<{ ok?: boolean }>(`/api/admin/questions/${encodeURIComponent(String(editing.id || `q_${editing.no}`))}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ ...editing, options }),
      });
      setEditing(null);
      await loadStats();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "문제 수정에 실패했습니다.");
    }
  }

  async function deleteQuestion(question: AdminQuestion) {
    if (!accessToken) return;
    setActionError("");
    setConfirmDeleteId(null);
    try {
      await apiRequest<{ ok?: boolean }>(`/api/admin/questions/${encodeURIComponent(String(question.id || `q_${question.no}`))}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      await loadStats();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "문제 삭제에 실패했습니다.");
    }
  }

  if (!accessToken) return <section className="admin-page"><p>관리자 로그인이 필요합니다.</p></section>;
  if (loading) return <section className="admin-page"><p>관리자 통계를 불러오는 중...</p></section>;
  if (error) return <section className="admin-page"><p className="admin-error">{error}</p></section>;

  const summary = data?.summary;
  return (
    <section className="admin-page">
      <h2>관리자 통계</h2>
      {actionError && <p className="admin-error">{actionError}</p>}
      <form className="admin-ai-form" onSubmit={generateAiQuestions}>
        <h3>AI 문제 생성</h3>
        <label>
          모델
          <select value={aiModel} onChange={(event) => setAiModel(event.target.value)}>
            {aiModels.map((item) => (
              <option key={item.id} value={item.id}>{item.name || item.id}</option>
            ))}
          </select>
        </label>
        <label>주제<input value={aiTopic} onChange={(event) => setAiTopic(event.target.value)} /></label>
        <label>분류<select value={aiCategory} onChange={(event) => setAiCategory(event.target.value)}><option value="essential">필수</option><option value="anyone">누구나</option></select></label>
        <label>난이도<select value={aiLevel} onChange={(event) => setAiLevel(event.target.value)}><option value="">전체</option><option value="하">하</option><option value="중">중</option><option value="상">상</option></select></label>
        <label>개수<input type="number" min={1} max={50} value={aiCount} onChange={(event) => setAiCount(Number(event.target.value) || 1)} /></label>
        <button type="submit" className="auth-submit">AI 생성</button>
      </form>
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
        onMessage={setAiMessage}
        onAfterRun={async () => {
          await loadStats();
          await loadAutoConfig();
        }}
      />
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
        onMessage={setAiMessage}
        onAfterRun={async () => {
          await loadStats();
          await loadStudyAutoConfig();
        }}
      />
      <ShuffleAnswersSection
        accessToken={accessToken}
        onMessage={setAiMessage}
        onAfterRun={loadStats}
      />
      <AdminAutoSubmitSection onMessage={setAiMessage} />
      {aiMessage && <p>{aiMessage}</p>}
      <div className="admin-filter-panel">
        <input
          type="search"
          value={statsSearch}
          onChange={(event) => setStatsSearch(event.target.value)}
          placeholder="문제·주제·보기·해설 통합 검색"
        />
        <input
          value={statsTopic}
          onChange={(event) => setStatsTopic(event.target.value)}
          placeholder="주제 필터"
        />
        <select value={statsLevelFilter} onChange={(event) => setStatsLevelFilter(event.target.value)}>
          <option value="">난이도 전체</option>
          <option value="하">하</option>
          <option value="중">중</option>
          <option value="상">상</option>
        </select>
        <select value={statsCategoryFilter} onChange={(event) => setStatsCategoryFilter(event.target.value)}>
          <option value="all">분류 전체</option>
          <option value="essential">필수</option>
          <option value="anyone">누구나</option>
        </select>
        <select value={statsSort} onChange={(event) => setStatsSort(event.target.value)}>
          <option value="no_asc">번호 오름차순</option>
          <option value="no_desc">번호 내림차순</option>
          <option value="topic_asc">주제순</option>
        </select>
      </div>
      <div className="admin-summary">
        <div>문항 {summary?.totalQuestions ?? data?.total ?? data?.questions?.length ?? 0}</div>
        <div>누적 답변 {summary?.totalSubmissions ?? 0}</div>
        <div>전체 정답률 {typeof summary?.correctRate === "number" ? `${summary.correctRate}%` : "-"}</div>
      </div>

      {editing && (
        <form className="admin-edit-form" onSubmit={saveQuestion}>
          <h3>문항 #{editing.no ?? editing.id} 수정</h3>
          <div className="admin-inline-fields">
            <label>분류<select value={editing.category === "anyone" ? "anyone" : "essential"} onChange={(event) => setEditing({ ...editing, category: event.target.value })}><option value="essential">필수 문제</option><option value="anyone">누구나 문제</option></select></label>
            <label>난이도<select value={["하", "중", "상"].includes(editing.level || "") ? editing.level : "중"} onChange={(event) => setEditing({ ...editing, level: event.target.value })}><option value="하">하</option><option value="중">중</option><option value="상">상</option></select></label>
          </div>
          <label>주제<input value={editing.topic || ""} onChange={(event) => setEditing({ ...editing, topic: event.target.value })} /></label>
          <label>문제<textarea value={editing.q || ""} onChange={(event) => setEditing({ ...editing, q: event.target.value })} /></label>
          <fieldset className="admin-option-editor">
            <legend>보기 및 정답</legend>
            {(editing.options?.length ? editing.options : ["", "", "", ""]).slice(0, 4).map((option, index) => (
              <label key={index}>
                <input type="radio" name="editingAnswer" checked={editing.answer === index} onChange={() => setEditing({ ...editing, answer: index })} />
                <input
                  value={option}
                  onChange={(event) => {
                    const nextOptions = [...(editing.options?.length ? editing.options : ["", "", "", ""]).slice(0, 4)];
                    nextOptions[index] = event.target.value;
                    setEditing({ ...editing, options: nextOptions });
                  }}
                  placeholder={`보기 ${index + 1}${index < 2 ? " (필수)" : " (선택)"}`}
                />
              </label>
            ))}
          </fieldset>
          <label>해설<textarea value={editing.explain || ""} onChange={(event) => setEditing({ ...editing, explain: event.target.value })} /></label>
          <label>학습 정보<textarea value={editing.studyInfo || ""} onChange={(event) => setEditing({ ...editing, studyInfo: event.target.value })} /></label>
          <div>
            <button type="submit">저장</button>
            <button type="button" onClick={() => setEditing(null)}>취소</button>
          </div>
        </form>
      )}

      <div className="admin-question-list">
        {(data?.questions ?? [])
          .filter((question) => {
            const haystack = [question.no, question.topic, question.q, question.explain, ...(question.options ?? [])]
              .map((value) => String(value ?? "").toLowerCase())
              .join(" ");
            return (!statsSearch || haystack.includes(statsSearch.trim().toLowerCase()))
              && (!statsTopic || String(question.topic || "").toLowerCase().includes(statsTopic.trim().toLowerCase()))
              && (!statsLevelFilter || question.level === statsLevelFilter)
              && (statsCategoryFilter === "all" || question.category === statsCategoryFilter);
          })
          .slice()
          .sort((a, b) => {
            if (statsSort === "no_desc") return (b.no ?? 0) - (a.no ?? 0);
            if (statsSort === "topic_asc") return String(a.topic || "").localeCompare(String(b.topic || ""));
            return (a.no ?? 0) - (b.no ?? 0);
          })
          .map((question) => (
          <article key={question.id ?? question.no}>
            <strong>#{question.no ?? question.id}</strong>
            <span>{question.topic || "-"}</span>
            <p>{question.q || "-"}</p>
            <div className="admin-actions-row">
              <button type="button" className="auth-button" onClick={() => setEditing(question)}>수정</button>
              {confirmDeleteId === String(question.id ?? question.no) ? (
                <span className="inline-confirm">
                  <button type="button" className="danger-btn" onClick={() => void deleteQuestion(question)}>확인 삭제</button>
                  <button type="button" className="auth-button" onClick={() => setConfirmDeleteId(null)}>취소</button>
                </span>
              ) : (
                <button type="button" className="auth-button" onClick={() => setConfirmDeleteId(String(question.id ?? question.no))}>삭제</button>
              )}
            </div>
          </article>
          ))}
      </div>
    </section>
  );
}
