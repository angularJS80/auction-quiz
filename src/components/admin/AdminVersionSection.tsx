import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Check,
  History,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
} from "lucide-react";
import { apiRequest } from "../../api";
import { openExternalUrl } from "../../utils/externalLink";

export type AppVersionItem = {
  id?: number;
  version: string;
  title?: string | null;
  releaseNotes?: string | null;
  minVersion?: string | null;
  forceUpdate?: boolean;
  appUrl?: string | null;
  isCurrent?: boolean;
  createdBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

type AdminVersionSectionProps = {
  accessToken?: string;
  onMessage?: (msg: string) => void;
};

function formatDate(iso?: string | null) {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminVersionSection({ accessToken, onMessage }: AdminVersionSectionProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [current, setCurrent] = useState<AppVersionItem | null>(null);
  const [history, setHistory] = useState<AppVersionItem[]>([]);
  const [total, setTotal] = useState(0);

  // Tab: "edit" (edit current/selected) | "new" (register new) | "history" (view list)
  const [activeTab, setActiveTab] = useState<"edit" | "new" | "history">("edit");

  // Form states
  const [editId, setEditId] = useState<number | undefined>(undefined);
  const [formVersion, setFormVersion] = useState("1.0.0");
  const [formTitle, setFormTitle] = useState("");
  const [formReleaseNotes, setFormReleaseNotes] = useState("");
  const [formMinVersion, setFormMinVersion] = useState("1.0.0");
  const [formForceUpdate, setFormForceUpdate] = useState(false);
  const [formAppUrl, setFormAppUrl] = useState("");
  const [formIsCurrent, setFormIsCurrent] = useState(true);

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadVersionData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (accessToken) {
        const data = await apiRequest<{
          ok?: boolean;
          current?: AppVersionItem;
          versions?: AppVersionItem[];
          total?: number;
        }>("/api/admin/app-version?limit=50", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (data.current) {
          setCurrent(data.current);
          setFormVersion(data.current.version);
          setFormTitle(data.current.title || "");
          setFormReleaseNotes(data.current.releaseNotes || "");
          setFormMinVersion(data.current.minVersion || data.current.version);
          setFormForceUpdate(Boolean(data.current.forceUpdate));
          setFormAppUrl(data.current.appUrl || "");
          setFormIsCurrent(true);
          setEditId(data.current.id);
        }
        setHistory(data.versions ?? []);
        setTotal(data.total ?? (data.versions?.length ? data.versions.length : data.current ? 1 : 0));
      } else {
        const data = await apiRequest<{
          ok?: boolean;
          version: string;
          id?: number;
          title?: string | null;
          releaseNotes?: string | null;
          minVersion?: string | null;
          forceUpdate?: boolean;
          appUrl?: string | null;
          isCurrent?: boolean;
          history?: AppVersionItem[];
          totalVersions?: number;
        }>("/api/app-version?history=true");
        const currItem: AppVersionItem = {
          id: data.id,
          version: data.version,
          title: data.title,
          releaseNotes: data.releaseNotes,
          minVersion: data.minVersion,
          forceUpdate: data.forceUpdate,
          appUrl: data.appUrl,
          isCurrent: data.isCurrent,
        };
        setCurrent(currItem);
        setFormVersion(currItem.version);
        setFormTitle(currItem.title || "");
        setFormReleaseNotes(currItem.releaseNotes || "");
        setFormMinVersion(currItem.minVersion || currItem.version);
        setFormForceUpdate(Boolean(currItem.forceUpdate));
        setFormAppUrl(currItem.appUrl || "");
        setFormIsCurrent(true);
        setEditId(currItem.id);
        setHistory(data.history ?? []);
        setTotal(data.totalVersions ?? (data.history?.length ? data.history.length : 1));
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "버전 정보를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadVersionData();
  }, [loadVersionData]);

  function startEdit(item: AppVersionItem) {
    setEditId(item.id);
    setFormVersion(item.version);
    setFormTitle(item.title || "");
    setFormReleaseNotes(item.releaseNotes || "");
    setFormMinVersion(item.minVersion || item.version);
    setFormForceUpdate(Boolean(item.forceUpdate));
    setFormAppUrl(item.appUrl || "");
    setFormIsCurrent(Boolean(item.isCurrent));
    setActiveTab("edit");
    setNotice(`버전 '${item.version}' 수정 모드로 전환되었습니다.`);
  }

  function startNew() {
    setEditId(undefined);
    // suggest incremented version
    const parts = (current?.version || "1.0.0").split(".").map(Number);
    if (parts.length === 3 && parts.every((n) => Number.isInteger(n))) {
      parts[2] += 1;
      setFormVersion(parts.join("."));
    } else {
      setFormVersion("1.0.1");
    }
    setFormTitle("");
    setFormReleaseNotes("");
    setFormMinVersion(current?.version || "1.0.0");
    setFormForceUpdate(false);
    setFormAppUrl("");
    setFormIsCurrent(true);
    setActiveTab("new");
    setNotice("");
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!accessToken) {
      setError("관리자 로그인이 필요합니다.");
      return;
    }
    const cleanVer = formVersion.trim();
    if (!cleanVer) {
      setError("버전 문자열을 입력해 주세요.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (activeTab === "new") {
        await apiRequest<{ ok?: boolean }>("/api/admin/app-version", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            version: cleanVer,
            title: formTitle.trim() || undefined,
            releaseNotes: formReleaseNotes.trim() || undefined,
            minVersion: formMinVersion.trim() || undefined,
            forceUpdate: formForceUpdate,
            appUrl: formAppUrl.trim() || undefined,
            isCurrent: formIsCurrent,
          }),
        });
        const msg = `새 웹앱 버전 '${cleanVer}'이 등록되었습니다.`;
        setNotice(msg);
        onMessage?.(msg);
      } else {
        await apiRequest<{ ok?: boolean }>("/api/admin/app-version", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            id: editId,
            version: cleanVer,
            title: formTitle.trim() || undefined,
            releaseNotes: formReleaseNotes.trim() || undefined,
            minVersion: formMinVersion.trim() || undefined,
            forceUpdate: formForceUpdate,
            appUrl: formAppUrl.trim() || undefined,
            isCurrent: formIsCurrent,
          }),
        });
        const msg = `웹앱 버전 '${cleanVer}' 정보가 저장되었습니다.`;
        setNotice(msg);
        onMessage?.(msg);
      }
      await loadVersionData();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "버전 저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    if (!accessToken) return;
    setSaving(true);
    setError("");
    setNotice("");
    setConfirmDeleteId(null);
    try {
      await apiRequest<{ ok?: boolean }>(`/api/admin/app-version/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const msg = "해당 버전 기록이 삭제되었습니다.";
      setNotice(msg);
      onMessage?.(msg);
      await loadVersionData();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "버전 삭제에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-auto-config admin-version-section">
      <div className="admin-section-header">
        <div className="admin-section-title-wrap">
          <Tag size={16} aria-hidden="true" />
          <h3>웹앱 버전 관리 및 릴리스 설정</h3>
        </div>
        <button
          type="button"
          className="auth-button admin-refresh-btn"
          onClick={() => void loadVersionData()}
          disabled={loading}
          title="새로고침"
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} aria-hidden="true" />
          <span>새로고침</span>
        </button>
      </div>

      {error && <p className="form-feedback is-err">{error}</p>}
      {notice && <p className="form-feedback is-ok">{notice}</p>}

      {current && (
        <div className="version-current-banner">
          <div className="version-banner-head">
            <span className="version-badge is-current">현재 활성 버전</span>
            <strong className="version-number">v{current.version}</strong>
            {current.forceUpdate && (
              <span className="version-badge is-force">강제 업데이트 ON</span>
            )}
          </div>
          {current.title && <h4 className="version-title-text">{current.title}</h4>}
          {current.releaseNotes && <p className="version-notes-text">{current.releaseNotes}</p>}
          <div className="version-meta-row">
            <span>최소 지원: v{current.minVersion || current.version}</span>
            {current.appUrl && (
              <span>
                앱 링크:{" "}
                <a
                  href={current.appUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => {
                    if (current.appUrl) {
                      event.preventDefault();
                      openExternalUrl(current.appUrl);
                    }
                  }}
                >
                  {current.appUrl}
                </a>
              </span>
            )}
            <span>최종 수정: {formatDate(current.updatedAt || current.createdAt)}</span>
          </div>
        </div>
      )}

      <div className="admin-tool-bar" role="tablist" aria-label="버전 작업">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "edit"}
          className={`admin-tool-btn${activeTab === "edit" ? " is-active" : ""}`}
          onClick={() => {
            if (current && editId !== current.id) {
              startEdit(current);
            } else {
              setActiveTab("edit");
            }
          }}
        >
          <Pencil size={13} aria-hidden="true" />
          <span>{editId && current && editId !== current.id ? "지정 버전 수정" : "현재 버전 수정"}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "new"}
          className={`admin-tool-btn is-amber${activeTab === "new" ? " is-active" : ""}`}
          onClick={startNew}
        >
          <Plus size={13} aria-hidden="true" />
          <span>새 버전 등록</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "history"}
          className={`admin-tool-btn${activeTab === "history" ? " is-active" : ""}`}
          onClick={() => setActiveTab("history")}
        >
          <History size={13} aria-hidden="true" />
          <span>버전 히스토리 ({total})</span>
        </button>
      </div>

      {(activeTab === "edit" || activeTab === "new") && (
        <form className="admin-edit-form version-form" onSubmit={(e) => void handleSave(e)}>
          <div className="admin-section-header">
            <h4>{activeTab === "new" ? "✨ 새 웹앱 버전 등록" : `✏️ 버전 정보 수정 (ID: ${editId ?? "현재"})`}</h4>
            {activeTab === "new" && (
              <span className="admin-status-text is-on">새 버전으로 발행</span>
            )}
          </div>

          <div className="admin-inline-fields">
            <label>
              버전 문자열 (예: 1.2.0)
              <input
                type="text"
                value={formVersion}
                onChange={(e) => setFormVersion(e.target.value)}
                placeholder="1.0.0"
                required
                maxLength={50}
              />
            </label>
            <label>
              최소 지원 버전 (하위 호환)
              <input
                type="text"
                value={formMinVersion}
                onChange={(e) => setFormMinVersion(e.target.value)}
                placeholder="1.0.0"
                maxLength={50}
              />
            </label>
          </div>

          <label>
            릴리스 제목
            <input
              type="text"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="예: 2026 연말 개편 및 신규 권리분석 퀴즈 업데이트"
              maxLength={150}
            />
          </label>

          <label>
            상세 릴리스 노트 / 변경사항
            <textarea
              rows={3}
              value={formReleaseNotes}
              onChange={(e) => setFormReleaseNotes(e.target.value)}
              placeholder="주요 업데이트 내용과 개선사항을 입력해 주세요."
            />
          </label>

          <label>
            앱 접속/다운로드 URL (선택)
            <input
              type="url"
              value={formAppUrl}
              onChange={(e) => setFormAppUrl(e.target.value)}
              placeholder="https://..."
            />
          </label>

          <div className="version-checkboxes-row">
            <label className="admin-checkbox-row">
              <input
                type="checkbox"
                checked={formIsCurrent}
                onChange={(e) => setFormIsCurrent(e.target.checked)}
              />
              <span>이 버전을 현재 활성 버전으로 지정</span>
            </label>
            <label className="admin-checkbox-row">
              <input
                type="checkbox"
                checked={formForceUpdate}
                onChange={(e) => setFormForceUpdate(e.target.checked)}
              />
              <span className="is-force-label">클라이언트 강제 새로고침/업데이트 요구</span>
            </label>
          </div>

          <div className="admin-actions-row">
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? (
                <>
                  <LoaderCircle size={14} className="spin" aria-hidden="true" />
                  <span>저장 중...</span>
                </>
              ) : activeTab === "new" ? (
                <>
                  <Sparkles size={14} aria-hidden="true" />
                  <span>새 버전 등록 및 적용</span>
                </>
              ) : (
                <>
                  <Check size={14} aria-hidden="true" />
                  <span>수정 내용 저장</span>
                </>
              )}
            </button>
            {activeTab === "new" && (
              <button
                type="button"
                className="auth-button"
                onClick={() => {
                  if (current) startEdit(current);
                }}
              >
                취소
              </button>
            )}
          </div>
        </form>
      )}

      {activeTab === "history" && (
        <div className="version-history-list">
          {history.length === 0 ? (
            <p className="version-empty-hint">등록된 이전 버전 이력이 없습니다.</p>
          ) : (
            history.map((item) => {
              const isItemCurrent = Boolean(item.isCurrent || (current && item.id === current.id));
              return (
                <article
                  key={item.id ?? item.version}
                  className={`version-history-card${isItemCurrent ? " is-active" : ""}`}
                >
                  <div className="version-history-head">
                    <div className="version-history-title-wrap">
                      <strong className="version-history-ver">v{item.version}</strong>
                      {isItemCurrent ? (
                        <span className="version-badge is-current">활성</span>
                      ) : (
                        <span className="version-badge is-old">이전</span>
                      )}
                      {item.forceUpdate && (
                        <span className="version-badge is-force">강제</span>
                      )}
                      {item.title && <span className="version-history-title">{item.title}</span>}
                    </div>

                    <div className="admin-actions-row">
                      <button
                        type="button"
                        className="auth-button admin-icon-action"
                        onClick={() => startEdit(item)}
                        title="버전 정보 수정"
                      >
                        <Pencil size={12} aria-hidden="true" />
                        <span>수정</span>
                      </button>
                      {item.id && !isItemCurrent && (
                        confirmDeleteId === item.id ? (
                          <span className="inline-confirm">
                            <button
                              type="button"
                              className="danger-btn"
                              onClick={() => void handleDelete(item.id!)}
                              disabled={saving}
                            >
                              확인
                            </button>
                            <button
                              type="button"
                              className="auth-button"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              취소
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="wrong-delete-btn admin-inline-delete"
                            onClick={() => setConfirmDeleteId(item.id!)}
                            title="버전 기록 삭제"
                            aria-label="버전 기록 삭제"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {item.releaseNotes && (
                    <p className="version-history-notes">{item.releaseNotes}</p>
                  )}

                  <div className="version-meta-row">
                    <span>최소 호환: v{item.minVersion || "-"}</span>
                    <span>등록일: {formatDate(item.createdAt)}</span>
                    {item.createdBy && <span>등록자: {item.createdBy}</span>}
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
