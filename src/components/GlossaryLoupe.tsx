import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CreditCard,
  Info,
  Lightbulb,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { useGlossaryLookup } from "../hooks/useGlossaryLookup";
import { useBackAction } from "../hooks/useAndroidBackHandler";
import { useIapQuota } from "../hooks/useIapQuota";
import { detectTermAtPoint, type DetectedTermHit } from "../utils/glossaryHitTest";
import { MagnifierPurchaseSheet } from "./MagnifierPurchaseSheet";
import { MagnifierStatusIcon } from "./MagnifierStatusIcon";

type GlossaryLoupeProps = {
  context?: string;
  enabled?: boolean;
  accessToken?: string;
  idleHint?: boolean;
  onIdleHintDismiss?: () => void;
};

type DragState = {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  pointerX: number;
  pointerY: number;
  lensX: number;
  lensY: number;
  dragging: boolean;
};

const DRAG_THRESHOLD_PX = 6;
const TOUCH_LENS_OFFSET_Y = 58;

export function GlossaryLoupe({
  context,
  enabled = true,
  accessToken,
  idleHint = false,
  onIdleHintDismiss,
}: GlossaryLoupeProps) {
  const {
    knownTerms,
    activeTerm,
    activeEntry,
    activeMeta,
    loading,
    error,
    canGoBack,
    lookupTerm,
    goBack,
    closeGlossary,
  } = useGlossaryLookup();

  const {
    quota,
    loading: quotaLoading,
    refresh: refreshQuota,
    consume: consumeQuota,
    grant: grantQuota,
  } = useIapQuota(accessToken);

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [liveHit, setLiveHit] = useState<DetectedTermHit | null>(null);
  const [pinnedRects, setPinnedRects] = useState<DOMRect[]>([]);
  const [pinnedRange, setPinnedRange] = useState<Range | null>(null);
  const [inspectMode, setInspectMode] = useState(false);
  const [queryInput, setQueryInput] = useState("");
  const [storeOpen, setStoreOpen] = useState(false);
  const [storeNotice, setStoreNotice] = useState("");
  const [quotaErrorBanner, setQuotaErrorBanner] = useState("");
  const consumingRef = useRef(false);

  const dragRef = useRef<DragState | null>(null);
  const liveHitRef = useRef<DetectedTermHit | null>(null);
  const lastHitKeyRef = useRef("");
  const knownTermsRef = useRef(knownTerms);
  knownTermsRef.current = knownTerms;
  const contextRef = useRef(context);
  contextRef.current = context;

  const isSheetOpen = Boolean(activeTerm || loading || activeEntry || error);
  const supportsCssHighlights =
    typeof CSS !== "undefined" &&
    "highlights" in CSS &&
    typeof (globalThis as { Highlight?: unknown }).Highlight === "function";

  useEffect(() => {
    setQueryInput(activeEntry?.term || activeTerm || "");
  }, [activeEntry?.term, activeTerm]);

  useEffect(() => {
    if (!enabled) {
      setDragState(null);
      dragRef.current = null;
      setLiveHit(null);
      liveHitRef.current = null;
      lastHitKeyRef.current = "";
      setPinnedRects([]);
      setPinnedRange(null);
      setInspectMode(false);
      setStoreOpen(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!isSheetOpen && !inspectMode) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (isSheetOpen) {
          closeGlossary();
          setPinnedRects([]);
          setPinnedRange(null);
        } else if (inspectMode) {
          setInspectMode(false);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeGlossary, inspectMode, isSheetOpen]);

  useBackAction(100, isSheetOpen || inspectMode, () => {
    if (isSheetOpen) {
      closeGlossary();
      setPinnedRects([]);
      setPinnedRange(null);
      return true;
    }
    if (inspectMode) {
      setInspectMode(false);
      return true;
    }
    return false;
  });

  useEffect(() => {
    if (pinnedRects.length === 0 && !pinnedRange) return;
    function clearPins() {
      setPinnedRects([]);
      setPinnedRange(null);
    }
    window.addEventListener("scroll", clearPins, true);
    window.addEventListener("resize", clearPins);
    return () => {
      window.removeEventListener("scroll", clearPins, true);
      window.removeEventListener("resize", clearPins);
    };
  }, [pinnedRange, pinnedRects.length]);

  const activeHighlightRange = dragState?.dragging ? (liveHit?.range ?? null) : pinnedRange;

  useEffect(() => {
    const cssWithHighlights =
      typeof CSS !== "undefined"
        ? (CSS as typeof CSS & { highlights?: Map<string, unknown> })
        : undefined;
    const HighlightCtor = (globalThis as { Highlight?: new (...ranges: Range[]) => unknown })
      .Highlight;
    if (!cssWithHighlights?.highlights || !HighlightCtor) return;

    if (activeHighlightRange) {
      cssWithHighlights.highlights.set("glossary-match", new HighlightCtor(activeHighlightRange));
    } else {
      cssWithHighlights.highlights.delete("glossary-match");
    }

    return () => {
      cssWithHighlights.highlights?.delete("glossary-match");
    };
  }, [activeHighlightRange]);

  const lookupWithQuota = useCallback(
    async (
      rawTerm: string,
      lookupContext?: string,
      options?: { pushHistory?: boolean; pin?: DetectedTermHit },
    ) => {
      const cleaned = rawTerm.trim();
      if (!cleaned) return;
      if (consumingRef.current) return;

      setQuotaErrorBanner("");

      if (accessToken) {
        consumingRef.current = true;
        const result = await consumeQuota({
          amount: 1,
          reason: "glossary_lookup",
          meta: { term: cleaned },
        });
        consumingRef.current = false;

        if (!result.ok) {
          if (result.insufficient) {
            setPinnedRects([]);
            setPinnedRange(null);
            setInspectMode(false);
            setStoreNotice("돋보기 잔여 횟수가 부족합니다. 충전 후 이용해 주세요.");
            setStoreOpen(true);
            return;
          }
          setQuotaErrorBanner(result.error);
          return;
        }
      }

      if (options?.pin) {
        setPinnedRects(options.pin.rects);
        setPinnedRange(options.pin.range);
      } else {
        setPinnedRects([]);
        setPinnedRange(null);
      }
      await lookupTerm(cleaned, lookupContext, options?.pushHistory ? { pushHistory: true } : undefined);
    },
    [accessToken, consumeQuota, lookupTerm],
  );

  // Tap-to-inspect mode: capture clicks on quiz text so tapping an option doesn't accidentally answer.
  useEffect(() => {
    if (!inspectMode || !enabled) return;

    function handleCaptureClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest(".glossary-loupe-dock") ||
        target.closest(".glossary-sheet-backdrop")
      ) {
        return;
      }

      const hit = detectTermAtPoint(event.clientX, event.clientY, knownTermsRef.current);
      if (hit) {
        event.preventDefault();
        event.stopPropagation();
        setInspectMode(false);
        void lookupWithQuota(hit.term, contextRef.current, { pin: hit });
        return;
      }

      if (target.closest(".quiz-stack")) {
        event.preventDefault();
        event.stopPropagation();
      }
      setInspectMode(false);
    }

    window.addEventListener("click", handleCaptureClick, true);
    return () => window.removeEventListener("click", handleCaptureClick, true);
  }, [enabled, inspectMode, lookupWithQuota]);

  const isPointerTracking = Boolean(dragState);

  useEffect(() => {
    if (!isPointerTracking) return;

    function computeLensPoint(clientX: number, clientY: number, pointerType: string) {
      const offsetY = pointerType === "touch" ? TOUCH_LENS_OFFSET_Y : 0;
      return {
        lensX: Math.min(Math.max(24, clientX), window.innerWidth - 24),
        lensY: Math.min(Math.max(24, clientY - offsetY), window.innerHeight - 24),
      };
    }

    function handlePointerMove(event: PointerEvent) {
      const current = dragRef.current;
      if (!current || event.pointerId !== current.pointerId) return;

      const dist = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
      const isDragging = current.dragging || dist >= DRAG_THRESHOLD_PX;
      const { lensX, lensY } = computeLensPoint(event.clientX, event.clientY, current.pointerType);

      const next: DragState = {
        ...current,
        pointerX: event.clientX,
        pointerY: event.clientY,
        lensX,
        lensY,
        dragging: isDragging,
      };
      dragRef.current = next;
      setDragState(next);

      if (isDragging) {
        const hit = detectTermAtPoint(lensX, lensY, knownTermsRef.current);
        liveHitRef.current = hit;
        setLiveHit(hit);

        const nextHitKey = hit
          ? `${hit.term}:${Math.round(hit.rects[0]?.left ?? 0)}:${Math.round(hit.rects[0]?.top ?? 0)}`
          : "";
        if (hit && nextHitKey !== lastHitKeyRef.current && current.pointerType === "touch") {
          try {
            navigator.vibrate?.(10);
          } catch {
            // Vibration is optional tactile feedback.
          }
        }
        lastHitKeyRef.current = nextHitKey;
      }
    }

    function handlePointerEnd(event: PointerEvent) {
      const current = dragRef.current;
      if (!current || event.pointerId !== current.pointerId) return;

      dragRef.current = null;
      setDragState(null);
      lastHitKeyRef.current = "";

      const hit = liveHitRef.current;
      liveHitRef.current = null;
      setLiveHit(null);

      if (!current.dragging) {
        setInspectMode((prev) => !prev);
        return;
      }

      setInspectMode(false);
      if (hit?.term) {
        void lookupWithQuota(hit.term, contextRef.current, { pin: hit });
      }
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
    };
  }, [isPointerTracking, lookupWithQuota]);

  function handleFabPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!enabled) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    onIdleHintDismiss?.();

    if (!isLoupeAvailable && accessToken) {
      setStoreNotice("돋보기 잔여 횟수가 부족합니다. 충전 후 이용해 주세요.");
      setStoreOpen(true);
      return;
    }

    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Fallback to window pointer listeners if capture is unsupported.
    }

    const offsetY = event.pointerType === "touch" ? TOUCH_LENS_OFFSET_Y : 0;
    const initial: DragState = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      pointerX: event.clientX,
      pointerY: event.clientY,
      lensX: event.clientX,
      lensY: Math.max(24, event.clientY - offsetY),
      dragging: false,
    };
    dragRef.current = initial;
    liveHitRef.current = null;
    lastHitKeyRef.current = "";
    setDragState(initial);
    setLiveHit(null);
  }

  function handleDismissSheet() {
    closeGlossary();
    setPinnedRects([]);
    setPinnedRange(null);
  }

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = queryInput.trim();
    if (!cleaned) return;
    void lookupWithQuota(cleaned, context);
  }

  if (!enabled) return null;

  const isLoupeAvailable =
    !accessToken ||
    Boolean(
      quota?.unlimited ||
        quota?.isSubscribed ||
        (quota?.remaining !== null && quota?.remaining !== undefined && quota.remaining > 0),
    );

  const quotaChipLabel =
    quota?.unlimited || quota?.isSubscribed
      ? "∞"
      : quota?.remaining !== null && quota?.remaining !== undefined
        ? String(quota.remaining)
        : null;

  const activeHighlightRects = dragState?.dragging ? (liveHit?.rects ?? []) : pinnedRects;

  return createPortal(
    <>
      {activeHighlightRects.length > 0 && (
        <div className="glossary-highlight-layer" aria-hidden="true">
          {activeHighlightRects.map((rect, index) => (
            <span
              key={`${rect.left}-${rect.top}-${index}`}
              className={[
                "glossary-word-highlight",
                dragState?.dragging ? "is-live" : "is-pinned",
                supportsCssHighlights ? "has-text-highlight" : "",
              ].filter(Boolean).join(" ")}
              style={{
                transform: `translate3d(${rect.left - 3}px, ${rect.top - 1}px, 0)`,
                width: `${rect.width + 6}px`,
                height: `${rect.height + 2}px`,
              }}
            />
          ))}
        </div>
      )}

      {dragState?.dragging && (
        <div
          className="glossary-lens-layer"
          aria-hidden="true"
          style={{
            transform: `translate3d(${dragState.lensX}px, ${dragState.lensY}px, 0)`,
          }}
        >
          <div className={`glossary-lens-badge${liveHit ? " is-hit" : ""}`}>
            <Search size={12} strokeWidth={2.5} />
            <span className="glossary-lens-term">{liveHit ? liveHit.term : "용어 위로 이동"}</span>
            {liveHit && (
              <span className="glossary-lens-ready">
                {dragState.pointerType === "touch" ? "떼면 조회" : "놓으면 조회"}
              </span>
            )}
          </div>
          <div className={`glossary-lens-glass${liveHit ? " is-hit" : ""}`}>
            <span className="glossary-lens-crosshair" />
          </div>
          {dragState.pointerType === "touch" && (
            <span
              className="glossary-lens-stem"
              style={{
                height: `${Math.max(12, dragState.pointerY - dragState.lensY - 28)}px`,
              }}
            />
          )}
        </div>
      )}

      {!dragState?.dragging && (
        <div className="glossary-loupe-dock">
          {inspectMode && (
            <div className="glossary-inspect-hint" role="status">
              <span>모르는 용어를 눌러주세요</span>
              <button
                type="button"
                className="glossary-inspect-cancel"
                onClick={() => setInspectMode(false)}
              >
                취소
              </button>
            </div>
          )}
          <div className={`glossary-loupe-fab-wrap${idleHint && !inspectMode && !isSheetOpen && !storeOpen ? " is-idle-hint" : ""}`}>
            {idleHint && !inspectMode && !isSheetOpen && !storeOpen && (
              <div className="glossary-loupe-directions" aria-hidden="true">
                <span className="glossary-dir-arrow is-up">
                  <ChevronUp size={13} strokeWidth={2.8} />
                </span>
                <span className="glossary-dir-arrow is-down">
                  <ChevronDown size={13} strokeWidth={2.8} />
                </span>
                <span className="glossary-dir-arrow is-left">
                  <ChevronLeft size={13} strokeWidth={2.8} />
                </span>
                <span className="glossary-dir-arrow is-right">
                  <ChevronRight size={13} strokeWidth={2.8} />
                </span>
              </div>
            )}
            <button
              type="button"
              className={`glossary-loupe-fab${inspectMode ? " is-active" : ""}${isLoupeAvailable ? " is-available" : " is-exhausted"}${idleHint && !inspectMode && !isSheetOpen && !storeOpen ? " is-idle-hint" : ""}`}
              onPointerDown={handleFabPointerDown}
              title={
                isLoupeAvailable
                  ? "끌어서 용어 위에 놓거나 화면 어느 곳이든 드래그하여 조회"
                  : "돋보기 잔여 횟수 소진됨 (탭하여 충전)"
              }
              aria-label={
                inspectMode
                  ? "용어 돋보기 선택 취소"
                  : isLoupeAvailable
                    ? "용어 사전 돋보기 (이용 가능)"
                    : "용어 사전 돋보기 (소진됨 · 충전 필요)"
              }
              aria-pressed={inspectMode}
            >
              <MagnifierStatusIcon
                available={isLoupeAvailable}
                size={22}
              />
            </button>
          </div>
        </div>
      )}

      {quotaErrorBanner && (
        <div className="glossary-quota-toast" role="alert">
          <span>{quotaErrorBanner}</span>
          <button type="button" onClick={() => setQuotaErrorBanner("")} aria-label="닫기">
            <X size={13} />
          </button>
        </div>
      )}

      {isSheetOpen && (
        <div
          className="glossary-sheet-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) handleDismissSheet();
          }}
        >
          <section
            className="glossary-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`${activeEntry?.term || activeTerm || "용어"} 사전`}
          >
            <div className="glossary-sheet-header">
              <div className="glossary-sheet-title-wrap">
                {canGoBack && (
                  <button
                    type="button"
                    className="glossary-icon-btn"
                    onClick={() => goBack(context)}
                    aria-label="이전 용어"
                    title="이전 용어"
                  >
                    <ArrowLeft size={16} />
                  </button>
                )}
                <div className="glossary-sheet-heading">
                  <div className="glossary-sheet-title-row">
                    <h3>{activeEntry?.term || activeTerm}</h3>
                  </div>
                  <div className="glossary-sheet-meta">
                    <span>{activeEntry?.category || "경매 용어 사전"}</span>
                    {quotaChipLabel !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {quota?.isSubscribed
                            ? quota.willCancelAtExpiry
                              ? "해지 예정 · 무제한"
                              : "구독 무제한"
                            : `잔여 ${quota?.unlimited ? "무제한" : `${quotaChipLabel}회`}`}
                        </span>
                      </>
                    )}
                    {!loading && activeEntry && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {activeMeta.generated ? "AI 정리 후 저장됨" : "사전 등록 용어"}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="magnifier-store-header-actions">
                <button
                  type="button"
                  className="icon-close-btn"
                  onClick={handleDismissSheet}
                  aria-label="닫기"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <form className="glossary-search-form" onSubmit={handleSearchSubmit}>
              <input
                type="text"
                value={queryInput}
                onChange={(event) => setQueryInput(event.target.value)}
                placeholder="다른 용어 직접 입력 (예: 말소기준권리)"
                aria-label="용어 직접 검색"
              />
              <button type="submit" className="glossary-search-btn" disabled={loading || !queryInput.trim()}>
                조회
              </button>
            </form>

            <div className="glossary-sheet-body">
              {loading && !activeEntry ? (
                <div className="glossary-loading-box">
                  <LoaderCircle className="spin" size={20} aria-hidden="true" />
                  <div className="glossary-loading-copy">
                    <strong>용어 설명을 찾고 있습니다...</strong>
                    <span>사전에 없는 용어는 AI가 정리해 저장한 뒤 보여드립니다.</span>
                  </div>
                </div>
              ) : error && !activeEntry ? (
                <div className="glossary-error-box" role="alert">
                  <p>{error}</p>
                  <button
                    type="button"
                    className="glossary-retry-btn"
                    onClick={() => void lookupTerm(activeTerm, context)}
                  >
                    다시 시도
                  </button>
                </div>
              ) : activeEntry ? (
                <div className="glossary-entry-content">
                  {loading && (
                    <div className="glossary-refreshing-note">
                      <LoaderCircle className="spin" size={13} aria-hidden="true" />
                      <span>최신 용어 정보를 확인하고 있습니다...</span>
                    </div>
                  )}

                  {activeEntry.summary && (
                    <p className="glossary-summary-lead">{activeEntry.summary}</p>
                  )}

                  {activeEntry.easyExplanation && (
                    <div className="glossary-easy-box">
                      <div className="glossary-section-label">
                        <Info size={13} aria-hidden="true" />
                        <span>쉽게 이해하기</span>
                      </div>
                      <p>{activeEntry.easyExplanation}</p>
                    </div>
                  )}

                  {activeEntry.meaning && (
                    <div className="glossary-detail-block">
                      <div className="glossary-section-label">
                        <BookOpen size={13} aria-hidden="true" />
                        <span>사전적 의미</span>
                      </div>
                      <p>{activeEntry.meaning}</p>
                    </div>
                  )}

                  {activeEntry.auctionPoint && (
                    <div className="glossary-detail-block">
                      <div className="glossary-section-label">
                        <Lightbulb size={13} aria-hidden="true" />
                        <span>경매 실전 포인트</span>
                      </div>
                      <p>{activeEntry.auctionPoint}</p>
                    </div>
                  )}

                  {activeEntry.example && (
                    <div className="glossary-detail-block">
                      <div className="glossary-section-label">
                        <span>예시</span>
                      </div>
                      <p>{activeEntry.example}</p>
                    </div>
                  )}

                  {Array.isArray(activeEntry.relatedTerms) && activeEntry.relatedTerms.length > 0 && (
                    <div className="glossary-related-block">
                      <div className="glossary-section-label">
                        <span>관련 용어</span>
                      </div>
                      <div className="glossary-related-list">
                        {activeEntry.relatedTerms.map((related) => (
                          <button
                            key={related}
                            type="button"
                            className="glossary-related-btn"
                            onClick={() =>
                              void lookupWithQuota(related, context, { pushHistory: true })
                            }
                          >
                            {related}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </section>
        </div>
      )}
      <MagnifierPurchaseSheet
        open={storeOpen}
        initialSku="quiz_magnifier"
        onClose={() => {
          setStoreOpen(false);
          setStoreNotice("");
        }}
        accessToken={accessToken}
        quota={quota}
        quotaLoading={quotaLoading}
        noticeMessage={storeNotice}
        onRefreshQuota={refreshQuota}
        onGrantQuota={grantQuota}
      />
    </>,
    document.body,
  );
}
