import { useState } from "react";
import { apiRequest } from "../../api";
import type { AiModelOption } from "./AiAutoConfigSection";

export type StudyAutoConfigData = {
  enabled?: boolean;
  intervalMinutes?: number;
  intervalHours?: number;
  model?: string;
  batchSize?: number;
  count?: number;
  lastStatus?: string;
  lastUpdatedCount?: number;
  lastRunAt?: string;
  nextRunAt?: string;
  lastError?: string;
};

export type StudyAutoStats = {
  totalQuestions?: number;
  filledCount?: number;
  missingCount?: number;
};

type StudyAutoConfigSectionProps = {
  accessToken: string;
  models: AiModelOption[];
  config: StudyAutoConfigData;
  stats?: StudyAutoStats | null;
  cronSchedule?: string;
  dataSource?: string;
  onUpdated: (config: StudyAutoConfigData, stats?: StudyAutoStats | null) => void;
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

export function StudyAutoConfigSection({
  accessToken,
  models,
  config,
  stats,
  cronSchedule,
  dataSource,
  onUpdated,
  onMessage,
  onAfterRun,
}: StudyAutoConfigSectionProps) {
  const [enabled, setEnabled] = useState(Boolean(config.enabled));
  const [intervalMinutes, setIntervalMinutes] = useState(
    Number(config.intervalMinutes) || (Number(config.intervalHours) ? Number(config.intervalHours) * 60 : 60),
  );
  const [model, setModel] = useState(config.model || models[0]?.id || "gemini-3.5-flash-lite");
  const [batchSize, setBatchSize] = useState(Number(config.batchSize || config.count) || 10);
  const [busy, setBusy] = useState(false);

  const statusMap: Record<string, string> = {
    success: "성공",
    error: "오류",
    idle: "대기",
    empty: "누락 없음",
  };
  const lastStatusText = statusMap[config.lastStatus || ""] || config.lastStatus || "-";

  async function save() {
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 10080) {
      onMessage("실행 주기는 5~10080분 사이의 정수로 입력해 주세요.");
      return;
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 20) {
      onMessage("회당 처리 수는 1~20 사이의 정수로 입력해 주세요.");
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, string | number | boolean> = {
        enabled,
        model,
        intervalMinutes,
        batchSize,
        count: batchSize,
      };
      if (intervalMinutes >= 60 && intervalMinutes % 60 === 0) {
        payload.intervalHours = intervalMinutes / 60;
      }
      const data = await apiRequest<{
        config?: StudyAutoConfigData;
        stats?: StudyAutoStats | null;
      }>("/api/admin/questions/study-info-auto-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(payload),
      });
      onUpdated(data.config ?? { ...config, ...payload }, data.stats ?? stats);
      onMessage("학습정보 자동생성 설정을 저장했습니다.");
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "학습정보 자동생성 설정 저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    setBusy(true);
    try {
      await apiRequest<{ ok?: boolean }>("/api/admin/questions/study-info-auto-config/run-now", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      onMessage("학습정보 자동생성을 1회 실행했습니다.");
      await onAfterRun();
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "학습정보 자동생성 실행에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-auto-config">
      <div className="admin-section-header">
        <h3>학습정보 자동생성 설정</h3>
        <span className={`admin-status-text${config.enabled ? " is-on" : ""}`}>
          {config.enabled ? `ON (${intervalMinutes}분마다 최대 ${batchSize}문항)` : "OFF (중지됨)"}
        </span>
      </div>
      {stats && typeof stats.missingCount === "number" && (
        <p className="admin-status-summary">
          누락 {stats.missingCount}문항 / 전체 {stats.totalQuestions ?? "-"}문항 (완료 {stats.filledCount ?? "-"})
        </p>
      )}
      <div className="admin-status-meta">
        <span>최근 실행: {config.lastRunAt ? `${formatTime(config.lastRunAt)} (${lastStatusText}${config.lastUpdatedCount ? ` · ${config.lastUpdatedCount}문항 업데이트` : ""})` : `없음 (${lastStatusText})`}</span>
        <span>다음 실행: {config.enabled && config.nextRunAt ? formatTime(config.nextRunAt) : "-"}</span>
        {cronSchedule && <span>cron: {cronSchedule}</span>}
        {dataSource && <span>조회: {dataSource === "db" ? "D1" : dataSource.toUpperCase()}</span>}
      </div>
      {config.lastError && <p className="admin-error">최근 오류: {config.lastError}</p>}

      <label className="admin-checkbox-row">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span>자동생성 사용</span>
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
      <label>
        회당 처리 수 (1~20)
        <input
          type="number"
          min={1}
          max={20}
          value={batchSize}
          onChange={(event) => setBatchSize(Number(event.target.value) || 1)}
        />
      </label>
      <div className="admin-actions-row">
        <button type="button" className="auth-submit" disabled={busy} onClick={() => void save()}>설정 저장</button>
        <button type="button" className="auth-button" disabled={busy} onClick={() => void runNow()}>지금 1회 실행</button>
      </div>
    </div>
  );
}
