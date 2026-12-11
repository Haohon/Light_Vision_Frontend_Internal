import { useLayoutEffect } from 'react';

/*
|--------------------------------------------------------------------------
| Mapbox control clearance
|--------------------------------------------------------------------------
| The side panels dock against the bottom of the window, so Mapbox's corner
| controls (zoom buttons and logo on the left, the map credit on the right)
| sit beside them instead (App.css, .map-docked-panels). Between the panels
| is where the bottom bars live: the Historical timeline rail and the lantern
| and incident details drawers. Whichever bar is open would cover the controls
| next to it, so this lifts each side's controls to just above any open bar
| that overlaps it, and lets them drop back when the bar goes.
|
| A bar marks itself with data-map-bottom-bar="open". Positions are read from
| offsetTop/offsetLeft, which ignore transforms, so a drawer still sliding in
| is measured where it will come to rest.
|--------------------------------------------------------------------------
*/

/**
 * How far to lift each side's controls, in px from the bottom of the map.
 *
 * @param {object} input
 * @param {number} input.mapHeight
 * @param {Array<{left:number, top:number, width:number}>} input.bars  Open bars, in map px.
 * @param {{start:number, end:number}} input.leftControls   Horizontal span, map px.
 * @param {{start:number, end:number}} input.rightControls
 */
export function controlLift({ mapHeight, bars, leftControls, rightControls }) {
  let left = 0;
  let right = 0;
  for (const bar of bars) {
    const lift = Math.max(0, Math.round(mapHeight - bar.top));
    const barEnd = bar.left + bar.width;
    if (bar.left < leftControls.end && barEnd > leftControls.start) left = Math.max(left, lift);
    if (bar.left < rightControls.end && barEnd > rightControls.start) {
      right = Math.max(right, lift);
    }
  }
  return { left, right };
}

// Used until Mapbox has added its controls: the logo with its margin, and the
// "© Mapbox © OpenStreetMap Improve this map" credit.
const LEFT_CONTROLS_WIDTH = 100;
const RIGHT_CONTROLS_WIDTH = 280;

const offsetWithin = (element, ancestor) => {
  let top = 0;
  let left = 0;
  let node = element;
  while (node && node !== ancestor) {
    top += node.offsetTop;
    left += node.offsetLeft;
    node = node.offsetParent;
  }
  return node === ancestor ? { top, left } : null;
};

/**
 * @param {React.RefObject<HTMLElement>} shellRef  The map shell; bars are its direct children.
 * @param {number} leftDock   Where the left controls start (the left panel's width, or 0).
 * @param {number} rightDock  Where the right controls end, measured from the right edge.
 */
export default function useMapControlClearance(shellRef, leftDock, rightDock) {
  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell || typeof ResizeObserver === 'undefined') return undefined;

    let frame = 0;
    // A bar's height follows its content (a drawer changing tab), so each one
    // is watched while it is mounted. observe() reports once on its own, so
    // only bars not yet watched are added.
    const watched = new Set();
    const resizeObserver = new ResizeObserver(() => schedule());
    const measure = () => {
      frame = 0;
      const leftControl = shell.querySelector('.mapboxgl-ctrl-bottom-left');
      const rightControl = shell.querySelector('.mapboxgl-ctrl-bottom-right');
      const width = shell.clientWidth;
      const current = new Set(shell.querySelectorAll('[data-map-bottom-bar]'));
      for (const bar of watched) {
        if (current.has(bar)) continue;
        resizeObserver.unobserve(bar);
        watched.delete(bar);
      }
      const bars = [];
      for (const bar of current) {
        if (!watched.has(bar)) {
          resizeObserver.observe(bar);
          watched.add(bar);
        }
        if (bar.getAttribute('data-map-bottom-bar') !== 'open') continue;
        const position = offsetWithin(bar, shell);
        if (position && bar.offsetHeight > 0) bars.push({ ...position, width: bar.offsetWidth });
      }
      const lift = controlLift({
        mapHeight: shell.clientHeight,
        bars,
        leftControls: {
          start: leftDock,
          end: leftDock + (leftControl?.offsetWidth || LEFT_CONTROLS_WIDTH),
        },
        rightControls: {
          start: width - rightDock - (rightControl?.offsetWidth || RIGHT_CONTROLS_WIDTH),
          end: width - rightDock,
        },
      });
      shell.style.setProperty('--map-dock-bottom-left', `${lift.left}px`);
      shell.style.setProperty('--map-dock-bottom-right', `${lift.right}px`);
    };
    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(measure);
    }

    // Bars mount and unmount as direct children of the shell (a drawer opens,
    // Historical brings its rail), and a drawer flips its own open marker.
    // Neither observer watches anything else, so map redraws never reach them.
    const childObserver = new MutationObserver(schedule);
    childObserver.observe(shell, { childList: true });
    const markerObserver = new MutationObserver(schedule);
    markerObserver.observe(shell, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-map-bottom-bar'],
    });
    schedule();

    return () => {
      childObserver.disconnect();
      markerObserver.disconnect();
      resizeObserver.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [leftDock, rightDock, shellRef]);
}
