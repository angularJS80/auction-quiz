import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ExternalLink, FlaskConical, Link2, MessageCircle, RotateCcw } from "lucide-react";

type KakaoIntentTestCardProps = {
  isBridgeAvailable?: boolean;
  compact?: boolean;
};

type PresetItem = {
  id: string;
  label: string;
  uri: string;
};

type TestStatusTone = "info" | "ok" | "warn" | "err";

type TestResult = {
  method: string;
  uri: string;
  at: string;
  tone: TestStatusTone;
  message: string;
};

const DEFAULT_INTENT_URI =
  "intent://launch#Intent;scheme=kakaotalk;package=com.kakao.talk;S.browser_fallback_url=https%3A%2F%2Faccounts.kakao.com;end";

const PRESETS: PresetItem[] = [
  {
    id: "intent-fallback-web",
    label: "카카오톡 intent://",
    uri: DEFAULT_INTENT_URI,
  },
  {
    id: "kakaotalk-scheme",
    label: "kakaotalk://launch",
    uri: "kakaotalk://launch",
  },
  {
    id: "intent-fallback-store",
    label: "스토어 폴백 intent://",
    uri: "intent://launch#Intent;scheme=kakaotalk;package=com.kakao.talk;S.browser_fallback_url=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dcom.kakao.talk;end",
  },
];

function isSafeKakaoTestUri(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return (
    lower.startsWith("intent:") ||
    lower.startsWith("kakaotalk:") ||
    lower.startsWith("market:") ||
    lower.startsWith("https://accounts.kakao.com") ||
    lower.startsWith("https://kauth.kakao.com")
  );
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function KakaoIntentTestCard({
  isBridgeAvailable = false,
  compact = false,
}: KakaoIntentTestCardProps) {
  const [targetUri, setTargetUri] = useState(DEFAULT_INTENT_URI);
  const [result, setResult] = useState<TestResult | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const isAndroidUa = typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
  const trimmedUri = targetUri.trim();
  const uriValid = isSafeKakaoTestUri(trimmedUri);

  function startTransitionMonitor(method: string, uri: string) {
    cleanupRef.current?.();
    const at = formatNowTime();
    let settled = false;

    setResult({
      method,
      uri,
      at,
      tone: "info",
      message: "호출을 시도했습니다. 외부 앱 전환 여부를 확인 중...",
    });

    const finish = (tone: TestStatusTone, message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      setResult({ method, uri, at, tone, message });
    };

    const onLeave = () => {
      if (document.visibilityState === "hidden" || !document.hasFocus()) {
        finish("ok", "외부 앱 전환(화면 이탈)이 감지되었습니다. 카카오톡 또는 폴백 화면 이동을 확인하세요.");
      }
    };

    const timer = window.setTimeout(() => {
      if (!isBridgeAvailable && !isAndroidUa) {
        finish("warn", "일반 브라우저에서는 intent:// 스킴이 차단되거나 무시될 수 있습니다. 안드로이드 앱 WebView에서 테스트해 주세요.");
      } else {
        finish(
          "warn",
          "2.5초 내 화면 이탈이 감지되지 않았습니다. 폴백 URL 이동 또는 adb logcat(AuctionQuizWebView, ExternalUrlHandler)을 확인해 주세요.",
        );
      }
    }, 2500);

    const cleanup = () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onLeave);
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("blur", onLeave);
      cleanupRef.current = null;
    };

    document.addEventListener("visibilitychange", onLeave);
    window.addEventListener("pagehide", onLeave);
    window.addEventListener("blur", onLeave);
    cleanupRef.current = cleanup;
  }

  function handleLocationAssign() {
    if (!uriValid) {
      setResult({
        method: "location.assign",
        uri: trimmedUri,
        at: formatNowTime(),
        tone: "err",
        message: "허용된 스킴(intent:, kakaotalk:, market:, 카카오 인증 URL)만 테스트할 수 있습니다.",
      });
      return;
    }
    startTransitionMonitor("현재 창 이동 (location.assign)", trimmedUri);
    try {
      window.location.assign(trimmedUri);
    } catch (caught) {
      cleanupRef.current?.();
      setResult({
        method: "현재 창 이동 (location.assign)",
        uri: trimmedUri,
        at: formatNowTime(),
        tone: "err",
        message: caught instanceof Error ? caught.message : "호출 중 오류가 발생했습니다.",
      });
    }
  }

  function handlePopupOpen() {
    if (!uriValid) {
      setResult({
        method: "window.open",
        uri: trimmedUri,
        at: formatNowTime(),
        tone: "err",
        message: "허용된 스킴(intent:, kakaotalk:, market:, 카카오 인증 URL)만 테스트할 수 있습니다.",
      });
      return;
    }
    startTransitionMonitor("팝업 호출 (window.open)", trimmedUri);
    try {
      const popup = window.open(trimmedUri, "_blank");
      if (popup === null && !isBridgeAvailable && !isAndroidUa) {
        cleanupRef.current?.();
        setResult({
          method: "팝업 호출 (window.open)",
          uri: trimmedUri,
          at: formatNowTime(),
          tone: "warn",
          message: "브라우저에서 팝업이 차단되었거나 null을 반환했습니다. 안드로이드 WebView(onCreateWindow)에서 확인하세요.",
        });
      }
    } catch (caught) {
      cleanupRef.current?.();
      setResult({
        method: "팝업 호출 (window.open)",
        uri: trimmedUri,
        at: formatNowTime(),
        tone: "err",
        message: caught instanceof Error ? caught.message : "팝업 호출 중 오류가 발생했습니다.",
      });
    }
  }

  function handleAnchorClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!uriValid) {
      event.preventDefault();
      setResult({
        method: "<a href> 클릭",
        uri: trimmedUri,
        at: formatNowTime(),
        tone: "err",
        message: "허용된 스킴(intent:, kakaotalk:, market:, 카카오 인증 URL)만 테스트할 수 있습니다.",
      });
      return;
    }
    startTransitionMonitor("링크 클릭 (<a href>)", trimmedUri);
  }

  return (
    <div className={`admin-intent-test-card${compact ? " is-compact" : ""}`}>
      <div className="admin-intent-test-head">
        <span className="admin-intent-test-title">
          <FlaskConical size={14} aria-hidden="true" />
          <span>카카오 intent:// 열기 테스트</span>
        </span>
        <span className={`version-badge ${isBridgeAvailable ? "is-current" : "is-old"}`}>
          {isBridgeAvailable ? "앱 WebView" : isAndroidUa ? "Android 웹" : "데스크톱 웹"}
        </span>
      </div>

      {!compact && (
        <p className="admin-intent-test-desc">
          안드로이드 WebView의 <code>shouldOverrideUrlLoading</code> / <code>onCreateWindow</code> /{" "}
          <code>ExternalUrlHandler</code>가 카카오톡 <code>intent://</code> 스킴과 폴백 URL을 정상 처리하는지 확인합니다.
        </p>
      )}

      <div className="admin-intent-presets" role="group" aria-label="테스트 URI 프리셋">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`admin-intent-preset-btn${trimmedUri === preset.uri ? " is-active" : ""}`}
            onClick={() => setTargetUri(preset.uri)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="admin-intent-input-row">
        <input
          type="text"
          className="admin-intent-input"
          value={targetUri}
          onChange={(event) => setTargetUri(event.target.value)}
          aria-label="테스트할 intent URI"
          spellCheck={false}
        />
        {targetUri !== DEFAULT_INTENT_URI && (
          <button
            type="button"
            className="admin-intent-reset-btn"
            onClick={() => setTargetUri(DEFAULT_INTENT_URI)}
            title="기본값 복원"
            aria-label="기본 intent URI로 복원"
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="admin-intent-actions">
        <button
          type="button"
          className="admin-intent-action-btn is-primary"
          onClick={handleLocationAssign}
        >
          <MessageCircle size={13} aria-hidden="true" />
          <span>intent:// 열기</span>
        </button>

        <button
          type="button"
          className="admin-intent-action-btn"
          onClick={handlePopupOpen}
        >
          <ExternalLink size={13} aria-hidden="true" />
          <span>팝업(window.open)</span>
        </button>

        <a
          href={uriValid ? trimmedUri : "#"}
          className="admin-intent-action-btn"
          onClick={handleAnchorClick}
        >
          <Link2 size={13} aria-hidden="true" />
          <span>링크(&lt;a&gt;) 클릭</span>
        </a>
      </div>

      {result && (
        <div className={`admin-intent-result is-${result.tone}`} role="status">
          <div className="admin-intent-result-meta">
            <strong>{result.method}</strong>
            <span>{result.at}</span>
          </div>
          <p>{result.message}</p>
        </div>
      )}
    </div>
  );
}
