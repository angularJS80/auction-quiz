import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import {
  formatKvSyncSummary,
  getKvCacheStatus,
  syncKvCache,
  type KvCacheStatusResponse,
} from "../../api";

type KvCacheSyncSectionProps = {
  accessToken: string;
  onMessage?: (message: string) => void;
  onError?: (error: string) => void;
  onAfterSync?: () => void;
};

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatTrigger(trigger?: string) {
  if (!trigger) return "-";
  if (trigger === "admin_manual") return "관리자 수동 적재";
  return trigger;
}

export function KvCacheSyncSection({
  accessToken,
  onMessage,
  onError,
  onAfterSync,
}: KvCacheSyncSectionProps) {
  const [status, setStatus] = useState<KvCacheStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [localError, setLocalError] = useState("");

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setLocalError("");
    try {
      const data = await getKvCacheStatus(accessToken);
      setStatus(data);
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "KV 캐시 상태를 불러오지 못했습니다.";
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setLoading(false);
    }
  }, [accessToken, onError]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function handleSync() {
    setSyncing(true);
    setLocalError("");
    onError?.("");
    onMessage?.("");
    try {
      const result = await syncKvCache(accessToken);
      setStatus({
        ok: true,
        kvBound: result.kvBound ?? true,
        bindingName: result.bindingName ?? status?.bindingName,
        synced: true,
        keys: status?.keys ?? ["questions_bundle", "glossary_bundle", "cache_meta", "questions_deleted_log"],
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
      onMessage?.(formatKvSyncSummary(result));
      onAfterSync?.();
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "KV 캐시 적재에 실패했습니다.";
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setSyncing(false);
    }
  }

  const kvBound = status?.kvBound;
  const meta = status?.meta;
  const bindingLabel = status?.bindingName || meta?.bindingName || "-";
  const keys = status?.keys?.length ? status.keys : [];

  return (
    <div className="admin-auto-config">
      <div className="admin-section-header">
        <h3>Cloudflare KV 캐시 동기화</h3>
        <span className={`admin-status-text${kvBound ? " is-on" : ""}`}>
          {loading && !status
            ? "확인 중..."
            : kvBound
              ? `연결됨 (${bindingLabel})`
              : kvBound === false
                ? "미연결 (503)"
                : "-"}
        </span>
      </div>

      {meta ? (
        <p className="admin-status-summary">
          적재 완료: 문제 {typeof meta.questionsCount === "number" ? `${meta.questionsCount.toLocaleString("ko-KR")}건` : "-"} · 용어{" "}
          {typeof meta.glossaryCount === "number" ? `${meta.glossaryCount.toLocaleString("ko-KR")}건` : "-"}
        </p>
      ) : (
        status && (
          <p className="admin-status-meta">
            {status.synced === false
              ? "아직 KV에 적재된 캐시 번들이 없습니다. 아래 버튼으로 최초 적재를 실행해 주세요."
              : "캐시 메타 정보를 확인하는 중입니다."}
          </p>
        )
      )}

      {meta && (
        <div className="admin-status-meta">
          {meta.version && <span>버전: {meta.version}</span>}
          <span>마지막 적재: {formatDateTime(meta.updatedAt)}</span>
          <span>문제 수정: {formatDateTime(meta.questionsServerUpdatedAt)}</span>
          <span>용어 수정: {formatDateTime(meta.glossaryServerUpdatedAt)}</span>
          {meta.lastDeletedAt && <span>최근 삭제: {formatDateTime(meta.lastDeletedAt)}</span>}
          <span>방식: {formatTrigger(meta.trigger)}</span>
        </div>
      )}

      {keys.length > 0 && (
        <p className="admin-kv-keys">적재 키: {keys.join(", ")}</p>
      )}

      <p className="admin-status-meta">
        D1 전체 문제(제출 필드 제외)와 용어 사전을 KV(questions_bundle · glossary_bundle · cache_meta)에 수동 적재합니다.
      </p>

      {localError && <p className="admin-error">{localError}</p>}

      <div className="admin-actions-row">
        <button
          type="button"
          className="auth-submit"
          disabled={syncing || loading}
          onClick={() => void handleSync()}
        >
          {syncing ? (
            <>
              <LoaderCircle size={13} className="spin" aria-hidden="true" />
              <span>KV 적재 중...</span>
            </>
          ) : (
            "KV 캐시 지금 적재"
          )}
        </button>
        <button
          type="button"
          className="auth-button"
          disabled={loading || syncing}
          onClick={() => void loadStatus()}
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} aria-hidden="true" />
          <span>상태 조회</span>
        </button>
      </div>
    </div>
  );
}
