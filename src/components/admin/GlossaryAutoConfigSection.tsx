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

type ExtractScopeMode = "all" | "range" | "single";

type ExtractFromQuestionsResponse = {
  ok?: boolean;
  dryRun?: boolean;
  scannedCount?: number;
  processedCount?: number;
  processedNos?: number[];
  extractedCount?: number;
  createdCount?: number;
  skippedCount?: number;
  extractedTerms?: Array<string | { term?: string; isNew?: boolean }>;
  createdTerms?: string[];
  terms?: Array<string | { term?: string; isNew?: boolean }>;
  nextOffset?: number | null;
  hasMore?: boolean;
  totalMatchingQuestions?: number;
  totalQuestions?: number;
  message?: string;
};

type GlossaryAutoConfigSectionProps = {
  accessToken: string;
  models: AiModelOption[];
  config: GlossaryAutoConfigData;
  stats?: GlossaryAutoStats | null;
  cronSchedule?: string;
  dataSource?: string;
  onUpdated: (config: GlossaryAutoConfigData, stats?: GlossaryAutoStats | null) => void;
  onMessage: (message: string) => void;
  onAfterRun: () => Promise<void>;
};

const PRESET_MINUTES = [5, 10, 15, 30, 60, 180, 360, 1440];
const EXTRACT_LIMIT_PRESETS = [1, 5, 20, 50, 100];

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

function normalizeTermPreviewList(data: ExtractFromQuestionsResponse): string[] {
  const source = data.createdTerms ?? data.extractedTerms ?? data.terms ?? [];
  const list: string[] = [];
  for (const item of source) {
    if (typeof item === "string") {
      if (item.trim()) list.push(item.trim());
    } else if (item && typeof item === "object" && typeof item.term === "string" && item.term.trim()) {
      list.push(item.term.trim());
    }
  }
  return Array.from(new Set(list));
}

export function GlossaryAutoConfigSection({
  accessToken,
  models,
  config,
  stats,
  cronSchedule,
  dataSource,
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
  const [extractScopeMode, setExtractScopeMode] = useState<ExtractScopeMode>("all");
  const [extractCategory, setExtractCategory] = useState<"all" | "essential" | "practice" | "anyone">("all");
  const [extractFromNo, setExtractFromNo] = useState("");
  const [extractToNo, setExtractToNo] = useState("");
  const [extractSingleTarget, setExtractSingleTarget] = useState("");
  const [extractLimit, setExtractLimit] = useState(5);
  const [extractOffset, setExtractOffset] = useState(0);
  const [extractDryRun, setExtractDryRun] = useState(false);
  const [extractResult, setExtractResult] = useState<ExtractFromQuestionsResponse | null>(null);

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
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 10080) {
      onMessage("실행 주기는 5~10080분 사이의 정수로 입력해 주세요.");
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

  async function extractFromQuestions(offsetOverride?: number) {
    const activeOffset = typeof offsetOverride === "number" ? offsetOverride : extractOffset;
    const payload: Record<string, unknown> = {
      dryRun: extractDryRun,
    };

    if (extractCategory !== "all") {
      payload.category = extractCategory;
    } else {
      payload.category = "all";
    }

    if (extractScopeMode === "single") {
      const target = extractSingleTarget.trim();
      if (!target) {
        onMessage("추출할 문항 번호 또는 문항 ID를 입력해 주세요.");
        return;
      }
      if (/^\d+$/.test(target)) {
        const parsedNo = Number.parseInt(target, 10);
        if (!Number.isInteger(parsedNo) || parsedNo < 1) {
          onMessage("문항 번호는 1 이상의 정수로 입력해 주세요.");
          return;
        }
        payload.no = parsedNo;
      } else {
        payload.questionId = target;
      }
      payload.limit = 1;
      payload.offset = 0;
    } else {
      if (!Number.isInteger(extractLimit) || extractLimit < 1 || extractLimit > 500) {
        onMessage("한 번에 처리할 문항 수는 1~500 사이의 정수로 입력해 주세요.");
        return;
      }
      if (!Number.isInteger(activeOffset) || activeOffset < 0) {
        onMessage("시작 오프셋은 0 이상의 정수로 입력해 주세요.");
        return;
      }
      payload.limit = extractLimit;
      payload.offset = activeOffset;

      if (extractScopeMode === "range") {
        const fromTrimmed = extractFromNo.trim();
        const toTrimmed = extractToNo.trim();
        const fromParsed = fromTrimmed ? Number.parseInt(fromTrimmed, 10) : undefined;
        const toParsed = toTrimmed ? Number.parseInt(toTrimmed, 10) : undefined;
        if (fromTrimmed && (!Number.isInteger(fromParsed) || (fromParsed ?? 0) < 1)) {
          onMessage("시작 번호는 1 이상의 정수로 입력해 주세요.");
          return;
        }
        if (toTrimmed && (!Number.isInteger(toParsed) || (toParsed ?? 0) < 1)) {
          onMessage("종료 번호는 1 이상의 정수로 입력해 주세요.");
          return;
        }
        if (fromParsed !== undefined && toParsed !== undefined && fromParsed > toParsed) {
          onMessage("시작 번호는 종료 번호보다 클 수 없습니다.");
          return;
        }
        if (fromParsed !== undefined) payload.fromNo = fromParsed;
        if (toParsed !== undefined) payload.toNo = toParsed;
      }
    }

    setExtracting(true);
    try {
      const data = await apiRequest<ExtractFromQuestionsResponse>(
        "/api/admin/glossary/extract-from-questions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(payload),
        },
      );
      setExtractResult(data);
      if (typeof offsetOverride === "number") {
        setExtractOffset(offsetOverride);
      }

      const scanned = data.scannedCount ?? data.processedCount ?? data.processedNos?.length ?? 0;
      const extractedCount = data.extractedCount ?? data.createdCount ?? 0;
      if (extractDryRun) {
        onMessage(`미리보기 완료: 문항 ${scanned}건 스캔, 추출 용어 ${extractedCount}개`);
      } else {
        onMessage(
          data.message ||
            `문항 ${scanned}건에서 용어 ${extractedCount}개를 추출해 선등록했습니다.`,
        );
        await onAfterRun();
      }
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "문항 용어 추출에 실패했습니다.");
    } finally {
      setExtracting(false);
    }
  }

  const previewTerms = extractResult ? normalizeTermPreviewList(extractResult) : [];
  const scannedResultCount = extractResult
    ? (extractResult.scannedCount ?? extractResult.processedCount ?? extractResult.processedNos?.length ?? 0)
    : 0;
  const extractedResultCount = extractResult
    ? (extractResult.extractedCount ?? extractResult.createdCount ?? previewTerms.length)
    : 0;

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
        {cronSchedule && <span>cron: {cronSchedule}</span>}
        {dataSource && <span>조회: {dataSource === "db" ? "D1" : dataSource.toUpperCase()}</span>}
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
      </div>

      <div className="admin-subpanel">
        <div className="admin-section-header">
          <h4>문항 용어 추출 · 선등록 (범위 지정)</h4>
          {typeof stats?.totalQuestions === "number" && (
            <span className="admin-kpi-sub">총 {stats.totalQuestions}문항</span>
          )}
        </div>

        <div className="admin-inline-fields">
          <label>
            대상 분류
            <select
              value={extractCategory}
              onChange={(event) => {
                setExtractCategory(event.target.value as "all" | "essential" | "practice" | "anyone");
                setExtractOffset(0);
              }}
            >
              <option value="all">전체 문항</option>
              <option value="essential">일일 문제</option>
              <option value="practice">연습 문제</option>
              <option value="anyone">누구나 문제</option>
            </select>
          </label>
          <label>
            추출 범위
            <select
              value={extractScopeMode}
              onChange={(event) => {
                setExtractScopeMode(event.target.value as ExtractScopeMode);
                setExtractOffset(0);
              }}
            >
              <option value="all">전체 순차</option>
              <option value="range">번호 구간 (from~to)</option>
              <option value="single">단일 문항 (번호/ID)</option>
            </select>
          </label>
        </div>

        {extractScopeMode === "range" && (
          <div className="admin-inline-fields">
            <label>
              시작 번호 (fromNo)
              <input
                type="number"
                min={1}
                placeholder="예: 1"
                value={extractFromNo}
                onChange={(event) => {
                  setExtractFromNo(event.target.value);
                  setExtractOffset(0);
                }}
              />
            </label>
            <label>
              종료 번호 (toNo)
              <input
                type="number"
                min={1}
                placeholder="예: 50"
                value={extractToNo}
                onChange={(event) => {
                  setExtractToNo(event.target.value);
                  setExtractOffset(0);
                }}
              />
            </label>
          </div>
        )}

        {extractScopeMode === "single" ? (
          <label>
            단일 문항 번호 또는 문항 ID
            <input
              type="text"
              placeholder="예: 15 또는 q_1"
              value={extractSingleTarget}
              onChange={(event) => setExtractSingleTarget(event.target.value)}
            />
          </label>
        ) : (
          <>
            <div className="admin-inline-fields">
              <label>
                회당 문항 수 (1~500)
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={extractLimit}
                  onChange={(event) => setExtractLimit(Math.max(1, Math.min(500, Number(event.target.value) || 1)))}
                />
              </label>
              <label>
                시작 오프셋 (offset)
                <input
                  type="number"
                  min={0}
                  value={extractOffset}
                  onChange={(event) => setExtractOffset(Math.max(0, Number(event.target.value) || 0))}
                />
              </label>
            </div>
            <div className="admin-preset-row">
              {EXTRACT_LIMIT_PRESETS.map((preset) => (
                <button
                  type="button"
                  key={preset}
                  className={`admin-preset-btn${extractLimit === preset ? " active" : ""}`}
                  onClick={() => setExtractLimit(preset)}
                >
                  {preset}문항
                </button>
              ))}
            </div>
          </>
        )}

        <label className="admin-checkbox-row">
          <input
            type="checkbox"
            checked={extractDryRun}
            onChange={(event) => setExtractDryRun(event.target.checked)}
          />
          <span>DB 저장 없이 추출 용어만 미리보기 (dryRun)</span>
        </label>

        <div className="admin-actions-row">
          <button
            type="button"
            className="auth-button is-amber"
            disabled={extracting}
            onClick={() => void extractFromQuestions()}
          >
            {extracting ? "추출 중..." : extractDryRun ? "미리보기 실행" : "지정 범위 용어 추출"}
          </button>
          {extractScopeMode !== "single" && extractOffset > 0 && (
            <button
              type="button"
              className="auth-button"
              disabled={extracting}
              onClick={() => setExtractOffset(0)}
            >
              오프셋 0으로 초기화
            </button>
          )}
        </div>

        {extractResult && (
          <div className="admin-extract-result">
            <div className="admin-extract-result-head">
              <strong>
                {extractResult.dryRun ? "미리보기 결과" : "추출 완료"} · 문항 {scannedResultCount}건 / 용어{" "}
                {extractedResultCount}개
              </strong>
              {typeof extractResult.skippedCount === "number" && extractResult.skippedCount > 0 && (
                <span>기존 건너뜀 {extractResult.skippedCount}개</span>
              )}
            </div>
            {Array.isArray(extractResult.processedNos) && extractResult.processedNos.length > 0 && (
              <p className="admin-extract-nos">
                처리 문항: {extractResult.processedNos.map((no) => `#${no}`).join(", ")}
              </p>
            )}
            {previewTerms.length > 0 && (
              <div className="admin-term-chips">
                {previewTerms.slice(0, 30).map((term) => (
                  <span key={term} className="admin-term-chip">{term}</span>
                ))}
                {previewTerms.length > 30 && (
                  <span className="admin-term-chip is-more">+{previewTerms.length - 30}개</span>
                )}
              </div>
            )}
            {extractScopeMode !== "single" &&
              extractResult.hasMore &&
              typeof extractResult.nextOffset === "number" && (
                <div className="admin-actions-row">
                  <button
                    type="button"
                    className="auth-button"
                    disabled={extracting}
                    onClick={() => void extractFromQuestions(extractResult.nextOffset ?? 0)}
                  >
                    다음 {extractLimit}문항 이어서 추출 (offset {extractResult.nextOffset})
                  </button>
                </div>
              )}
          </div>
        )}
      </div>
    </div>
  );
}
