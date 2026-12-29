import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  LoaderCircle,
  Lock,
  RefreshCw,
} from "lucide-react";
import { getDiagnosisStats } from "../api";
import type { DiagnosisApiResponse, TopicDiagnosisItem } from "../types";

const MIN_DIAGNOSIS_LEVEL = 3;

type DiagnosisViewProps = {
  accessToken?: string;
  userKey?: string;
  currentLevel: number | null;
  currentPoints?: number;
  currentTierLabel?: string;
  lv3MinPoints?: number | null;
  rankLoading?: boolean;
  hasTopBannerSpacer?: boolean;
  onStartDailyQuiz: () => void;
};

type DiagnosisLevel = "weak" | "average" | "strong" | "insufficient";
type FilterKey = "all" | "weak" | "average" | "strong";
type SortKey = "weak_first" | "strong_first" | "count_desc";

type EvaluatedTopic = TopicDiagnosisItem & {
  rate: number;
  level: DiagnosisLevel;
};

const LEVEL_LABELS: Record<DiagnosisLevel, string> = {
  weak: "취약",
  average: "보통",
  strong: "강점",
  insufficient: "표본 부족",
};

const SORT_LABELS: Record<SortKey, string> = {
  weak_first: "취약순",
  strong_first: "강점순",
  count_desc: "풀이순",
};

function parseTopicItem(rawTopic: string, record: Record<string, unknown>): TopicDiagnosisItem | null {
  const topic = String(
    record.topic ?? record.category ?? record.name ?? record.label ?? rawTopic,
  ).trim();
  if (!topic) return null;
  const hitCount = Math.max(0, Number(record.hitCount ?? record.correctCount ?? record.hit ?? 0) || 0);
  const missCount = Math.max(0, Number(record.missCount ?? record.wrongCount ?? record.miss ?? 0) || 0);
  const rawTotal = Number(record.totalCount ?? record.answeredCount ?? record.total ?? 0);
  const totalCount = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : hitCount + missCount;
  if (totalCount <= 0) return null;
  return {
    topic,
    hitCount,
    missCount,
    totalCount,
  };
}

function normalizeDiagnosisItems(data: DiagnosisApiResponse): TopicDiagnosisItem[] {
  const source = data.topics ?? data.byTopic ?? data.items ?? data.stats;
  const items: TopicDiagnosisItem[] = [];
  if (Array.isArray(source)) {
    for (const entry of source) {
      if (!entry || typeof entry !== "object") continue;
      const parsed = parseTopicItem("", entry as Record<string, unknown>);
      if (parsed) items.push(parsed);
    }
    return items;
  }
  if (source && typeof source === "object") {
    for (const [key, value] of Object.entries(source)) {
      if (!value || typeof value !== "object") continue;
      const parsed = parseTopicItem(key, value as Record<string, unknown>);
      if (parsed) items.push(parsed);
    }
  }
  return items;
}

function classifyTopic(hitCount: number, totalCount: number): { rate: number; level: DiagnosisLevel } {
  const rate = totalCount > 0 ? Math.round((hitCount / totalCount) * 100) : 0;
  if (totalCount < 3) return { rate, level: "insufficient" };
  if (rate >= 80) return { rate, level: "strong" };
  if (rate >= 60) return { rate, level: "average" };
  return { rate, level: "weak" };
}

export function DiagnosisView({
  accessToken,
  userKey,
  currentLevel,
  currentPoints = 0,
  currentTierLabel,
  lv3MinPoints = null,
  rankLoading = false,
  hasTopBannerSpacer = false,
  onStartDailyQuiz,
}: DiagnosisViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [apiNotReady, setApiNotReady] = useState(false);
  const [rawItems, setRawItems] = useState<TopicDiagnosisItem[]>([]);
  const [summaryTotals, setSummaryTotals] = useState<{ hit: number; miss: number; total: number } | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("weak_first");

  const isUnlocked = currentLevel !== null && currentLevel >= MIN_DIAGNOSIS_LEVEL;
  const isLocked = currentLevel !== null && currentLevel < MIN_DIAGNOSIS_LEVEL;

  const loadDiagnosis = useCallback(async () => {
    if (!isUnlocked) return;
    if (!accessToken && !userKey) {
      setError("로그인 또는 사용자 정보를 확인한 뒤 다시 시도해 주세요.");
      return;
    }
    setLoading(true);
    setError("");
    setApiNotReady(false);
    try {
      const data = await getDiagnosisStats({ accessToken, userKey });
      const parsed = normalizeDiagnosisItems(data);
      setRawItems(parsed);
      const sumHit = parsed.reduce((acc, item) => acc + item.hitCount, 0);
      const sumMiss = parsed.reduce((acc, item) => acc + item.missCount, 0);
      const sumTotal = parsed.reduce((acc, item) => acc + item.totalCount, 0);
      const totalHit = typeof data.totalHit === "number" ? data.totalHit : sumHit;
      const totalMiss = typeof data.totalMiss === "number" ? data.totalMiss : sumMiss;
      const totalCount =
        typeof data.totalAttempts === "number"
          ? data.totalAttempts
          : typeof data.totalCount === "number"
            ? data.totalCount
            : sumTotal;
      setSummaryTotals({ hit: totalHit, miss: totalMiss, total: totalCount });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "학습 진단 데이터를 불러오지 못했습니다.";
      if (/not found|404/i.test(message)) {
        setApiNotReady(true);
        setError("학습 진단 API가 아직 서버에 배포되지 않았습니다. 배포 완료 후 다시 확인해 주세요.");
      } else {
        setError(message);
      }
      setRawItems([]);
      setSummaryTotals(null);
    } finally {
      setLoading(false);
    }
  }, [accessToken, userKey, isUnlocked]);

  useEffect(() => {
    if (!isUnlocked) return;
    void loadDiagnosis();
  }, [isUnlocked, loadDiagnosis]);

  const evaluated = useMemo<EvaluatedTopic[]>(() => {
    return rawItems.map((item) => {
      const { rate, level } = classifyTopic(item.hitCount, item.totalCount);
      return { ...item, rate, level };
    });
  }, [rawItems]);

  const counts = useMemo(() => {
    let weak = 0;
    let average = 0;
    let strong = 0;
    for (const item of evaluated) {
      if (item.level === "weak") weak += 1;
      else if (item.level === "average") average += 1;
      else if (item.level === "strong") strong += 1;
    }
    return { all: evaluated.length, weak, average, strong };
  }, [evaluated]);

  const overallRate = useMemo(() => {
    if (!summaryTotals || summaryTotals.total <= 0) return null;
    return Math.round((summaryTotals.hit / summaryTotals.total) * 100);
  }, [summaryTotals]);

  const weakHighlights = useMemo(() => {
    return evaluated
      .filter((item) => item.level === "weak")
      .slice()
      .sort((a, b) => a.rate - b.rate || b.totalCount - a.totalCount)
      .slice(0, 3);
  }, [evaluated]);

  const strongHighlights = useMemo(() => {
    return evaluated
      .filter((item) => item.level === "strong")
      .slice()
      .sort((a, b) => b.rate - a.rate || b.totalCount - a.totalCount)
      .slice(0, 3);
  }, [evaluated]);

  const visibleItems = useMemo(() => {
    const filtered = filter === "all"
      ? evaluated
      : evaluated.filter((item) => item.level === filter);
    return filtered.slice().sort((a, b) => {
      if (sort === "strong_first") return b.rate - a.rate || b.totalCount - a.totalCount;
      if (sort === "count_desc") return b.totalCount - a.totalCount || a.rate - b.rate;
      return a.rate - b.rate || b.totalCount - a.totalCount;
    });
  }, [evaluated, filter, sort]);

  function cycleSort() {
    setSort((current) =>
      current === "weak_first" ? "strong_first" : current === "strong_first" ? "count_desc" : "weak_first",
    );
  }

  const safePoints = Math.max(0, Math.floor(Number(currentPoints) || 0));
  const remainingToLv3 = lv3MinPoints !== null && lv3MinPoints > 0
    ? Math.max(0, lv3MinPoints - safePoints)
    : null;
  const lv3ProgressPct = lv3MinPoints !== null && lv3MinPoints > 0
    ? Math.max(0, Math.min(100, Math.floor((safePoints / lv3MinPoints) * 100)))
    : 0;

  return (
    <section
      className={`diagnosis-page${hasTopBannerSpacer ? " has-top-banner" : ""}`}
      aria-label="학습 진단"
    >
      <div className="page-head-card diag-heading">
        <div className="diag-heading-row">
          <div>
            <p className="rank-eyebrow">
              <Activity size={15} aria-hidden="true" />
              <span>일일 문제 최초 풀이 분석</span>
            </p>
            <h2>권리별 학습 진단</h2>
          </div>
          {isUnlocked && (
            <button
              type="button"
              className="auth-button diag-refresh-btn"
              onClick={() => void loadDiagnosis()}
              disabled={loading}
            >
              <RefreshCw size={13} className={loading ? "spin" : ""} aria-hidden="true" />
              <span>{loading ? "조회 중" : "새로고침"}</span>
            </button>
          )}
        </div>
      </div>

      {!isUnlocked && (rankLoading || currentLevel === null) ? (
        <section className="q-card loading-card">
          <LoaderCircle className="spin" size={26} />
          <p>레벨 정보를 확인하는 중...</p>
        </section>
      ) : isLocked ? (
        <section className="q-card empty-card diag-state-card diag-lock-card">
          <span className="diag-lock-icon-wrap" aria-hidden="true">
            <Lock size={24} />
          </span>
          <strong className="diag-lock-title">레벨 {MIN_DIAGNOSIS_LEVEL} 이상에서 이용 가능합니다</strong>
          <p className="empty-card-msg">
            학습 진단은 풀이 기록이 충분히 쌓인 레벨 {MIN_DIAGNOSIS_LEVEL}부터 제공됩니다.
          </p>
          <div className="diag-lock-progress">
            <div className="diag-lock-progress-labels">
              <span>현재 {currentTierLabel || `Lv${currentLevel}`} · {safePoints.toLocaleString("ko-KR")}P</span>
              {lv3MinPoints !== null && (
                <span>목표 Lv{MIN_DIAGNOSIS_LEVEL} · {lv3MinPoints.toLocaleString("ko-KR")}P</span>
              )}
            </div>
            {lv3MinPoints !== null && lv3MinPoints > 0 && (
              <>
                <div className="diag-progress-track" aria-hidden="true">
                  <div className="diag-progress-fill is-average" style={{ width: `${Math.max(3, lv3ProgressPct)}%` }} />
                </div>
                <span className="diag-lock-remaining">
                  {remainingToLv3 !== null && remainingToLv3 > 0
                    ? `Lv${MIN_DIAGNOSIS_LEVEL}까지 ${remainingToLv3.toLocaleString("ko-KR")}P 남음 (${lv3ProgressPct}%)`
                    : `잠금 해제 조건 달성 (${lv3ProgressPct}%)`}
                </span>
              </>
            )}
          </div>
          <button type="button" className="btn-primary" onClick={onStartDailyQuiz}>
            일일 문제 풀기
          </button>
        </section>
      ) : loading && evaluated.length === 0 ? (
        <section className="q-card loading-card">
          <LoaderCircle className="spin" size={26} />
          <p>학습 진단 데이터를 불러오는 중...</p>
        </section>
      ) : error ? (
        <section className="q-card empty-card diag-state-card">
          <AlertTriangle size={28} className="diag-state-icon" aria-hidden="true" />
          <p className="empty-card-msg">{error}</p>
          <div className="diag-state-actions">
            <button type="button" className="btn-primary" onClick={() => void loadDiagnosis()}>
              {apiNotReady ? "다시 확인" : "다시 시도"}
            </button>
            <button type="button" className="auth-button" onClick={onStartDailyQuiz}>
              일일 문제 풀기
            </button>
          </div>
        </section>
      ) : evaluated.length === 0 ? (
        <section className="q-card empty-card diag-state-card">
          <Activity size={28} className="diag-state-icon is-muted" aria-hidden="true" />
          <p className="empty-card-msg">
            아직 분석할 일일 문제 첫 풀이 기록이 없습니다. 문제를 풀면 권리별 강점·취약 진단이 표시됩니다.
          </p>
          <button type="button" className="btn-primary" onClick={onStartDailyQuiz}>
            일일 문제 풀기
          </button>
        </section>
      ) : (
        <>
          <div className="diag-kpi-grid">
            <div className="diag-kpi-card">
              <span className="stat-metric-label">취약 영역</span>
              <strong className="stat-metric-val is-bad">{counts.weak}</strong>
              <span className="diag-kpi-sub">60% 미만</span>
            </div>
            <div className="diag-kpi-card">
              <span className="stat-metric-label">강점 영역</span>
              <strong className="stat-metric-val is-good">{counts.strong}</strong>
              <span className="diag-kpi-sub">80% 이상</span>
            </div>
            <div className="diag-kpi-card">
              <span className="stat-metric-label">첫 풀이 정답률</span>
              <strong className="stat-metric-val is-accent">
                {overallRate !== null ? `${overallRate}%` : "-"}
              </strong>
              <span className="diag-kpi-sub">
                {summaryTotals ? `${summaryTotals.hit}/${summaryTotals.total}` : "-"}
              </span>
            </div>
          </div>

          {(weakHighlights.length > 0 || strongHighlights.length > 0) && (
            <div className="diag-highlight-grid">
              {weakHighlights.length > 0 && (
                <section className="diag-highlight-card is-weak">
                  <div className="diag-highlight-head">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <strong>집중 보완 추천</strong>
                  </div>
                  <div className="diag-highlight-list">
                    {weakHighlights.map((item) => (
                      <div key={`w-${item.topic}`} className="diag-highlight-item">
                        <span className="diag-highlight-topic">{item.topic}</span>
                        <span className="diag-highlight-rate">{item.rate}%</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {strongHighlights.length > 0 && (
                <section className="diag-highlight-card is-strong">
                  <div className="diag-highlight-head">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <strong>안정 강점 영역</strong>
                  </div>
                  <div className="diag-highlight-list">
                    {strongHighlights.map((item) => (
                      <div key={`s-${item.topic}`} className="diag-highlight-item">
                        <span className="diag-highlight-topic">{item.topic}</span>
                        <span className="diag-highlight-rate">{item.rate}%</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          <div className="diag-toolbar">
            <div className="diag-filter-group" role="tablist" aria-label="진단 필터">
              {(
                [
                  { key: "all", label: `전체 ${counts.all}` },
                  { key: "weak", label: `취약 ${counts.weak}` },
                  { key: "average", label: `보통 ${counts.average}` },
                  { key: "strong", label: `강점 ${counts.strong}` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.key}
                  className={`diag-filter-btn${filter === tab.key ? " is-active" : ""}`}
                  onClick={() => setFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button type="button" className="diag-sort-btn" onClick={cycleSort}>
              <ArrowUpDown size={12} aria-hidden="true" />
              <span>{SORT_LABELS[sort]}</span>
            </button>
          </div>

          <div className="diag-topic-list">
            {visibleItems.map((item) => (
              <article key={item.topic} className={`diag-topic-card is-${item.level}`}>
                <div className="diag-topic-top">
                  <strong className="diag-topic-name">{item.topic}</strong>
                  <div className="diag-topic-right">
                    <span className={`diag-level-tag is-${item.level}`}>
                      {LEVEL_LABELS[item.level]}
                    </span>
                    <strong className={`diag-topic-rate is-${item.level}`}>{item.rate}%</strong>
                  </div>
                </div>
                <div className="diag-progress-track" aria-hidden="true">
                  <div
                    className={`diag-progress-fill is-${item.level}`}
                    style={{ width: `${Math.max(4, item.rate)}%` }}
                  />
                </div>
                <div className="diag-topic-meta">
                  <span>정답 {item.hitCount.toLocaleString("ko-KR")}</span>
                  <span>오답 {item.missCount.toLocaleString("ko-KR")}</span>
                  <span>풀이 {item.totalCount.toLocaleString("ko-KR")}문항</span>
                </div>
              </article>
            ))}
            {visibleItems.length === 0 && (
              <section className="q-card empty-card">
                <p className="empty-card-msg">해당 분류의 권리 카테고리가 없습니다.</p>
              </section>
            )}
          </div>

          <p className="diag-footnote">
            ※ 3문항 이상 푼 권리 항목 기준으로 취약(60% 미만) · 보통(60~79%) · 강점(80% 이상)으로 분류됩니다.
          </p>
        </>
      )}
    </section>
  );
}
