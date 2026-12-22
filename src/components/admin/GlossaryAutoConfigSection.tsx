import { useState } from "react";
import { apiRequest } from "../../api";
import type { AiModelOption } from "./AiAutoConfigSection";

export type GlossaryAutoConfigData = {
  enabled?: boolean;
  intervalMinutes?: number;
  intervalHours?: number;
  model?: string;
  batchSize?: number;
  count?: number;
  extractFromQuestions?: boolean;
  lastStatus?: string;
  lastExtractedCount?: number;
  lastUpdatedCount?: number;
  lastRunAt?: string;
  nextRunAt?: string;
  lastError?: string | null;
};

export type GlossaryAutoStats = {
  totalTerms?: number;
  missingCount?: number;
  filledCount?: number;
  readyCount?: number;
  termOnlyCount?: number;
  totalQuestions?: number;
};

type GlossaryAutoConfigSectionProps = {
  accessToken: string;
  models: AiModelOption[];
  config: GlossaryAutoConfigData;
  stats?: GlossaryAutoStats | null;
  onUpdated: (config: GlossaryAutoConfigData, stats?: GlossaryAutoStats | null) => void;
  onMessage: (message: string) => void;
  onAfterRun: () => Promise<void>;
};

const PRESET_MINUTES = [1, 5, 10, 15, 30, 60, 180, 360, 1440];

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

export function GlossaryAutoConfigSection({
  accessToken,
  models,
  config,
  stats,
  onUpdated,
  onMessage,
  onAfterRun,
}: GlossaryAutoConfigSectionProps) {
  const [enabled, setEnabled] = useState(Boolean(config.enabled));
  const [intervalMinutes, setIntervalMinutes] = useState(
    Number(config.intervalMinutes) || (Number(config.intervalHours) ? Number(config.intervalHours) * 60 : 60),
  );
  const [model, setModel] = useState(config.model || models[0]?.id || "gemini-3.5-flash-lite");
  const [batchSize, setBatchSize] = useState(Number(config.batchSize || config.count) || 5);
  const [extractOnRun, setExtractOnRun] = useState(config.extractFromQuestions !== false);
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);

  const statusMap: Record<string, string> = {
    success: "성공",
    error: "오류",
    idle: "대기",
    empty: "누락 없음",
  };
  const lastStatusText = statusMap[config.lastStatus || ""] || config.lastStatus || "-";

  const readyCount = stats?.readyCount ?? stats?.filledCount;
  const missingCount = stats?.termOnlyCount ?? stats?.missingCount;

  async function save() {
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 10080) {
      onMessage("실행 주기는 1~10080분 사이의 정수로 입력해 주세요.");
      return;
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 50) {
      onMessage("회당 처리 수는 1~50 사이의 정수로 입력해 주세요.");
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
        extractFromQuestions: extractOnRun,
      };
      if (intervalMinutes >= 60 && intervalMinutes % 60 === 0) {
        payload.intervalHours = intervalMinutes / 60;
      }
      const data = await apiRequest<{
        config?: GlossaryAutoConfigData;
        stats?: GlossaryAutoStats | null;
      }>("/api/admin/glossary/auto-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(payload),
      });
      onUpdated(data.config ?? { ...config, ...payload }, data.stats ?? stats);
      onMessage("용어 수집 자동화 설정을 저장했습니다.");
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "용어 수집 자동화 설정 저장에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 50) {
      onMessage("회당 처리 수는 1~50 사이의 정수로 입력해 주세요.");
      return;
    }
    setBusy(true);
    try {
      await apiRequest<{ ok?: boolean }>("/api/admin/glossary/auto-config/run-now", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          model,
          batchSize,
          count: batchSize,
          extractFromQuestions: extractOnRun,
        }),
      });
      onMessage("용어 수집 자동화를 1회 실행했습니다.");
      await onAfterRun();
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "용어 수집 자동화 실행에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function extractFromQuestions() {
    setExtracting(true);
    try {
      const data = await apiRequest<{ ok?: boolean; extractedCount?: number; createdCount?: number }>(
        "/api/admin/glossary/extract-from-questions",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );
      onMessage(`기존 문항에서 용어 ${data.extractedCount ?? data.createdCount ?? 0}개를 추출해 선등록했습니다.`);
      await onAfterRun();
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "문항 용어 추출에 실패했습니다.");
    } finally {
      setExtracting(false);
    }
  }

  return (
    <div className="admin-auto-config">
      <div className="admin-section-header">
        <h3>용어 수집 · AI 해설 자동화 설정</h3>
        <span className={`admin-status-text${config.enabled ? " is-on" : ""}`}>
          {config.enabled ? `ON (${intervalMinutes}분마다 최대 ${batchSize}개)` : "OFF (중지됨)"}
        </span>
      </div>
      {stats && typeof readyCount === "number" && (
        <p className="admin-status-summary">
          설명완료 {readyCount}개 / 설명대기 {missingCount ?? 0}개 (전체 용어 {stats.totalTerms ?? "-"}개)
        </p>
      )}
      <div className="admin-status-meta">
        <span>
          최근 실행:{" "}
          {config.lastRunAt
            ? `${formatTime(config.lastRunAt)} (${lastStatusText}${config.lastExtractedCount ? ` · 추출 ${config.lastExtractedCount}개` : ""}${config.lastUpdatedCount ? ` · 채움 ${config.lastUpdatedCount}개` : ""})`
            : `없음 (${lastStatusText})`}
        </span>
        <span>다음 실행: {config.enabled && config.nextRunAt ? formatTime(config.nextRunAt) : "-"}</span>
      </div>
      {config.lastError && <p className="admin-error">최근 오류: {config.lastError}</p>}

      <label className="admin-checkbox-row">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span>자동수집 · AI 설명 생성 사용</span>
      </label>
      <label className="admin-checkbox-row">
        <input
          type="checkbox"
          checked={extractOnRun}
          onChange={(event) => setExtractOnRun(event.target.checked)}
        />
        <span>실행 시 등록 문항에서 신규 용어명 추출 병행</span>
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
          간격(분, 1~10080)
          <input
            type="number"
            min={1}
            max={10080}
            value={intervalMinutes}
            onChange={(event) => setIntervalMinutes(Number(event.target.value) || 1)}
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
        회당 처리 수 (1~50)
        <input
          type="number"
          min={1}
          max={50}
          value={batchSize}
          onChange={(event) => setBatchSize(Number(event.target.value) || 1)}
        />
      </label>
      <div className="admin-actions-row">
        <button type="button" className="auth-submit" disabled={busy} onClick={() => void save()}>설정 저장</button>
        <button type="button" className="auth-button" disabled={busy} onClick={() => void runNow()}>지금 1회 실행</button>
        <button type="button" className="auth-button is-amber" disabled={extracting} onClick={() => void extractFromQuestions()}>
          {extracting ? "추출 중..." : "문제에서 용어 추출"}
        </button>
      </div>
    </div>
  );
}
