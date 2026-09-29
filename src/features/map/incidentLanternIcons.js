/*
 * The close-up incident lantern sprites, drawn once on a canvas and
 * registered with the map.
 *
 * Moved out of MapView.jsx unchanged.
 */
// A tiny, code-native streetlight silhouette keeps close-up incident assets in
// one GPU symbol layer. It avoids a React Marker per lantern and the six
// A code-native streetlight silhouette system with specialized V2 fault glyphs.
// Each fault category receives a distinct icon glyph and color accent.
// A code-native vector symbol system for street-level incident markers.
// Each fault category directly displays its prominent, centered vector glyph.
const createIncidentIconCanvas = (kind) => {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  // This canvas is only ever read back with getImageData, which on a
  // GPU-backed 2D context is a pipeline sync. Keep it in software memory.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.clearRect(0, 0, 64, 64);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const cx = 32;
  const cy = 32;

  if (kind === 'day-burner') {
    // ☀️ Direct radiant Sunburst symbol for Day Burners
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const r1 = 16;
      const r2 = 25;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
      ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
      ctx.stroke();
    }
    // Outer sun circle
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.fill();

    // Inner bright sun core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'lantern-fault') {
    // 💡✕ Direct bold Light Bulb with "X" Cross for Lantern Faults
    const bulbY = 28;
    // Bulb body
    ctx.fillStyle = '#ff4d61';
    ctx.beginPath();
    ctx.arc(cx, bulbY - 2, 16, Math.PI * 0.78, Math.PI * 0.22, false);
    ctx.lineTo(cx + 8, bulbY + 18);
    ctx.lineTo(cx - 8, bulbY + 18);
    ctx.closePath();
    ctx.fill();

    // Screw base
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(cx - 6, bulbY + 19, 12, 4);
    ctx.fillRect(cx - 4, bulbY + 24, 8, 3);

    // Bold "X" cross mark in the bulb center
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 8, bulbY - 8);
    ctx.lineTo(cx + 8, bulbY + 7);
    ctx.moveTo(cx + 8, bulbY - 8);
    ctx.lineTo(cx - 8, bulbY + 7);
    ctx.stroke();
  } else if (kind === 'supply-fault') {
    // ⚡ Direct bold Electric Lightning Bolt for Supply Faults / Power Loss
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(36, 6);
    ctx.lineTo(18, 29);
    ctx.lineTo(31, 29);
    ctx.lineTo(24, 58);
    ctx.lineTo(47, 25);
    ctx.lineTo(34, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'node-fault') {
    // 📡 Direct Wireless Antenna & Broadcast Waves for Node / Controller Faults
    const nodeY = 36;
    // Center antenna mast & base
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx, nodeY);
    ctx.lineTo(cx, nodeY + 18);
    ctx.moveTo(cx - 8, nodeY + 18);
    ctx.lineTo(cx + 8, nodeY + 18);
    ctx.stroke();

    // Emitter node dot
    ctx.fillStyle = '#c084fc';
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 5, 0, Math.PI * 2);
    ctx.fill();

    // Top broadcast wave arcs
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 11, -Math.PI * 0.8, -Math.PI * 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 19, -Math.PI * 0.8, -Math.PI * 0.2);
    ctx.stroke();

    // Left/Right side waves
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 12, Math.PI * 0.65, Math.PI * 1.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, nodeY - 3, 12, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();
  } else if (kind === 'sensor-fault') {
    // ⏱️ Direct Sensor Pulse Dial / Target Ring for Sensor Faults
    // Outer sensor ring
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.stroke();

    // Inner concentric ring
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.stroke();

    // Center pulse dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();

    // 4 crosshair sensor ticks
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3;
    const ticks = [
      [cx, cy - 24, cx, cy - 18],
      [cx, cy + 18, cx, cy + 24],
      [cx - 24, cy, cx - 18, cy],
      [cx + 18, cy, cx + 24, cy],
    ];
    ticks.forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    });
  } else if (kind === 'recovered') {
    // ✓ Direct Emerald Badge with Checkmark for Recovered Lanterns
    ctx.fillStyle = '#00e887';
    ctx.beginPath();
    ctx.arc(cx, cy, 21, 0, Math.PI * 2);
    ctx.fill();

    // White checkmark
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx - 3, cy + 7);
    ctx.lineTo(cx + 10, cy - 7);
    ctx.stroke();
  } else {
    // Default clean white streetlight silhouette for healthy inventory
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(24, 55);
    ctx.lineTo(24, 17);
    ctx.quadraticCurveTo(24, 10, 32, 10);
    ctx.lineTo(47, 10);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(17, 56);
    ctx.lineTo(31, 56);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(43, 9);
    ctx.lineTo(55, 14);
    ctx.lineTo(51, 22);
    ctx.lineTo(39, 17);
    ctx.closePath();
    ctx.fill();
  }

  return canvas;
};

const INCIDENT_LANTERN_ICONS = [
  ['incident-lantern', 'default'],
  ['incident-lantern-default', 'default'],
  ['incident-lantern-day-burner', 'day-burner'],
  ['incident-lantern-lantern-fault', 'lantern-fault'],
  ['incident-lantern-supply-fault', 'supply-fault'],
  ['incident-lantern-node-fault', 'node-fault'],
  ['incident-lantern-sensor-fault', 'sensor-fault'],
  ['incident-lantern-recovered', 'recovered'],
];

// Same pixels for the life of the page, so draw and read back once. See
// registerIncidentLanternIcon.
const incidentLanternImageCache = new globalThis.Map();

const incidentLanternImage = (kind) => {
  if (incidentLanternImageCache.has(kind)) return incidentLanternImageCache.get(kind);
  const canvas = createIncidentIconCanvas(kind);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx ? ctx.getImageData(0, 0, 64, 64) : null;
  incidentLanternImageCache.set(kind, image);
  return image;
};

/*
 * Register the incident sprites, and do nothing at all when they are already
 * registered.
 *
 * This runs from applyBasemapStructure, which runs on every style load AND
 * from the `styledata` handler -- an event Mapbox fires for every addSource,
 * addLayer and setPaintProperty. Returning to the Live Map re-adds every
 * source and layer the map owns, so that handler fired ~19 times in one
 * remount. The old body removed and re-added all eight images on each of
 * those, and each getImageData was a ~50ms GPU readback: eleven sprites across
 * the three register* helpers, nineteen times over, was the whole of the
 * multi-second freeze on returning from another module.
 *
 * Only a real style swap (satellite) drops style images, and that path calls
 * this again with hasImage false, so the guard cannot leave a sprite missing.
 */
export const registerIncidentLanternIcon = (map) => {
  if (!map) return;
  INCIDENT_LANTERN_ICONS.forEach(([name, kind]) => {
    if (map.hasImage?.(name)) return;
    const image = incidentLanternImage(kind);
    if (image) map.addImage(name, image, { pixelRatio: 2 });
  });
};
