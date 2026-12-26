import { useEffect, useState } from "react";
import { Power } from "lucide-react";
import {
  updateAdminAdMode,
  type AdModeResponse,
  type AdTypesMap,
} from "../../api";

type AdminAdModeSectionProps = {
  accessToken: string;
  adMode: AdModeResponse | null;
  onUpdated: (next: AdModeResponse) => void;
  onMessage: (message: string) => void;
  onError?: (message: string) => void;
};

const DEFAULT_AD_TYPE_LABELS: Array<{ key: string; label: string }> = [
  { key: "banner", label: "배너 광고 (banner)" },
  { key: "interstitial", label: "전면 광고 (interstitial)" },
  { key: "rewarded", label: "보상형 광고 (rewarded)" },
  { key: "rewarded_interstitial", label: "보상형 전면 광고 (rewarded_interstitial)" },
  { key: "native", label: "네이티브 광고 (native)" },
  { key: "app_open", label: "앱 오프닝 광고 (app_open)" },
];

function resolveAdTypeItems(adMode: AdModeResponse | null): Array<{ key: string; label: string }> {
  const labelMap = new Map<string, string>(DEFAULT_AD_TYPE_LABELS.map((item) => [item.key, item.label]));
  const orderedKeys: string[] = [];

  if (Array.isArray(adMode?.supportedAdTypes)) {
    for (const item of adMode.supportedAdTypes) {
      if (typeof item === "string") {
        if (item && !orderedKeys.includes(item)) orderedKeys.push(item);
      } else if (item && typeof item.code === "string") {
        labelMap.set(item.code, item.label ? `${item.label} (${item.code})` : item.code);
        if (!orderedKeys.includes(item.code)) orderedKeys.push(item.code);
      }
    }
  }

  for (const key of Object.keys(adMode?.adTypes ?? {})) {
    if (key && !orderedKeys.includes(key)) orderedKeys.push(key);
  }
  for (const item of DEFAULT_AD_TYPE_LABELS) {
    if (!orderedKeys.includes(item.key)) orderedKeys.push(item.key);
  }

  return orderedKeys.map((key) => ({ key, label: labelMap.get(key) ?? key }));
}

function formatTime(value?: string | null) {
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

function buildInitialAdTypes(adMode: AdModeResponse | null): Record<string, boolean> {
  const source = adMode?.adTypes ?? {};
  const result: Record<string, boolean> = {};
  for (const item of resolveAdTypeItems(adMode)) {
    result[item.key] = Boolean(source[item.key]);
  }
  return result;
}

export function AdminAdModeSection({
  accessToken,
  adMode,
  onUpdated,
  onMessage,
  onError,
}: AdminAdModeSectionProps) {
  const [enabled, setEnabled] = useState(Boolean(adMode?.globalEnabled ?? adMode?.enabled));
  const [testMode, setTestMode] = useState(Boolean(adMode?.testMode));
  const [adTypes, setAdTypes] = useState<Record<string, boolean>>(() => buildInitialAdTypes(adMode));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEnabled(Boolean(adMode?.globalEnabled ?? adMode?.enabled));
    setTestMode(Boolean(adMode?.testMode));
    setAdTypes(buildInitialAdTypes(adMode));
  }, [adMode]);

  const serverEnabled = Boolean(adMode?.globalEnabled ?? adMode?.enabled);
  const effectiveMap: AdTypesMap = adMode?.effectiveAdTypes ?? {};
  const adTypeItems = resolveAdTypeItems(adMode);

  async function save(overridePayload?: { enabled?: boolean }) {
    setBusy(true);
    onError?.("");
    try {
      const payload = overridePayload
        ? overridePayload
        : {
            enabled,
            testMode,
            adTypes,
          };
      const next = await updateAdminAdMode(accessToken, payload);
      setEnabled(Boolean(next.globalEnabled ?? next.enabled));
      if (typeof next.testMode === "boolean") setTestMode(next.testMode);
      if (next.adTypes) {
        setAdTypes(buildInitialAdTypes(next));
      }
      onUpdated(next);
      onMessage(
        overridePayload?.enabled === false
          ? "모든 광고를 즉시 중지했습니다. (사용자 개별 설정보다 우선 적용)"
          : "광고 모드 설정을 저장했습니다.",
      );
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "광고 모드 설정 저장에 실패했습니다.";
      if (onError) onError(message);
      else onMessage(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-auto-config">
      <div className="admin-section-header">
        <h3>광고 모드 설정</h3>
        <span className={`admin-status-text${serverEnabled ? " is-on" : ""}`}>
          {serverEnabled
            ? `ON${adMode?.testMode ? " (테스트 광고)" : " (실광고)"}`
            : "OFF (전체 중지됨)"}
        </span>
      </div>

      <p className="admin-status-summary">
        전체 광고가 꺼져 있으면 개별 광고 유형 설정과 무관하게 모든 광고가 중지됩니다.
      </p>

      <div className="admin-status-meta">
        <span>최근 수정: {formatTime(adMode?.updatedAt)}</span>
        {adMode?.updatedBy && <span>수정자: {adMode.updatedBy}</span>}
        {adMode?.source && <span>조회: {adMode.source === "db" ? "D1" : adMode.source.toUpperCase()}</span>}
      </div>

      <label className="admin-checkbox-row">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        <span>전체 광고 사용 (enabled)</span>
      </label>

      <label className="admin-checkbox-row">
        <input
          type="checkbox"
          checked={testMode}
          onChange={(event) => setTestMode(event.target.checked)}
        />
        <span>구글 테스트 광고 모드 (testMode)</span>
      </label>

      <div className="admin-subpanel">
        <div className="admin-section-header">
          <h4>광고 유형별 설정</h4>
          {!enabled && <span className="admin-kpi-sub">전체 OFF 시 모두 무시됨</span>}
        </div>
        <div className="admin-ad-types-grid">
          {adTypeItems.map((item) => {
            const effectiveOn = Boolean(serverEnabled && (effectiveMap[item.key] ?? adMode?.adTypes?.[item.key]));
            return (
              <label key={item.key} className="admin-checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(adTypes[item.key])}
                  onChange={(event) =>
                    setAdTypes((current) => ({ ...current, [item.key]: event.target.checked }))
                  }
                />
                <span>
                  {item.label}
                  {adMode && (
                    <small className="admin-kpi-sub">
                      {" "}· 실제 {effectiveOn ? "ON" : "OFF"}
                    </small>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="admin-actions-row">
        <button
          type="button"
          className="auth-submit"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? "저장 중..." : "설정 저장"}
        </button>
        <button
          type="button"
          className="auth-button"
          disabled={busy || (!serverEnabled && !enabled)}
          onClick={() => void save({ enabled: false })}
        >
          <Power size={13} aria-hidden="true" />
          <span>모든 광고 즉시 끄기</span>
        </button>
      </div>
    </div>
  );
}
