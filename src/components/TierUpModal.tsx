import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Shield, Sparkles, Trophy, X } from "lucide-react";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { getTierToneIndex, type TierUpEventData } from "../utils/rankTier";

type TierUpModalProps = {
  event: TierUpEventData | null;
  onClose: () => void;
  onOpenRank?: () => void;
};

const CONFETTI_PIECES = [
  { x: "-135px", y: "-120px", r: "-48deg", color: "#fbbf24", delay: "0ms" },
  { x: "-95px", y: "-155px", r: "35deg", color: "#34d399", delay: "40ms" },
  { x: "-45px", y: "-170px", r: "-22deg", color: "#38bdf8", delay: "20ms" },
  { x: "0px", y: "-182px", r: "18deg", color: "#f59e0b", delay: "60ms" },
  { x: "52px", y: "-168px", r: "42deg", color: "#fb7185", delay: "30ms" },
  { x: "102px", y: "-148px", r: "-36deg", color: "#a78bfa", delay: "50ms" },
  { x: "138px", y: "-115px", r: "52deg", color: "#34d399", delay: "10ms" },
  { x: "-155px", y: "-45px", r: "-65deg", color: "#38bdf8", delay: "70ms" },
  { x: "155px", y: "-40px", r: "65deg", color: "#fbbf24", delay: "80ms" },
  { x: "-142px", y: "45px", r: "-40deg", color: "#fb7185", delay: "90ms" },
  { x: "145px", y: "52px", r: "38deg", color: "#a78bfa", delay: "65ms" },
  { x: "-88px", y: "110px", r: "28deg", color: "#f59e0b", delay: "110ms" },
  { x: "90px", y: "112px", r: "-26deg", color: "#34d399", delay: "100ms" },
  { x: "-25px", y: "126px", r: "15deg", color: "#38bdf8", delay: "120ms" },
  { x: "32px", y: "124px", r: "-19deg", color: "#fbbf24", delay: "130ms" },
];

export function TierUpModal({ event, onClose, onOpenRank }: TierUpModalProps) {
  const [gaugeWidth, setGaugeWidth] = useState(0);

  useEffect(() => {
    if (!event) return;
    setGaugeWidth(0);
    const timer = window.setTimeout(() => {
      setGaugeWidth(event.nextTierPct);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [event]);

  useEffect(() => {
    if (!event) return;
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [event, onClose]);

  useBackAction(95, Boolean(event), () => {
    onClose();
    return true;
  });

  if (!event) return null;

  const lvTone = getTierToneIndex(event.newLevelNumber);

  return createPortal(
    <div
      className="modal-backdrop-react tier-up-backdrop"
      role="presentation"
      onMouseDown={(mouseEvent) => {
        if (mouseEvent.target === mouseEvent.currentTarget) onClose();
      }}
    >
      <section
        className="modal-card-react tier-up-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tier-up-title"
      >
        <div className="tier-up-confetti" aria-hidden="true">
          {CONFETTI_PIECES.map((piece, index) => (
            <span
              key={index}
              className="tier-up-particle"
              style={{
                ["--tx" as string]: piece.x,
                ["--ty" as string]: piece.y,
                ["--tr" as string]: piece.r,
                backgroundColor: piece.color,
                animationDelay: piece.delay,
              }}
            />
          ))}
        </div>

        <button
          type="button"
          className="icon-close-btn tier-up-close"
          onClick={onClose}
          aria-label="닫기"
        >
          <X size={16} strokeWidth={2.2} />
        </button>

        <div className="tier-up-hero">
          <span className="tier-up-eyebrow">
            <Sparkles size={13} aria-hidden="true" />
            <span>LEVEL UP · 티어 승급!</span>
          </span>

          <div className="tier-up-emblem-wrap">
            <span className={`tier-up-halo is-lv-${lvTone}`} aria-hidden="true" />
            <div className={`tier-up-emblem is-lv-${lvTone}`}>
              <Shield size={36} strokeWidth={2.2} aria-hidden="true" />
              <span className="tier-up-lv-pill">Lv.{event.newLevelNumber}</span>
            </div>
          </div>

          <h2 id="tier-up-title" className="tier-up-title">
            {event.newTierTitle}
          </h2>
          <p className="tier-up-subtitle">
            {event.newTierLabel} 승급을 축하합니다!
          </p>

          <div className="tier-up-transition" aria-label="티어 승급 내역">
            <span className="tier-up-prev-badge">{event.previousTierTitle}</span>
            <ArrowRight size={14} className="tier-up-arrow" aria-hidden="true" />
            <span className={`tier-up-new-badge is-lv-${lvTone}`}>
              Lv.{event.newLevelNumber} {event.newTierTitle}
            </span>
          </div>
        </div>

        <div className="tier-up-exp-box">
          <div className="tier-up-exp-head">
            <span>
              {event.isMax
                ? "최고 등급 달성"
                : `다음 티어: ${event.nextTierLabel}`}
            </span>
            <span className="tier-up-exp-points">
              {event.earnedPoints && event.earnedPoints > 0 && (
                <span className="tier-up-earned-pill">
                  +{event.earnedPoints.toLocaleString("ko-KR")}P
                </span>
              )}
              <strong>{event.totalPoints.toLocaleString("ko-KR")}P</strong>
            </span>
          </div>
          <div className="tier-up-exp-track" aria-hidden="true">
            <div
              className={`tier-up-exp-fill${event.isMax ? " is-max" : ""}`}
              style={{ width: `${gaugeWidth}%` }}
            />
          </div>
          <p className="tier-up-exp-note">
            {event.isMax
              ? "모든 티어를 달성했습니다! 꾸준히 학습해 랭킹 정상을 유지해 보세요."
              : `새 티어 게이지로 리셋되었습니다 · 다음 승급까지 ${event.nextTierRemaining.toLocaleString("ko-KR")}P (${event.nextTierPct}%)`}
          </p>
        </div>

        <div className="tier-up-actions">
          {onOpenRank && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                onClose();
                onOpenRank();
              }}
            >
              <Trophy size={14} aria-hidden="true" />
              <span>랭킹 보기</span>
            </button>
          )}
          <button
            type="button"
            className="btn-primary"
            onClick={onClose}
          >
            계속 학습하기
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
