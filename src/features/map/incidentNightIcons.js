/*
|--------------------------------------------------------------------------
| Incident night marker sprites
|--------------------------------------------------------------------------
| The incident map draws one marker per lantern with no clustering, so the
| sprites have to stay readable at small sizes: a coloured pin carries the
| status, and the glyph inside it carries the incident type.
|
|   affected   -> red pin + type glyph
|   recovered  -> green disc + check
|   repeated   -> violet disc + occurrence count
|--------------------------------------------------------------------------
*/

import { INCIDENT_NIGHT_TYPES, INCIDENT_NIGHT_TYPE_ORDER } from '../incidents/incidentNightMap';

const PIN_WIDTH = 44;
const PIN_HEIGHT = 56;
const SCALE = 2;

const createCanvas = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  // See faultOverviewIcons: these canvases exist to be read back, so keep them
  // in software memory rather than paying a GPU sync per getImageData.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) ctx.scale(SCALE, SCALE);
  return { canvas, ctx };
};

const drawGlyph = (ctx, glyph, cx, cy, size) => {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const unit = size / 2;

  switch (glyph) {
    case 'lantern': {
      // Lamp head over a short mast.
      ctx.beginPath();
      ctx.moveTo(-unit * 0.72, -unit * 0.1);
      ctx.lineTo(-unit * 0.42, -unit * 0.78);
      ctx.lineTo(unit * 0.42, -unit * 0.78);
      ctx.lineTo(unit * 0.72, -unit * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -unit * 0.1);
      ctx.lineTo(0, unit * 0.62);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-unit * 0.4, unit * 0.62);
      ctx.lineTo(unit * 0.4, unit * 0.62);
      ctx.stroke();
      break;
    }
    case 'bolt': {
      ctx.beginPath();
      ctx.moveTo(unit * 0.32, -unit * 0.88);
      ctx.lineTo(-unit * 0.5, unit * 0.12);
      ctx.lineTo(unit * 0.02, unit * 0.12);
      ctx.lineTo(-unit * 0.26, unit * 0.9);
      ctx.lineTo(unit * 0.56, -unit * 0.1);
      ctx.lineTo(unit * 0.04, -unit * 0.1);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'controller': {
      // Controller box with an antenna.
      ctx.beginPath();
      ctx.rect(-unit * 0.6, -unit * 0.35, unit * 1.2, unit * 1.05);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -unit * 0.35);
      ctx.lineTo(0, -unit * 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -unit * 0.95, unit * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-unit * 0.28, unit * 0.18);
      ctx.lineTo(unit * 0.28, unit * 0.18);
      ctx.stroke();
      break;
    }
    case 'telemetry': {
      // Signal bars inside a frame: telemetry present but incomplete.
      ctx.beginPath();
      ctx.rect(-unit * 0.68, -unit * 0.68, unit * 1.36, unit * 1.36);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-unit * 0.32, unit * 0.34);
      ctx.lineTo(-unit * 0.32, -unit * 0.02);
      ctx.moveTo(0, unit * 0.34);
      ctx.lineTo(0, -unit * 0.34);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(unit * 0.32, unit * 0.24, unit * 0.11, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'sensor': {
      // Sensor "sun" burst.
      ctx.beginPath();
      ctx.arc(0, 0, unit * 0.34, 0, Math.PI * 2);
      ctx.fill();
      for (let index = 0; index < 8; index += 1) {
        const angle = (Math.PI / 4) * index;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * unit * 0.55, Math.sin(angle) * unit * 0.55);
        ctx.lineTo(Math.cos(angle) * unit * 0.88, Math.sin(angle) * unit * 0.88);
        ctx.stroke();
      }
      break;
    }
    case 'check': {
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-unit * 0.62, unit * 0.02);
      ctx.lineTo(-unit * 0.16, unit * 0.5);
      ctx.lineTo(unit * 0.66, -unit * 0.5);
      ctx.stroke();
      break;
    }
    default: {
      // Unknown / unclassified.
      ctx.beginPath();
      ctx.arc(0, 0, unit * 0.72, Math.PI * 0.2, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(unit * 0.62, unit * 0.5, unit * 0.14, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
};

const drawPin = (glyph, color) => {
  const { canvas, ctx } = createCanvas(PIN_WIDTH, PIN_HEIGHT);
  if (!ctx) return canvas;
  const cx = PIN_WIDTH / 2;
  const headRadius = 15;
  const cy = headRadius + 4;

  ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  // Teardrop body.
  ctx.beginPath();
  ctx.arc(cx, cy, headRadius, Math.PI * 0.82, Math.PI * 0.18, false);
  ctx.lineTo(cx, PIN_HEIGHT - 5);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.stroke();

  drawGlyph(ctx, glyph, cx, cy, 17);
  return canvas;
};

const drawDisc = (color, { glyph = null, label = null } = {}) => {
  // Discs share the pin canvas so every sprite can bottom-anchor on the same
  // ground point: the disc sits where a pin's head would be, over a short stem.
  const { canvas, ctx } = createCanvas(PIN_WIDTH, PIN_HEIGHT);
  if (!ctx) return canvas;
  const cx = PIN_WIDTH / 2;
  const radius = 15;
  const cy = radius + 4;

  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy + radius - 2);
  ctx.lineTo(cx, PIN_HEIGHT - 5);
  ctx.stroke();

  ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.stroke();

  if (label) {
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px "DIN Offc Pro Bold", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 0.5);
  } else if (glyph) {
    drawGlyph(ctx, glyph, cx, cy, 18);
  }
  return canvas;
};

export const INCIDENT_NIGHT_ICON_IDS = Object.freeze({
  recovered: 'incident-night-recovered',
  repeated: 'incident-night-repeated',
  affected: (type) => `incident-night-affected-${type}`,
});

/**
 * Register every marker sprite on the map instance. Safe to call repeatedly —
 * Mapbox drops the style images on basemap changes, so MapView re-registers on
 * every style load.
 */
const spriteNames = () => [
  ...INCIDENT_NIGHT_TYPE_ORDER.map((type) => INCIDENT_NIGHT_ICON_IDS.affected(type)),
  INCIDENT_NIGHT_ICON_IDS.recovered,
  INCIDENT_NIGHT_ICON_IDS.repeated,
];

// Drawn and read back once per page, for the same reason as the fault-overview
// sprites: the caller is a `styledata` handler, which fires on every style
// mutation, and each getImageData here is a GPU readback.
let spriteCache = null;

const buildSprites = () => {
  if (spriteCache) return spriteCache;
  spriteCache = [
    ...INCIDENT_NIGHT_TYPE_ORDER.map((type) => [
      INCIDENT_NIGHT_ICON_IDS.affected(type),
      drawPin(INCIDENT_NIGHT_TYPES[type].glyph, '#e11d48'),
    ]),
    [INCIDENT_NIGHT_ICON_IDS.recovered, drawDisc('#16a34a', { glyph: 'check' })],
    [INCIDENT_NIGHT_ICON_IDS.repeated, drawDisc('#7c3aed', { label: '3+' })],
  ]
    .map(([name, canvas]) => {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      return ctx ? [name, ctx.getImageData(0, 0, canvas.width, canvas.height)] : null;
    })
    .filter(Boolean);
  return spriteCache;
};

export const registerIncidentNightIcons = (map) => {
  if (!map?.addImage) return;

  const missing = new Set(spriteNames().filter((name) => !map.hasImage?.(name)));
  if (!missing.size) return;

  // Asked again right before each add: addImage fires `styledata` at once, so
  // the caller's handler re-enters here mid-loop and adds the rest itself, and
  // the list above is stale by the time this loop reaches them ("An image with
  // the name ... already exists").
  buildSprites().forEach(([name, image]) => {
    if (missing.has(name) && !map.hasImage?.(name))
      map.addImage(name, image, { pixelRatio: SCALE });
  });
};

export default registerIncidentNightIcons;
