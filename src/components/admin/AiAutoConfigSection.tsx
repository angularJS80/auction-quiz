import { useState } from "react";
import { apiRequest } from "../../api";

export type AiModelOption = {
  id: string;
  name?: string;
  description?: string;
};

export type AiAutoConfigData = {
  enabled?: boolean;
  intervalMinutes?: number;
  intervalHours?: number;
  model?: string;
  category?: string;
  level?: string;
  topic?: string;
  count?: number;
  lastStatus?: string;
  lastGeneratedCount?: number;
  lastRunAt?: string;
  nextRunAt?: string;
  lastError?: string;
};

type AiAutoConfigSectionProps = {
  accessToken: string;
  models: AiModelOption[];
  config: AiAutoConfigData;
  cronSchedule?: string;
  dataSource?: string;
  onUpdated: (config: AiAutoConfigData, cronSchedule?: string, availableModels?: AiModelOption[]) => void;
  onMessage: (message: string) => void;
  onAfterRun: () => Promise<void>;
};

const PRESET_MINUTES = [5, 10, 15, 30, 60, 180, 360, 1440];

function formatTime(value?: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AiAutoConfigSection({
  accessToken,
  models,
  config,
  cronSchedule,
  dataSource,
  onUpdated,
  onMessage,
  onAfterRun,
}: AiAutoConfigSectionProps) {
  const [enabled, setEnabled] = useState(Boolean(config.enabled));
  const [intervalMinutes, setIntervalMinutes] = useState(
    Number(config.intervalMinutes) || (Number(config.intervalHours) ? Number(config.intervalHours) * 60 : 60),
  );
  const [model, setModel] = useState(config.model || models[0]?.id || "gemini-3.5-flash-lite");
  const [category, setCategory] = useState(config.category || "essential");
  const [level, setLevel] = useState(config.level || "");
  const [topic, setTopic] = useState(config.topic || "");
  const [count, setCount] = useState(Number(config.count) || 5);
  const [busy, setBusy] = useState(false);

  const statusMap: Record<string, string> = { success: "성공", error: "오류", idle: "대기" };
  const lastStatusText = statusMap[config.lastStatus || ""] || config.lastStatus || "-";

  async function save() {
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 10080) {
      onMessage("자동등록 주기는 5~10080분 사이의 정수로 입력해 주세요.");
      return;
    }
    if (!Number.isInteger(count) || count < 1 || count > 10) {
      onMessage("회당 문항 수는 1~10 사이의 정수로 입력해 주세요.");
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, string | number | boolean | undefined> = {
        enabled,
        intervalMinutes,
        model,
        category,
        level: level || undefined,
        topic: topic.trim() || undefined,
        count,
      };
      if (intervalMinutes >= 60 && intervalMinutes % 60 === 0) {
        payload.intervalHours = intervalMinutes / 60;
      }
      const data = await apiRequest<{
        config?: AiAutoConfigData;
        cronSchedule?: string;
        availableModels?: AiModelOption[];
      }>("/api/admin/questions/ai-auto-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(payload),
      });
      onUpdated(data.config ?? { ...config, ...payload }, data.cronSchedule ?? cronSchedule, data.availableModels);
      onMessage("AI 자동등록 설정을 저장했습니다.");
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "AI 자동등록 설정 저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    setBusy(true);
    try {
      await apiRequest<{ ok?: boolean }>("/api/admin/questions/ai-auto-config/run-now", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      onMessage("AI 자동등록을 1회 실행했습니다.");
      await onAfterRun();
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "AI 자동등록 실행에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-auto-config">
      <div className="admin-section-header">
        <h3>AI 자동등록 설정</h3>
        <span className={`admin-status-text${config.enabled ? " is-on" : ""}`}>
          {config.enabled ? `ON (${intervalMinutes}분마다 ${count}문항)` : "OFF (중지됨)"}
        </span>
      </div>
      <div className="admin-status-meta">
        <span>최근 실행: {config.lastRunAt ? `${formatTime(config.lastRunAt)} (${lastStatusText}${config.lastGeneratedCount ? ` · ${config.lastGeneratedCount}문항` : ""})` : `없음 (${lastStatusText})`}</span>
        <span>다음 실행: {config.enabled && config.nextRunAt ? formatTime(config.nextRunAt) : "-"}</span>
        {cronSchedule && <span>cron: {cronSchedule}</span>}
        {dataSource && <span>조회: {dataSource === "db" ? "D1" : dataSource.toUpperCase()}</span>}
      </div>
      {config.lastError && <p className="admin-error">최근 오류: {config.lastError}</p>}

      <label className="admin-checkbox-row">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span>자동등록 사용</span>
      </label>
      <div className="admin-inline-fields">
        <label>
          모델
          <select value={model} onChange={(event) => setModel(event.target.value)}>
            {models.map((item) => (
              <option key={item.id} value={item.id}>{item.name || item.id}</option>
            ))}
          </select>
        </label>
        <label>
          간격(분, 5~10080)
          <input
            type="number"
            min={5}
            max={10080}
            value={intervalMinutes}
            onChange={(event) => setIntervalMinutes(Number(event.target.value) || 5)}
          />
        </label>
      </div>
      <div className="admin-preset-row">
        {PRESET_MINUTES.map((minutes) => (
          <button
            type="button"
            key={minutes}
            className={`admin-preset-btn${intervalMinutes === minutes ? " active" : ""}`}
            onClick={() => setIntervalMinutes(minutes)}
          >
            {minutes >= 60 ? `${minutes / 60}시간` : `${minutes}분`}
          </button>
        ))}
      </div>
      <div className="admin-inline-fields">
        <label>
          분류
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="essential">일일</option>
            <option value="practice">연습</option>
            <option value="anyone">누구나</option>
          </select>
        </label>
        <label>
          난이도
          <select value={level} onChange={(event) => setLevel(event.target.value)}>
            <option value="">전체</option>
            <option value="하">하</option>
            <option value="중">중</option>
            <option value="상">상</option>
          </select>
        </label>
      </div>
      <div className="admin-inline-fields">
        <label>
          주제 (선택)
          <input value={topic} onChange={(event) => setTopic(event.target.value)} />
        </label>
        <label>
          회당 문항 수 (1~10)
          <input type="number" min={1} max={10} value={count} onChange={(event) => setCount(Number(event.target.value) || 1)} />
        </label>
      </div>
      <div className="admin-actions-row">
        <button type="button" className="auth-submit" disabled={busy} onClick={() => void save()}>설정 저장</button>
        <button type="button" className="auth-button" disabled={busy} onClick={() => void runNow()}>지금 1회 실행</button>
      </div>
    </div>
  );
}
