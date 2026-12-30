import type { SVGProps } from "react";

export type MagnifierStatusIconProps = SVGProps<SVGSVGElement> & {
  available: boolean;
  size?: number;
  showCompassHints?: boolean;
};

/**
 * Magnifier status icon:
 * - When available: Magnifier with a vivid green outer circle (초록색 겉 동그라미)
 * - When exhausted: Magnifier with a vivid red diagonal slash (적색 작대기 사선) and red outer ring
 * - Optional compass hints (동서남북) for the floating drag-and-drop loupe
 */
export function MagnifierStatusIcon({
  available,
  size = 20,
  className = "",
  showCompassHints = false,
  ...props
}: MagnifierStatusIconProps) {
  const statusClass = available ? "is-available" : "is-exhausted";
  const ariaLabel = available
    ? "돋보기 이용 가능 (정상)"
    : "돋보기 잔여 횟수 소진됨 (충전 필요)";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`magnifier-status-icon ${statusClass} ${className}`.trim()}
      role="img"
      aria-label={ariaLabel}
      {...props}
    >
      {available ? (
        <>
          {/* 초록색 겉 동그라미 (Green outer circle for available / valid) */}
          <circle
            cx="12"
            cy="12"
            r="9.5"
            stroke="#10b981"
            strokeWidth="2.2"
            className="magnifier-status-ring is-green"
          />

          {/* 돋보기 렌즈 및 손잡이 (Magnifier glass & handle) */}
          <circle
            cx="11"
            cy="11"
            r="4.8"
            stroke="currentColor"
            strokeWidth="2.1"
            className="magnifier-status-glass"
          />
          <line
            x1="14.5"
            y1="14.5"
            x2="17.8"
            y2="17.8"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            className="magnifier-status-handle"
          />

          {/* Optional compass hints: 동서남북 4방향 미세 인디케이터 */}
          {showCompassHints && (
            <g className="magnifier-compass-hints" stroke="#10b981" strokeWidth="1.6" strokeLinecap="round">
              <line x1="12" y1="0.8" x2="12" y2="2.2" /> {/* 북 */}
              <line x1="12" y1="21.8" x2="12" y2="23.2" /> {/* 남 */}
              <line x1="0.8" y1="12" x2="2.2" y2="12" /> {/* 서 */}
              <line x1="21.8" y1="12" x2="23.2" y2="12" /> {/* 동 */}
            </g>
          )}
        </>
      ) : (
        <>
          {/* 적색 겉 동그라미 (Red outer circle for exhausted / unavailable) */}
          <circle
            cx="12"
            cy="12"
            r="9.5"
            stroke="#ef4444"
            strokeWidth="2.2"
            strokeOpacity="0.85"
            className="magnifier-status-ring is-red"
          />

          {/* 돋보기 (소진 상태: 반투명 처리) */}
          <circle
            cx="11"
            cy="11"
            r="4.8"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeOpacity="0.45"
            className="magnifier-status-glass is-dimmed"
          />
          <line
            x1="14.5"
            y1="14.5"
            x2="17.8"
            y2="17.8"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeOpacity="0.45"
            className="magnifier-status-handle is-dimmed"
          />

          {/* 적색 작대기 사선 (Bold Red diagonal slash across the magnifier) */}
          <line
            x1="18.8"
            y1="5.2"
            x2="5.2"
            y2="18.8"
            stroke="#ef4444"
            strokeWidth="2.6"
            strokeLinecap="round"
            className="magnifier-status-slash"
          />

          {/* Optional compass hints: 소진 시에도 4방향 위치 안내 유지 */}
          {showCompassHints && (
            <g className="magnifier-compass-hints" stroke="#ef4444" strokeWidth="1.6" strokeLinecap="round" opacity="0.6">
              <line x1="12" y1="0.8" x2="12" y2="2.2" />
              <line x1="12" y1="21.8" x2="12" y2="23.2" />
              <line x1="0.8" y1="12" x2="2.2" y2="12" />
              <line x1="21.8" y1="12" x2="23.2" y2="12" />
            </g>
          )}
        </>
      )}
    </svg>
  );
}
