import React, { useEffect, useRef, useState } from 'react';

interface PinchZoomSurfaceProps {
  children: React.ReactNode;
  className?: string;
  minScale?: number;
  maxScale?: number;
  showIndicator?: boolean;
}

interface TransformState {
  scale: number;
  x: number;
  y: number;
}

function getTouchDistance(t1: Touch, t2: Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

/**
 * Enables direct two-finger pinch-to-zoom directly on PDF / document sheets,
 * single-finger panning while zoomed, double-tap zoom toggle (1x <-> 2x),
 * and laptop trackpad Ctrl/Cmd + Wheel pinch-zoom without rendering any +/- zoom buttons.
 */
export const PinchZoomSurface: React.FC<PinchZoomSurfaceProps> = ({
  children,
  className = '',
  minScale = 1,
  maxScale = 4,
  showIndicator = true,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [transform, setTransform] = useState<TransformState>({ scale: 1, x: 0, y: 0 });
  const transformRef = useRef<TransformState>({ scale: 1, x: 0, y: 0 });

  const gestureRef = useRef<{
    mode: 'none' | 'pinch' | 'pan';
    initialDist: number;
    initialScale: number;
    initialMidX: number;
    initialMidY: number;
    initialPanX: number;
    initialPanY: number;
    panStartX: number;
    panStartY: number;
    lastTapTime: number;
    lastTapX: number;
    lastTapY: number;
  }>({
    mode: 'none',
    initialDist: 0,
    initialScale: 1,
    initialMidX: 0,
    initialMidY: 0,
    initialPanX: 0,
    initialPanY: 0,
    panStartX: 0,
    panStartY: 0,
    lastTapTime: 0,
    lastTapX: 0,
    lastTapY: 0,
  });

  const clampPan = (x: number, y: number, scale: number): { x: number; y: number } => {
    const el = wrapperRef.current;
    if (!el || scale <= 1.01) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const maxX = ((rect.width * scale) - rect.width) / 2;
    const maxY = ((rect.height * scale) - rect.height) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const applyTransform = (next: TransformState) => {
    const clampedScale = Math.max(minScale, Math.min(maxScale, next.scale));
    const clampedPan = clampPan(next.x, next.y, clampedScale);
    const resolved: TransformState =
      clampedScale <= 1.01
        ? { scale: 1, x: 0, y: 0 }
        : { scale: clampedScale, x: clampedPan.x, y: clampedPan.y };
    transformRef.current = resolved;
    setTransform(resolved);
  };

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = getTouchDistance(t1, t2);
        const rect = el.getBoundingClientRect();
        const midX = (t1.clientX + t2.clientX) / 2 - (rect.left + rect.width / 2);
        const midY = (t1.clientY + t2.clientY) / 2 - (rect.top + rect.height / 2);

        gestureRef.current.mode = 'pinch';
        gestureRef.current.initialDist = Math.max(dist, 10);
        gestureRef.current.initialScale = transformRef.current.scale;
        gestureRef.current.initialMidX = midX;
        gestureRef.current.initialMidY = midY;
        gestureRef.current.initialPanX = transformRef.current.x;
        gestureRef.current.initialPanY = transformRef.current.y;
        return;
      }

      if (e.touches.length === 1) {
        const t = e.touches[0];
        const now = Date.now();
        const dxTap = Math.abs(t.clientX - gestureRef.current.lastTapX);
        const dyTap = Math.abs(t.clientY - gestureRef.current.lastTapY);

        // Double tap toggles between 1x and 2x zoom centered around tapped spot
        if (now - gestureRef.current.lastTapTime < 280 && dxTap < 36 && dyTap < 36) {
          if (e.cancelable) e.preventDefault();
          gestureRef.current.lastTapTime = 0;
          if (transformRef.current.scale > 1.05) {
            applyTransform({ scale: 1, x: 0, y: 0 });
          } else {
            const rect = el.getBoundingClientRect();
            const tapOffsetX = t.clientX - (rect.left + rect.width / 2);
            const tapOffsetY = t.clientY - (rect.top + rect.height / 2);
            applyTransform({
              scale: 2,
              x: -tapOffsetX * 0.85,
              y: -tapOffsetY * 0.85,
            });
          }
          gestureRef.current.mode = 'none';
          return;
        }

        gestureRef.current.lastTapTime = now;
        gestureRef.current.lastTapX = t.clientX;
        gestureRef.current.lastTapY = t.clientY;

        if (transformRef.current.scale > 1.02) {
          gestureRef.current.mode = 'pan';
          gestureRef.current.panStartX = t.clientX - transformRef.current.x;
          gestureRef.current.panStartY = t.clientY - transformRef.current.y;
        } else {
          gestureRef.current.mode = 'none';
        }
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (e.cancelable) e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = getTouchDistance(t1, t2);
        const rect = el.getBoundingClientRect();
        const currentMidX = (t1.clientX + t2.clientX) / 2 - (rect.left + rect.width / 2);
        const currentMidY = (t1.clientY + t2.clientY) / 2 - (rect.top + rect.height / 2);

        if (gestureRef.current.mode !== 'pinch') {
          gestureRef.current.mode = 'pinch';
          gestureRef.current.initialDist = Math.max(dist, 10);
          gestureRef.current.initialScale = transformRef.current.scale;
          gestureRef.current.initialMidX = currentMidX;
          gestureRef.current.initialMidY = currentMidY;
          gestureRef.current.initialPanX = transformRef.current.x;
          gestureRef.current.initialPanY = transformRef.current.y;
        }

        const scaleRatio = dist / gestureRef.current.initialDist;
        const nextScale = Math.max(
          minScale,
          Math.min(maxScale, gestureRef.current.initialScale * scaleRatio)
        );
        const zoomFactor = nextScale / gestureRef.current.initialScale;
        const nextX =
          currentMidX -
          (gestureRef.current.initialMidX - gestureRef.current.initialPanX) * zoomFactor;
        const nextY =
          currentMidY -
          (gestureRef.current.initialMidY - gestureRef.current.initialPanY) * zoomFactor;

        applyTransform({ scale: nextScale, x: nextX, y: nextY });
        return;
      }

      if (
        e.touches.length === 1 &&
        gestureRef.current.mode === 'pan' &&
        transformRef.current.scale > 1.02
      ) {
        if (e.cancelable) e.preventDefault();
        const t = e.touches[0];
        applyTransform({
          scale: transformRef.current.scale,
          x: t.clientX - gestureRef.current.panStartX,
          y: t.clientY - gestureRef.current.panStartY,
        });
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 1 && transformRef.current.scale > 1.02) {
        const t = e.touches[0];
        gestureRef.current.mode = 'pan';
        gestureRef.current.panStartX = t.clientX - transformRef.current.x;
        gestureRef.current.panStartY = t.clientY - transformRef.current.y;
        return;
      }
      if (e.touches.length === 0) {
        gestureRef.current.mode = 'none';
        if (transformRef.current.scale < 1.05) {
          applyTransform({ scale: 1, x: 0, y: 0 });
        }
      }
    };

    const handleWheel = (e: WheelEvent) => {
      // Support laptop trackpad pinch-zoom (which fires Ctrl+Wheel) without altering normal scroll
      if (!e.ctrlKey && !e.metaKey) return;
      if (e.cancelable) e.preventDefault();
      const delta = -e.deltaY * 0.01;
      const nextScale = Math.max(minScale, Math.min(maxScale, transformRef.current.scale + delta));
      applyTransform({
        scale: nextScale,
        x: transformRef.current.x,
        y: transformRef.current.y,
      });
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: false });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    el.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('wheel', handleWheel);
    };
  }, [minScale, maxScale]);

  const isZoomed = transform.scale > 1.02;

  return (
    <div
      ref={wrapperRef}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      className={`relative overflow-hidden select-none ${className}`}
      style={{
        touchAction: isZoomed ? 'none' : 'pan-y',
      }}
    >
      {showIndicator && isZoomed && (
        <button
          type="button"
          onClick={() => applyTransform({ scale: 1, x: 0, y: 0 })}
          className="fixed bottom-4 right-4 sm:absolute sm:top-2.5 sm:right-2.5 sm:bottom-auto z-30 px-2.5 py-1 rounded-full bg-black/80 text-white border border-white/20 text-[10px] font-mono font-bold shadow-lg cursor-pointer backdrop-blur-xs"
        >
          {transform.scale.toFixed(1)}x • Tap to reset
        </button>
      )}
      <div
        className="w-full flex flex-col items-center will-change-transform"
        style={{
          transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
          transformOrigin: 'center center',
          transition: gestureRef.current.mode === 'none' ? 'transform 140ms ease-out' : 'none',
        }}
      >
        {children}
      </div>
    </div>
  );
};
