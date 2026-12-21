import { useEffect, useState } from "react";
import { apiRequest } from "../api";

type AdminViewProps = {
  accessToken?: string;
};

type AdminStats = {
  summary?: {
    totalQuestions?: number;
    totalSubmissions?: number;
    correctRate?: number;
  };
  total?: number;
  questions?: Array<{
    id?: string;
    no?: number;
    q?: string;
    topic?: string;
    level?: string;
    category?: string;
  }>;
};

export function AdminView({ accessToken }: AdminViewProps) {
  const [data, setData] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!accessToken) return;
    setLoading(true);
    setError("");
    void apiRequest<AdminStats>("/api/admin/questions/stats", {
      headers: { Authorization: `Bearer ${accessToken}` },
    }).then(setData).catch((caught) => {
      setError(caught instanceof Error ? caught.message : "관리자 통계를 불러오지 못했습니다.");
    }).finally(() => setLoading(false));
  }, [accessToken]);

  if (!accessToken) return <section className="admin-page"><p>관리자 로그인이 필요합니다.</p></section>;
  if (loading) return <section className="admin-page"><p>관리자 통계를 불러오는 중...</p></section>;
  if (error) return <section className="admin-page"><p className="admin-error">{error}</p></section>;

  const summary = data?.summary;
  return (
    <section className="admin-page">
      <h2>관리자 통계</h2>
      <div className="admin-summary">
        <div>문항 {summary?.totalQuestions ?? data?.total ?? data?.questions?.length ?? 0}</div>
        <div>누적 답변 {summary?.totalSubmissions ?? 0}</div>
        <div>전체 정답률 {typeof summary?.correctRate === "number" ? `${summary.correctRate}%` : "-"}</div>
      </div>
      <div className="admin-question-list">
        {(data?.questions ?? []).map((question) => (
          <article key={question.id ?? question.no}>
            <strong>#{question.no ?? question.id}</strong>
            <span>{question.topic || "-"}</span>
            <p>{question.q || "-"}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
