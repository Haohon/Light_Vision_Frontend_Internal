/* eslint-disable react/prop-types */
import { memo } from 'react';

/**
 * SVG twins of the canvas marker sprites, so the sidebar, legend and details
 * panel show exactly the glyph the operator sees on the map.
 */
const PATHS = {
  lantern: (
    <>
      <path d="M6 10 8.5 4.5h7L18 10Z" fill="currentColor" stroke="none" />
      <path d="M12 10v8M9 18h6" />
    </>
  ),
  bolt: <path d="M13.5 3 5.5 13h5l-2 8 8-11h-5l2-7Z" fill="currentColor" stroke="none" />,
  // Group power loss / Blackout: the bolt struck through.
  blackout: (
    <>
      <path d="M13.5 3 5.5 13h5l-2 8 8-11h-5l2-7Z" />
      <path d="M4 4l16 16" />
    </>
  ),
  // Late power ON.
  clock: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  // Under-voltage / Over-voltage: the supply wave.
  wave: <path d="M3.5 12c1.6-4.5 3.6-4.5 5.2 0s3.6 4.5 5.2 0 3.6-4.5 5.2 0" />,
  controller: (
    <>
      <rect x="6.5" y="9" width="11" height="9.5" rx="1.5" />
      <path d="M12 9V5.5" />
      <circle cx="12" cy="4.3" r="1.3" fill="currentColor" stroke="none" />
      <path d="M9.5 14h5" />
    </>
  ),
  telemetry: (
    <>
      <rect x="4.5" y="4.5" width="15" height="15" rx="2" />
      <path d="M9 16v-3.5M12.5 16V9" />
      <circle cx="16" cy="15" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  sensor: (
    <>
      <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
      <path d="M12 4v2.4M12 17.6V20M4 12h2.4M17.6 12H20M6.3 6.3l1.7 1.7M16 16l1.7 1.7M17.7 6.3 16 8M8 16l-1.7 1.7" />
    </>
  ),
  check: <path d="m5 12 4.5 4.5L19 7" />,
  other: (
    <>
      <path d="M9 9a3 3 0 1 1 4 2.8c-.7.3-1 1-1 1.7v.5" />
      <circle cx="12" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
};

function IncidentNightGlyph({ glyph, className = 'h-4 w-4', style }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[glyph] || PATHS.other}
    </svg>
  );
}

export default memo(IncidentNightGlyph);
