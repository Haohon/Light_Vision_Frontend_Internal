/* eslint-disable react/prop-types */

// The LightVision logo, used exactly as supplied: public/brand/lightvision-logo.jpg,
// white background and all, served at a fixed URL. The file is never altered.
//
// The photo (1600 x 800) keeps its artwork in the middle, about x 113-1491 and
// y 268-545, with wide white margins around it. So the frame shows only the
// region x 92-1512, y 250-562 of the photo (1420 x 312, ratio 4.55:1) -- the
// artwork plus a thin white border -- by sizing and offsetting the image
// inside it in percentages. That makes the logo as large as its height allows.
export const BRAND_LOGO_URL = `${import.meta.env.BASE_URL}brand/lightvision-logo.jpg`;

const FRAME = { x: 92, y: 250, width: 1420, height: 312 };
const PHOTO = { width: 1600, height: 800 };

const imageStyle = {
  position: 'absolute',
  maxWidth: 'none',
  width: `${(PHOTO.width / FRAME.width) * 100}%`,
  height: 'auto',
  left: `${(-FRAME.x / FRAME.width) * 100}%`,
  top: `${(-FRAME.y / FRAME.height) * 100}%`,
};

export default function BrandLogo({ className = '' }) {
  return (
    <span
      className={`relative inline-block shrink-0 overflow-hidden rounded-md bg-white ${className}`}
      style={{ aspectRatio: `${FRAME.width} / ${FRAME.height}` }}
    >
      <img
        src={BRAND_LOGO_URL}
        alt="LightVision - Intelligent Street Light Platform"
        draggable="false"
        className="select-none"
        style={imageStyle}
      />
    </span>
  );
}
