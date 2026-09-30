/*
|--------------------------------------------------------------------------
| Out-of-service marker
|--------------------------------------------------------------------------
| A lantern the field team found broken on site, which an operator has marked
| out of service (a field report, see src/api/fieldReports.js). It is drawn
| with an X so it reads as "not in use" rather than as a fault to dispatch.
|
| Grey, not red. Red on this map is FAULT, the colour an operator reads as
| "needs attention now", and this lantern is already known and already
| handed to maintenance. It counts under OFF > Project / construction, not
| under Active issues.
|--------------------------------------------------------------------------
*/

export const OUT_OF_SERVICE_ICON_ID = 'lantern-out-of-service';
export const OUT_OF_SERVICE_COLOR = '#64748b';

const DISC_DIAMETER = 34;
const SCALE = 3;

const drawOutOfServiceDisc = () => {
  const canvas = document.createElement('canvas');
  canvas.width = DISC_DIAMETER * SCALE;
  canvas.height = DISC_DIAMETER * SCALE;
  // Read back once (see buildSprite); keep the bitmap in software memory so
  // that read is a copy, not a GPU sync. Same reason as faultOverviewIcons.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);
  const centre = DISC_DIAMETER / 2;
  const radius = DISC_DIAMETER / 2 - 2;

  ctx.beginPath();
  ctx.arc(centre, centre, radius, 0, Math.PI * 2);
  ctx.fillStyle = OUT_OF_SERVICE_COLOR;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.stroke();

  const arm = radius * 0.46;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(centre - arm, centre - arm);
  ctx.lineTo(centre + arm, centre + arm);
  ctx.moveTo(centre + arm, centre - arm);
  ctx.lineTo(centre - arm, centre + arm);
  ctx.stroke();

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};

// Drawn and read back once for the life of the page: the call sites run on
// `styledata`, which Mapbox fires for every source and layer change (see
// registerFaultOverviewIcons for the readback storm that caused).
let spriteCache;

export const registerOutOfServiceIcon = (map) => {
  if (!map?.addImage || map.hasImage?.(OUT_OF_SERVICE_ICON_ID)) return;
  if (spriteCache === undefined) spriteCache = drawOutOfServiceDisc();
  if (spriteCache) map.addImage(OUT_OF_SERVICE_ICON_ID, spriteCache, { pixelRatio: SCALE });
};
