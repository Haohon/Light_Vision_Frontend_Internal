import { useCallback, useEffect, useRef } from 'react';
import { QUICK_RIGHT_CLICK, isQuickRightClick } from './statMapSteps';

/*
 * A quick right click on the map box, told apart from a right-drag (which
 * turns and tilts the map): the same test as the Live map's (useMapPointer).
 * Returns the two handlers for the box around the map.
 */
export default function useQuickRightClick(onQuickRightClick) {
  const gestureRef = useRef(null);
  const stopRef = useRef(null);
  useEffect(() => () => stopRef.current?.(), []);

  const onPointerDown = useCallback((event) => {
    if (event.button !== 2) return;
    stopRef.current?.();
    const gesture = {
      startX: event.clientX,
      startY: event.clientY,
      startedAt: performance.now(),
      moved: false,
    };
    gestureRef.current = gesture;
    const onMove = (move) => {
      if (!(move.buttons & 2)) return;
      const distance = Math.hypot(move.clientX - gesture.startX, move.clientY - gesture.startY);
      if (distance > QUICK_RIGHT_CLICK.maxMovePx) gesture.moved = true;
    };
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      if (stopRef.current === stop) stopRef.current = null;
    };
    stopRef.current = stop;
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', stop, { once: true });
    window.addEventListener('pointercancel', stop, { once: true });
  }, []);

  const onContextMenu = useCallback(
    (event) => {
      event.preventDefault();
      stopRef.current?.();
      const quick = isQuickRightClick(gestureRef.current, performance.now());
      gestureRef.current = null;
      if (quick) onQuickRightClick(event);
    },
    [onQuickRightClick],
  );

  return { onPointerDown, onContextMenu };
}
