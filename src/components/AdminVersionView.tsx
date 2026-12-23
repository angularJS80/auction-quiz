import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, History, LoaderCircle, RefreshCw, Smartphone, Tag } from "lucide-react";
import { apiRequest } from "../api";
import { AdminVersionSection, type AppVersionItem } from "./admin/AdminVersionSection";

type AdminVersionViewProps = {
  accessToken?: string;
};

export function AdminVersionView({ accessToken }: AdminVersionViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [current, setCurrent] = useState<AppVersionItem | null>(null);
  const [total, setTotal] = useState(0);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (accessToken) {
        const data = await apiRequest<{
          ok?: boolean;
          current?: AppVersionItem;
          versions?: AppVersionItem[];
          total?: number;
        }>("/api/admin/app-version?limit=10", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (data.current) setCurrent(data.current);
        setTotal(data.total ?? (data.versions?.length ? data.versions.length : data.current ? 1 : 0));
      } else {
        const data = await apiRequest<{
          ok?: boolean;
          version: string;
          id?: number;
          title?: string | null;
          minVersion?: string | null;
          forceUpdate?: boolean;
          totalVersions?: number;
        }>("/api/app-version");
        setCurrent({
          id: data.id,
          version: data.version,
          title: data.title,
          minVersion: data.minVersion,
          forceUpdate: data.forceUpdate,
          isCurrent: true,
        });
        setTotal(data.totalVersions ?? 1);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "버전 통계를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  return (
    <section className="admin-page">
      <div className="admin-top-bar">
        <h2>웹앱 버전 관리</h2>
        <button
          type="button"
          className="auth-button admin-refresh-btn"
          onClick={() => void loadSummary()}
          disabled={loading}
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} aria-hidden="true" />
          <span>새로고침</span>
        </button>
      </div>

      {error && <p className="form-feedback is-err">{error}</p>}
      {message && <p className="form-feedback is-ok">{message}</p>}

      <div className="admin-summary">
        <div className="admin-kpi-card">
          <span className="stat-metric-label">현재 활성 버전</span>
          <strong className="stat-metric-val is-accent">
            {current?.version ? `v${current.version}` : "-"}
          </strong>
          <span className="admin-kpi-sub">
            {current?.title || "공식 릴리스 버전"}
          </span>
        </div>

        <div className="admin-kpi-card">
          <span className="stat-metric-label">최소 호환 버전</span>
          <strong className="stat-metric-val">
            {current?.minVersion ? `v${current.minVersion}` : "-"}
          </strong>
          <span className="admin-kpi-sub">
            {current?.forceUpdate ? "강제 갱신 적용 중" : "하위 호환 유지"}
          </span>
        </div>

        <div className="admin-kpi-card">
          <span className="stat-metric-label">강제 업데이트</span>
          <strong className={`stat-metric-val${current?.forceUpdate ? " is-danger" : ""}`}>
            {current?.forceUpdate ? "ON" : "OFF"}
          </strong>
          <span className="admin-kpi-sub">
            {current?.forceUpdate ? "클라이언트 새로고침 요구" : "선택적 릴리스"}
          </span>
        </div>
      </div>

      <AdminVersionSection
        accessToken={accessToken}
        onMessage={(msg) => {
          setMessage(msg);
          void loadSummary();
        }}
      />
    </section>
  );
}
