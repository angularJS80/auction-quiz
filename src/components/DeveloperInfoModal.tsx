import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  ExternalLink,
  Heart,
  Mail,
  Smartphone,
  X,
} from "lucide-react";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { openExternalUrl } from "../utils/externalLink";

const CONTACT_EMAIL = "bigcen@naver.com";
const SPONSOR_URL = "https://qr.kakaopay.com/FPNetIYnO";

type DeveloperInfoModalProps = {
  open: boolean;
  onClose: () => void;
};

export function DeveloperInfoModal({ open, onClose }: DeveloperInfoModalProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    setCopyError("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  useBackAction(90, open, () => {
    onClose();
    return true;
  });

  if (!open) return null;

  async function handleCopyEmail() {
    setCopyError("");
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError("복사하지 못했습니다. 이메일을 직접 선택해 복사해 주세요.");
    }
  }

  return createPortal(
    <div
      className="modal-backdrop-react dev-info-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="modal-card-react dev-info-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dev-info-modal-title"
      >
        <div className="modal-card-header">
          <div className="dev-info-heading">
            <span className="dev-info-heading-icon" aria-hidden="true">
              <Smartphone size={18} strokeWidth={2.2} />
            </span>
            <div>
              <h2 id="dev-info-modal-title">제휴 및 개발자 정보</h2>
              <span className="dev-info-subtitle">365 퀴즈 · 주택 경매 권리분석</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="닫기"
          >
            <X size={16} strokeWidth={2.2} />
          </button>
        </div>

        <div className="dev-info-body">
          <div className="dev-info-metrics" aria-label="앱 개발 요약">
            <div className="dev-info-metric">
              <span className="dev-info-metric-label">운영 방식</span>
              <strong>무료 앱</strong>
            </div>
            <div className="dev-info-metric">
              <span className="dev-info-metric-label">개발 경력</span>
              <strong>IT 20년</strong>
            </div>
            <div className="dev-info-metric">
              <span className="dev-info-metric-label">제작 환경</span>
              <strong>모바일 99%</strong>
            </div>
          </div>

          <div className="dev-info-story">
            <h3>개발자 소개</h3>
            <p>
              누구나 부담 없이 주택 경매 권리분석을 꾸준히 학습할 수 있도록{" "}
              <strong>무료로 운영</strong>하고 있습니다.
            </p>
            <p>
              <strong>20년 IT 경력</strong>을 바탕으로, 작업의{" "}
              <strong>99%를 휴대폰만으로 진행</strong>해 앱 개발부터 출시까지 직접 완성했습니다.
            </p>
            <p>
              현재 자원이 협소해 <strong>무료 시스템</strong> 위에서 서비스를 운영하고 있어,
              시스템 안정성과 기능 확장을 위해 여러분의 후원이 큰 힘이 됩니다.
            </p>
          </div>

          <div className="dev-info-section">
            <div className="dev-info-section-head">
              <Mail size={14} aria-hidden="true" />
              <span>제휴 · 문의</span>
            </div>
            <ul className="dev-info-partner-list">
              <li>이런 앱을 <strong>휴대폰만 이용해서 개발</strong>하고 싶은 분</li>
              <li>기존 앱이나 서비스의 <strong>유지비를 절감</strong>하고 싶은 분</li>
              <li>퀴즈·학습형 앱 <strong>제휴 및 협업</strong>을 원하시는 분</li>
              <li>소규모·무료 인프라로 <strong>빠르게 출시</strong>하고 싶은 분</li>
            </ul>
            <p className="dev-info-partner-hint">
              편하게 아래 이메일로 문의해 주세요.
            </p>
            <div className="dev-info-email-box">
              <span className="dev-info-email-text">{CONTACT_EMAIL}</span>
              <div className="dev-info-email-actions">
                <button
                  type="button"
                  className="dev-info-copy-btn"
                  onClick={() => void handleCopyEmail()}
                >
                  {copied ? (
                    <Check size={13} aria-hidden="true" />
                  ) : (
                    <Copy size={13} aria-hidden="true" />
                  )}
                  <span>{copied ? "복사됨" : "복사"}</span>
                </button>
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="dev-info-mail-btn"
                >
                  <span>메일</span>
                </a>
              </div>
            </div>
            {copyError && (
              <p className="dev-info-copy-err" role="alert">{copyError}</p>
            )}
          </div>

          <div className="dev-info-support">
            <div className="dev-info-support-copy">
              <span className="dev-info-support-title">
                <Heart size={14} aria-hidden="true" />
                <span>시스템 안정성 · 확장을 위한 후원</span>
              </span>
              <p>
                보내주신 후원금은 무료 서비스 유지와 서버·기능 개선에 소중히 사용됩니다.
              </p>
            </div>
            <a
              href={SPONSOR_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="dev-info-sponsor-btn"
              onClick={(event) => {
                event.preventDefault();
                openExternalUrl(SPONSOR_URL);
              }}
            >
              <span>카카오페이로 후원하기</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
