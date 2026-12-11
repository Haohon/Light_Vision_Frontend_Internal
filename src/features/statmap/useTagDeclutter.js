import { useEffect } from 'react';

/*
 * Area tags that would sit on top of one another on the Analytic map (user,
 * 4 Dec 2026: names with counts, the modern map design): the picked area's tag
 * always stays, then the bigger count. A tag that would cover a kept one first
 * drops its name and keeps its count bubble; only if the bubble too would
 * cover one does it hide, until the map gives it room. Checked on every move,
 * as the map's own labels are.
 */
const GAP = 4;
const overlaps = (box, other) =>
  box.left < other.right + GAP &&
  box.right + GAP > other.left &&
  box.top < other.bottom + GAP &&
  box.bottom + GAP > other.top;

/**
 * Boxes ({ id, priority, left, top, right, bottom, bubble? }) -> Map of id to
 * 'full' | 'bubble' | 'hidden'. `bubble` is the count bubble's own box.
 */
export function declutterTags(boxes = []) {
  const kept = [];
  const shown = new Map();
  const order = [...boxes].sort((a, b) => b.priority - a.priority);
  for (const box of order) {
    if (!kept.some((other) => overlaps(box, other))) {
      kept.push(box);
      shown.set(box.id, 'full');
    } else if (box.bubble && !kept.some((other) => overlaps(box.bubble, other))) {
      kept.push(box.bubble);
      shown.set(box.id, 'bubble');
    } else {
      shown.set(box.id, 'hidden');
    }
  }
  return shown;
}

const boxOf = (node) => {
  const rect = node.getBoundingClientRect();
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
};

/** Declutters the map's `[data-area-tag]` tags; `version` changes with the tags. */
export default function useTagDeclutter(mapRef, mapReady, version) {
  useEffect(() => {
    const map = mapRef.current?.getMap?.() || mapRef.current;
    if (!map?.on || !mapReady) return undefined;
    let frame = 0;
    const run = () => {
      frame = 0;
      const nodes = [...(map.getContainer?.()?.querySelectorAll('[data-area-tag]') || [])];
      const shown = declutterTags(
        nodes.map((node) => {
          const bubble = node.querySelector('[data-tag-bubble]');
          return {
            id: node,
            priority: Number(node.dataset.priority || 0),
            ...boxOf(node),
            bubble: bubble ? boxOf(bubble) : null,
          };
        }),
      );
      nodes.forEach((node) => {
        const state = shown.get(node);
        node.style.visibility = state === 'hidden' ? 'hidden' : '';
        const name = node.querySelector('[data-tag-name]');
        // Hidden, not removed: the bubble keeps its place.
        if (name) name.style.visibility = state === 'full' ? '' : 'hidden';
      });
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(run);
    };
    map.on('move', schedule);
    map.on('resize', schedule);
    schedule();
    return () => {
      map.off('move', schedule);
      map.off('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [mapRef, mapReady, version]);
}
