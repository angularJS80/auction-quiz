import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import type { PointGainEventData } from "../utils/rankTier";

type PointGainToastProps = {
  event: PointGainEventData | null;
  onDismiss?: () => void;
};

export function PointGainToast({ event, onDismiss }: PointGainToastProps) {
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    if (!event) {
      setIsExiting(false);
      return;
    }
    setIsExiting(false);
    const exitTimer = window.setTimeout(() => {
      setIsExiting(true);
    }, 2850);
    return () => window.clearTimeout(exitTimer);
  }, [event]);

  if (!event) return null;

  return (
    <div
      className={`point-gain-toast-wrap${isExiting ? " is-exiting" : ""}`}
      role="status"
      aria-live="polite"
    >
      <div
        className="point-gain-toast"
        onClick={() => onDismiss?.()}
        title="터치하여 닫기"
      >
        <span className="point-gain-toast-shimmer" aria-hidden="true" />
        <div className="point-gain-toast-icon-wrap" aria-hidden="true">
          <Sparkles size={18} strokeWidth={2.4} className="point-gain-toast-icon" />
        </div>
        <div className="point-gain-toast-content">
          <div className="point-gain-toast-header">
            {event.tag && <span className="point-gain-toast-tag">{event.tag}</span>}
            <span className="point-gain-toast-pts">+{event.delta.toLocaleString("ko-KR")}P</span>
          </div>
          <div className="point-gain-toast-desc">{event.reason}</div>
        </div>
        <button
          type="button"
          className="point-gain-toast-close"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss?.();
          }}
          aria-label="알림 닫기"
        >
          <X size={14} strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
}
