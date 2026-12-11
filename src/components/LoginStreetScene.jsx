/* eslint-disable react/prop-types */

/*
 * The login page's picture: a night street of glowing lamp posts in front of
 * a city skyline (9 Dec 2026, user picked login mockup B, "i want thi
 * design"). Drawn in SVG, so it needs no image file and stays sharp at any
 * size. Decoration only: none of it is live data, because the login page is
 * shown to people who have not signed in.
 */

const STARS = [
  [80, 90, 1.2, 0.6],
  [210, 160, 1, 0.4],
  [380, 70, 1.4, 0.7],
  [520, 140, 1, 0.5],
  [700, 60, 1.2, 0.6],
  [820, 180, 1, 0.4],
  [640, 230, 1, 0.35],
  [140, 260, 1, 0.3],
];

// [x, top, width, fill]; every building reaches the bottom of the picture.
const BUILDINGS = [
  [0, 470, 70, '#13223d'],
  [60, 520, 90, '#162845'],
  [170, 430, 46, '#13223d'],
  [230, 500, 80, '#182b4a'],
  [330, 450, 54, '#13223d'],
  [400, 540, 100, '#162845'],
  [520, 400, 40, '#13223d'],
  [575, 480, 70, '#182b4a'],
  [660, 520, 110, '#162845'],
  [790, 440, 50, '#13223d'],
  [850, 500, 90, '#182b4a'],
];

// Lit windows: [x, y, opacity].
const WINDOWS = [
  [182, 470, 0.7],
  [194, 500, 0.5],
  [342, 490, 0.6],
  [354, 520, 0.8],
  [530, 430, 0.6],
  [530, 470, 0.4],
  [800, 480, 0.7],
  [812, 520, 0.5],
  [20, 500, 0.5],
  [36, 540, 0.6],
  [600, 520, 0.5],
  [690, 560, 0.6],
];

// Lamp posts, front to back: pole centre, pole top, size. The poles are a
// little shorter than the mockup's (tops 70 lower), so the lamps stay clear
// of the headline on laptop screens.
const LAMPS = [
  { x: 120, top: 470, size: 1 },
  { x: 300, top: 530, size: 0.86 },
  { x: 440, top: 578, size: 0.74 },
  { x: 548, top: 614, size: 0.64 },
  { x: 630, top: 640, size: 0.56 },
];

const ROAD_TOP = 820;

function LampPost({ x, top, size: s }) {
  const bulbX = x + 43 * s;
  return (
    <g>
      <ellipse cx={x + 34 * s} cy={828} rx={120 * s} ry={26 * s} fill="url(#login-pool)" />
      <polygon
        points={`${x + 40 * s},${top + 14 * s} ${x - 30 * s},${ROAD_TOP} ${x + 120 * s},${ROAD_TOP}`}
        fill="url(#login-cone)"
        opacity="0.55"
      />
      <rect x={x - 3 * s} y={top} width={6 * s} height={ROAD_TOP - top} rx="2" fill="#0b1324" />
      <path
        d={`M${x} ${top + 4} q ${20 * s} ${-16 * s} ${44 * s} ${-2 * s}`}
        stroke="#0b1324"
        strokeWidth={6 * s}
        fill="none"
      />
      <rect
        x={x + 30 * s}
        y={top - 2 * s}
        width={26 * s}
        height={9 * s}
        rx={4 * s}
        fill="#111c33"
      />
      <ellipse cx={bulbX} cy={top + 9 * s} rx={12 * s} ry={4 * s} fill="#fde68a" />
      <circle cx={bulbX} cy={top + 10 * s} r={34 * s} fill="url(#login-bulb)" />
    </g>
  );
}

// Pinned to the bottom left: on a narrow panel the right-hand buildings are
// cut, never the front lamp.
export default function LoginStreetScene({ className = '' }) {
  return (
    <svg
      viewBox="0 0 900 900"
      preserveAspectRatio="xMinYMax slice"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="login-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#050b18" />
          <stop offset="0.6" stopColor="#0d1f3c" />
          <stop offset="1" stopColor="#16294a" />
        </linearGradient>
        <radialGradient id="login-bulb">
          <stop offset="0" stopColor="#fde68a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fbbf24" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="login-pool">
          <stop offset="0" stopColor="#fbbf24" stopOpacity="0.45" />
          <stop offset="1" stopColor="#fbbf24" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="login-cone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fde68a" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fbbf24" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="login-road" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0e1a30" />
          <stop offset="1" stopColor="#070e1c" />
        </linearGradient>
      </defs>

      <rect width="900" height="900" fill="url(#login-sky)" />
      {STARS.map(([cx, cy, r, opacity]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="#e2e8f0" opacity={opacity} />
      ))}
      {BUILDINGS.map(([x, y, width, fill]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={width} height={900 - y} fill={fill} />
      ))}
      {WINDOWS.map(([x, y, opacity]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="4" height="6" fill="#fcd34d" opacity={opacity} />
      ))}
      <path d={`M0 900 L0 ${ROAD_TOP} L900 ${ROAD_TOP} L900 900 Z`} fill="url(#login-road)" />
      <path
        d="M0 860 L900 860"
        stroke="#fbbf24"
        strokeOpacity="0.25"
        strokeWidth="3"
        strokeDasharray="40 30"
      />
      {LAMPS.map((lamp) => (
        <LampPost key={lamp.x} {...lamp} />
      ))}
    </svg>
  );
}
