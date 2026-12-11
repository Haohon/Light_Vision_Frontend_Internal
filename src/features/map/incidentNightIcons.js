/*
|--------------------------------------------------------------------------
| Incident night marker glyphs
|--------------------------------------------------------------------------
| The incident map draws each lantern as a status light (user, 4 Dec 2026:
| "rather than this balloon pin"): a glowing dot on the lantern itself, drawn
| by circle layers in IncidentMapLayers --
|   affected   -> red light
|   recovered  -> green light
| with a ring for the last nights: cyan for New, a violet double ring for
| Reoccurring, none for Continuous, the usual case.
|
| The only sprites left are the white glyphs drawn inside the light once the
| map is zoomed into a street: the incident type for a lantern still affected,
| a check for one that recovered. One marker per lantern, never clustered.
|--------------------------------------------------------------------------
*/

import { INCIDENT_NIGHT_TYPES, INCIDENT_NIGHT_TYPE_ORDER } from '../incidents/incidentNightMap';

// A glyph canvas; the layer scales it to fit inside the light.
const GLYPH_BOX = 20;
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
    case 'blackout': {
      // Group power loss: the bolt in outline, struck through.
      ctx.beginPath();
      ctx.moveTo(unit * 0.32, -unit * 0.88);
      ctx.lineTo(-unit * 0.5, unit * 0.12);
      ctx.lineTo(unit * 0.02, unit * 0.12);
      ctx.lineTo(-unit * 0.26, unit * 0.9);
      ctx.lineTo(unit * 0.56, -unit * 0.1);
      ctx.lineTo(unit * 0.04, -unit * 0.1);
      ctx.closePath();
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-unit * 0.82, -unit * 0.82);
      ctx.lineTo(unit * 0.82, unit * 0.82);
      ctx.stroke();
      break;
    }
    case 'clock': {
      // Late power ON.
      ctx.beginPath();
      ctx.arc(0, 0, unit * 0.74, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -unit * 0.44);
      ctx.lineTo(0, 0);
      ctx.lineTo(unit * 0.34, unit * 0.2);
      ctx.stroke();
      break;
    }
    case 'wave': {
      // Under- / over-voltage: the supply wave.
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-unit * 0.86, 0);
      ctx.bezierCurveTo(-unit * 0.6, -unit * 0.8, -unit * 0.26, -unit * 0.8, 0, 0);
      ctx.bezierCurveTo(unit * 0.26, unit * 0.8, unit * 0.6, unit * 0.8, unit * 0.86, 0);
      ctx.stroke();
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

// One white glyph, centred, on a transparent square.
const drawGlyphSprite = (glyph) => {
  const { canvas, ctx } = createCanvas(GLYPH_BOX, GLYPH_BOX);
  if (!ctx) return canvas;
  drawGlyph(ctx, glyph, GLYPH_BOX / 2, GLYPH_BOX / 2, 14);
  return canvas;
};

export const RINGED_HISTORIES = Object.freeze(['new', 'reoccurring']);

// incidentNightGeoJson writes these names into each feature's `glyph`.
export const INCIDENT_NIGHT_ICON_IDS = Object.freeze({
  recovered: 'incident-night-glyph-recovered',
  glyph: (type) => `incident-night-glyph-${type}`,
});

/**
 * Register every glyph sprite on the map instance. Safe to call repeatedly —
 * Mapbox drops the style images on basemap changes, so MapView re-registers on
 * every style load.
 */
const spriteNames = () => [
  ...INCIDENT_NIGHT_TYPE_ORDER.map((type) => INCIDENT_NIGHT_ICON_IDS.glyph(type)),
  INCIDENT_NIGHT_ICON_IDS.recovered,
];

// Drawn and read back once per page, for the same reason as the fault-overview
// sprites: the caller is a `styledata` handler, which fires on every style
// mutation, and each getImageData here is a GPU readback.
let spriteCache = null;

const buildSprites = () => {
  if (spriteCache) return spriteCache;
  spriteCache = [
    ...INCIDENT_NIGHT_TYPE_ORDER.map((type) => [
      INCIDENT_NIGHT_ICON_IDS.glyph(type),
      drawGlyphSprite(INCIDENT_NIGHT_TYPES[type].glyph),
    ]),
    [INCIDENT_NIGHT_ICON_IDS.recovered, drawGlyphSprite('check')],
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
