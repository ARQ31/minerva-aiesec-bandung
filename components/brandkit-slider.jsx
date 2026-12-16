"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { CaretRight } from "@phosphor-icons/react/dist/ssr/CaretRight";

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches)
  );
}

export function SliderNavControls({
  current,
  total,
  canPrev,
  canNext,
  onPrev,
  onNext,
  prevLabel,
  nextLabel,
  prevRef,
  nextRef,
}) {
  return (
    <div className="bk-slider-nav">
      <span className="bk-slider-counter">
        {current} / {total}
      </span>
      <div className="bk-slider-arrows">
        <button
          ref={prevRef}
          type="button"
          className="bk-slider-arrow"
          onClick={onPrev}
          disabled={!canPrev}
          aria-label={prevLabel}
          title={prevLabel}
        >
          <CaretLeft size={15} weight="bold" aria-hidden="true" />
        </button>
        <button
          ref={nextRef}
          type="button"
          className="bk-slider-arrow"
          onClick={onNext}
          disabled={!canNext}
          aria-label={nextLabel}
          title={nextLabel}
        >
          <CaretRight size={15} weight="bold" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * Multi-panel horizontal scroll-snap slider controlled by top category tabs
 * and Prev/Next steppers, collapsing inactive panel height at rest so shorter
 * panels do not inherit empty whitespace from taller panels.
 */
export function BrandKitDeckSlider({
  slides = [],
  ariaLabel = "Content sections",
  className = "",
  prevLabel = "Previous slide",
  nextLabel = "Next slide",
  activeIndex,
  onSlideChange,
  hideTabs = false,
  barLeft = null,
  showDots = false,
  dotsAriaLabel = "Slides navigation",
}) {
  const sliderId = useId();
  const total = slides.length;
  const isControlled = typeof activeIndex === "number";

  const [internalIdx, setInternalIdx] = useState(0);
  const activeIdx = isControlled ? activeIndex : internalIdx;
  const [isSliding, setIsSliding] = useState(false);
  const [trackHeight, setTrackHeight] = useState(null);
  const [announcement, setAnnouncement] = useState("");

  const trackRef = useRef(null);
  const slideRefs = useRef([]);
  const tabRefs = useRef([]);
  const prevBtnRef = useRef(null);
  const nextBtnRef = useRef(null);
  const pendingIdxRef = useRef(null);
  const settleTimerRef = useRef(null);
  const rafRef = useRef(0);

  const safeActiveIdx = total > 0 ? Math.max(0, Math.min(activeIdx, total - 1)) : 0;
  const prevControlledIdxRef = useRef(safeActiveIdx);

  const clearTimers = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  const settleAtIndex = useCallback((idx) => {
    pendingIdxRef.current = null;
    setIsSliding(false);
    setTrackHeight(null);
    if (typeof idx === "number" && slides[idx]) {
      setAnnouncement(`${slides[idx].label || `Slide ${idx + 1}`}, slide ${idx + 1} of ${total}`);
    }
  }, [slides, total]);

  const computeNearestSlide = useCallback(() => {
    const track = trackRef.current;
    if (!track) return 0;
    const trackRect = track.getBoundingClientRect();
    const center = trackRect.left + trackRect.width / 2;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < total; i++) {
      const el = slideRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const dist = Math.abs(rect.left + rect.width / 2 - center);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [total]);

  const goToSlide = useCallback(
    (targetIdx, { fromControl = null, focusTab = false } = {}) => {
      if (total <= 1) return;
      const clamped = Math.max(0, Math.min(total - 1, targetIdx));
      const track = trackRef.current;
      const currentEl = slideRefs.current[safeActiveIdx];
      const nextEl = slideRefs.current[clamped];

      clearTimers();

      if (focusTab) {
        tabRefs.current[clamped]?.focus();
      } else if (fromControl === "prev" && clamped === 0) {
        requestAnimationFrame(() => nextBtnRef.current?.focus());
      } else if (fromControl === "next" && clamped === total - 1) {
        requestAnimationFrame(() => prevBtnRef.current?.focus());
      }

      if (!track || !nextEl || prefersReducedMotion()) {
        pendingIdxRef.current = null;
        if (!isControlled) setInternalIdx(clamped);
        prevControlledIdxRef.current = clamped;
        onSlideChange?.(clamped);
        setIsSliding(false);
        setTrackHeight(null);
        if (track && nextEl) {
          const offset = nextEl.offsetLeft - track.offsetLeft;
          track.scrollTo({ left: offset, behavior: "auto" });
        }
        if (slides[clamped]) {
          setAnnouncement(`${slides[clamped].label || `Slide ${clamped + 1}`}, slide ${clamped + 1} of ${total}`);
        }
        return;
      }

      const fromH = currentEl ? currentEl.scrollHeight : track.clientHeight;
      pendingIdxRef.current = clamped;
      setTrackHeight(fromH || null);
      setIsSliding(true);
      if (!isControlled) setInternalIdx(clamped);
      prevControlledIdxRef.current = clamped;
      onSlideChange?.(clamped);

      requestAnimationFrame(() => {
        const targetH = nextEl.scrollHeight;
        if (targetH > 0) setTrackHeight(targetH);
        const trackRect = track.getBoundingClientRect();
        const slideRect = nextEl.getBoundingClientRect();
        const left = track.scrollLeft + (slideRect.left - trackRect.left);
        track.scrollTo({ left, behavior: "smooth" });
      });

      settleTimerRef.current = setTimeout(() => {
        settleAtIndex(clamped);
      }, 420);
    },
    [clearTimers, isControlled, onSlideChange, safeActiveIdx, settleAtIndex, slides, total]
  );

  useEffect(() => {
    if (!isControlled) return;
    if (prevControlledIdxRef.current === safeActiveIdx) return;
    prevControlledIdxRef.current = safeActiveIdx;
    const track = trackRef.current;
    const nextEl = slideRefs.current[safeActiveIdx];
    if (!track || !nextEl) return;
    if (prefersReducedMotion()) {
      const offset = nextEl.offsetLeft - track.offsetLeft;
      track.scrollTo({ left: offset, behavior: "auto" });
      return;
    }
    const trackRect = track.getBoundingClientRect();
    const slideRect = nextEl.getBoundingClientRect();
    const left = track.scrollLeft + (slideRect.left - trackRect.left);
    pendingIdxRef.current = safeActiveIdx;
    setIsSliding(true);
    track.scrollTo({ left, behavior: "smooth" });
    clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      settleAtIndex(safeActiveIdx);
    }, 420);
  }, [isControlled, safeActiveIdx, settleAtIndex]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || total <= 1) return undefined;

    const finalize = () => {
      if (pendingIdxRef.current !== null) return;
      const nearest = computeNearestSlide();
      if (!isControlled) {
        setInternalIdx((prev) => (prev === nearest ? prev : nearest));
      } else if (nearest !== prevControlledIdxRef.current) {
        prevControlledIdxRef.current = nearest;
        onSlideChange?.(nearest);
      }
      settleAtIndex(nearest);
    };

    const onScroll = () => {
      if (pendingIdxRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = setTimeout(() => {
          settleAtIndex(pendingIdxRef.current);
        }, 160);
        return;
      }
      if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = 0;
          const nearest = computeNearestSlide();
          if (!isControlled) {
            setInternalIdx((prev) => (prev === nearest ? prev : nearest));
          } else if (nearest !== prevControlledIdxRef.current) {
            prevControlledIdxRef.current = nearest;
            onSlideChange?.(nearest);
          }
        });
      }
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = setTimeout(finalize, 160);
    };

    track.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      track.removeEventListener("scroll", onScroll);
      clearTimers();
    };
  }, [clearTimers, computeNearestSlide, isControlled, onSlideChange, settleAtIndex, total]);

  const handleTabKeyDown = (e, idx) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goToSlide((idx + 1) % total, { focusTab: true });
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goToSlide((idx - 1 + total) % total, { focusTab: true });
    } else if (e.key === "Home") {
      e.preventDefault();
      goToSlide(0, { focusTab: true });
    } else if (e.key === "End") {
      e.preventDefault();
      goToSlide(total - 1, { focusTab: true });
    }
  };

  if (total === 0) return null;

  return (
    <div className={`bk-deck-slider ${className}`.trim()} aria-roledescription="carousel" aria-label={ariaLabel}>
      <div className="bk-slider-bar">
        {!hideTabs ? (
          <div className="bk-slider-tabs" role="tablist" aria-label={ariaLabel}>
            {slides.map((slide, idx) => {
              const isSelected = idx === safeActiveIdx;
              return (
                <button
                  key={slide.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`${sliderId}-tab-${slide.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`${sliderId}-panel-${slide.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  className={`bk-slider-tab${isSelected ? " is-active" : ""}`}
                  onClick={() => goToSlide(idx)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  <span>{slide.label}</span>
                  {slide.count !== undefined && (
                    <span className="bk-slider-tab-count">{slide.count}</span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          barLeft && <div className="bk-slider-bar-left">{barLeft}</div>
        )}

        {total > 1 && (
          <SliderNavControls
            current={safeActiveIdx + 1}
            total={total}
            canPrev={safeActiveIdx > 0}
            canNext={safeActiveIdx < total - 1}
            onPrev={() => goToSlide(safeActiveIdx - 1, { fromControl: "prev" })}
            onNext={() => goToSlide(safeActiveIdx + 1, { fromControl: "next" })}
            prevLabel={prevLabel}
            nextLabel={nextLabel}
            prevRef={prevBtnRef}
            nextRef={nextBtnRef}
          />
        )}
      </div>

      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>

      <div
        ref={trackRef}
        className={`bk-slider-track${isSliding ? " is-sliding" : ""}`}
        style={trackHeight ? { height: `${trackHeight}px` } : undefined}
        onTouchStart={() => {
          if (total > 1) setIsSliding(true);
        }}
      >
        {slides.map((slide, idx) => {
          const isActive = idx === safeActiveIdx;
          return (
            <div
              key={slide.id}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              id={`${sliderId}-panel-${slide.id}`}
              role={hideTabs ? "group" : "tabpanel"}
              aria-labelledby={hideTabs ? undefined : `${sliderId}-tab-${slide.id}`}
              aria-roledescription={hideTabs ? "slide" : undefined}
              aria-label={hideTabs ? slide.label || `Slide ${idx + 1} of ${total}` : undefined}
              aria-hidden={!isActive && !isSliding ? true : undefined}
              className={`bk-slider-slide${isActive ? " is-active" : ""}`}
            >
              {slide.render()}
            </div>
          );
        })}
      </div>

      {showDots && total > 1 && (
        <div className="bk-carousel-dots" aria-label={dotsAriaLabel}>
          {slides.map((slide, idx) => (
            <button
              key={slide.id || idx}
              type="button"
              className={`bk-carousel-dot${idx === safeActiveIdx ? " is-active" : ""}${slide.dotTone ? ` is-${slide.dotTone}` : ""}`}
              onClick={() => goToSlide(idx)}
              aria-label={`Go to ${slide.label || `slide ${idx + 1}`} (${idx + 1} of ${total})`}
              aria-current={idx === safeActiveIdx ? "true" : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Horizontal multi-card scroll-snap strip with viewport-aware Prev/Next
 * stepping and compact page dots (renders overflowing arrows/dots only when cards
 * actually overflow the current viewport width).
 */
export function BrandKitCardCarousel({
  items = [],
  renderItem,
  itemKey,
  ariaLabel = "Guideline cards",
  resetKey = "",
  headerLeft = null,
  className = "",
  initialVisibleCount = 3,
  prevLabel,
  nextLabel,
}) {
  const trackRef = useRef(null);
  const rafRef = useRef(0);
  const [navState, setNavState] = useState({
    canScroll: items.length > initialVisibleCount,
    pageIdx: 0,
    pageCount: Math.max(1, Math.ceil(items.length / Math.max(1, initialVisibleCount))),
  });

  const recomputeNav = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    if (maxScroll <= 4) {
      setNavState({ canScroll: false, pageIdx: 0, pageCount: 1 });
      return;
    }
    const stepPx = Math.max(220, Math.round(track.clientWidth * 0.86));
    const pageCount = Math.min(items.length, Math.max(2, Math.ceil(maxScroll / stepPx) + 1));
    const ratio = Math.min(1, Math.max(0, track.scrollLeft / maxScroll));
    let pageIdx = Math.round(ratio * (pageCount - 1));
    if (track.scrollLeft <= 6) pageIdx = 0;
    else if (maxScroll - track.scrollLeft <= 6) pageIdx = pageCount - 1;

    setNavState((prev) =>
      prev.canScroll === true && prev.pageIdx === pageIdx && prev.pageCount === pageCount
        ? prev
        : { canScroll: true, pageIdx, pageCount }
    );
  }, [items.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (track) {
      track.scrollTo({ left: 0, behavior: "auto" });
    }
    const frame = requestAnimationFrame(recomputeNav);
    return () => cancelAnimationFrame(frame);
  }, [resetKey, items.length, recomputeNav]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return undefined;

    const onScroll = () => {
      if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = 0;
          recomputeNav();
        });
      }
    };

    track.addEventListener("scroll", onScroll, { passive: true });
    let observer = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(recomputeNav);
      observer.observe(track);
    }
    window.addEventListener("resize", recomputeNav);

    return () => {
      track.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      window.removeEventListener("resize", recomputeNav);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [recomputeNav]);

  const scrollToPage = useCallback(
    (targetPage) => {
      const track = trackRef.current;
      if (!track || navState.pageCount <= 1) return;
      const clamped = Math.max(0, Math.min(navState.pageCount - 1, targetPage));
      const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
      const targetLeft =
        clamped === navState.pageCount - 1
          ? maxScroll
          : Math.round((clamped / (navState.pageCount - 1)) * maxScroll);
      track.scrollTo({
        left: targetLeft,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    },
    [navState.pageCount]
  );

  const handleKeyDown = (e) => {
    if (e.key === "ArrowLeft" && navState.pageIdx > 0) {
      e.preventDefault();
      scrollToPage(navState.pageIdx - 1);
    } else if (e.key === "ArrowRight" && navState.pageIdx < navState.pageCount - 1) {
      e.preventDefault();
      scrollToPage(navState.pageIdx + 1);
    }
  };

  return (
    <div
      className={`bk-card-carousel ${items.length <= initialVisibleCount ? "is-compact" : ""} ${className}`.trim()}
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
    >
      {(headerLeft || navState.canScroll) && (
        <div className="bk-card-carousel-bar">
          <div className="bk-card-carousel-head">{headerLeft}</div>
          {navState.canScroll && (
            <SliderNavControls
              current={navState.pageIdx + 1}
              total={navState.pageCount}
              canPrev={navState.pageIdx > 0}
              canNext={navState.pageIdx < navState.pageCount - 1}
              onPrev={() => scrollToPage(navState.pageIdx - 1)}
              onNext={() => scrollToPage(navState.pageIdx + 1)}
              prevLabel={prevLabel || `Previous ${ariaLabel}`}
              nextLabel={nextLabel || `Next ${ariaLabel}`}
            />
          )}
        </div>
      )}

      <div ref={trackRef} className="bk-card-strip" tabIndex={0} aria-label={ariaLabel}>
        {items.map((item, idx) => (
          <div key={itemKey ? itemKey(item, idx) : idx} className="bk-card-strip-item">
            {renderItem(item, idx)}
          </div>
        ))}
      </div>

      {navState.canScroll && (
        <div className="bk-carousel-dots" aria-label="Rule slide pages">
          {Array.from({ length: navState.pageCount }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              className={`bk-carousel-dot${idx === navState.pageIdx ? " is-active" : ""}`}
              onClick={() => scrollToPage(idx)}
              aria-label={`Go to page ${idx + 1} of ${navState.pageCount}`}
              aria-current={idx === navState.pageIdx ? "true" : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}
