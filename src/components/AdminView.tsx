import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../api";

type AdminViewProps = { accessToken?: string };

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
  }, [accessToken]);

  async function saveQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !accessToken) return;
    setActionError("");
    try {
      await apiRequest<{ ok?: boolean }>(`/api/admin/questions/${encodeURIComponent(String(editing.id || `q_${editing.no}`))}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(editing),
      });
      setEditing(null);
      await loadStats();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "문제 수정에 실패했습니다.");
    }
  }

  async function deleteQuestion(question: AdminQuestion) {
    if (!accessToken || !window.confirm(`#${question.no ?? question.id} 문항을 삭제하시겠습니까?`)) return;
    setActionError("");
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
      <div className="admin-summary">
        <div>문항 {summary?.totalQuestions ?? data?.total ?? data?.questions?.length ?? 0}</div>
        <div>누적 답변 {summary?.totalSubmissions ?? 0}</div>
        <div>전체 정답률 {typeof summary?.correctRate === "number" ? `${summary.correctRate}%` : "-"}</div>
      </div>

      {editing && (
        <form className="admin-edit-form" onSubmit={saveQuestion}>
          <h3>문항 #{editing.no ?? editing.id} 수정</h3>
          <label>주제<input value={editing.topic || ""} onChange={(event) => setEditing({ ...editing, topic: event.target.value })} /></label>
          <label>문제<textarea value={editing.q || ""} onChange={(event) => setEditing({ ...editing, q: event.target.value })} /></label>
          <label>해설<textarea value={editing.explain || ""} onChange={(event) => setEditing({ ...editing, explain: event.target.value })} /></label>
          <label>학습 정보<textarea value={editing.studyInfo || ""} onChange={(event) => setEditing({ ...editing, studyInfo: event.target.value })} /></label>
          <div>
            <button type="submit">저장</button>
            <button type="button" onClick={() => setEditing(null)}>취소</button>
          </div>
        </form>
      )}

      <div className="admin-question-list">
        {(data?.questions ?? []).map((question) => (
          <article key={question.id ?? question.no}>
            <strong>#{question.no ?? question.id}</strong>
            <span>{question.topic || "-"}</span>
            <p>{question.q || "-"}</p>
            <div>
              <button type="button" onClick={() => setEditing(question)}>수정</button>
              <button type="button" onClick={() => void deleteQuestion(question)}>삭제</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
