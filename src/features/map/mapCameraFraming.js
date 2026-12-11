/*
|--------------------------------------------------------------------------
| Camera framing
|--------------------------------------------------------------------------
| The map canvas is wider than the map an operator can actually see: the two
| side panels sit on top of it, as does the mode bar and, in Historical, the
| timeline rail. Centering a selection on the canvas therefore does NOT centre
| it on screen -- it pushes it under whichever panels happen to be open.
|
| So every camera move is framed against the *visible* rectangle instead, and
| that rectangle changes as panels are opened and closed. One function owns the
| measurement, and the same object is used two ways:
|
|   * as `map.setPadding`, which is what makes flyTo/easeTo centre a point in
|     the visible area rather than on the canvas, and what lets a panel toggle
|     re-centre the current view without changing zoom;
|   * as the explicit `padding` option on fitBounds.
|
| Both are needed. Mapbox's _extendPadding REPLACES the map's padding when a
| call passes its own (it only falls back to transform.padding when the option
| is absent), so a fitBounds with its own padding would otherwise ignore the
| panels entirely. Passing the same object to both keeps them in agreement and
| cannot double-count.
|--------------------------------------------------------------------------
*/

import { MAP_PANEL_WIDTH } from '../../components/map/mapPanelLayout.js';
import { KL_CENTER } from './mapConstants.js';

// Panel width plus a margin, so a boundary never runs right up to the panel
// edge.
const PANEL_INSET = MAP_PANEL_WIDTH + 40;

// Clearance for a collapsed panel's reopen button.
const COLLAPSED_INSET = 76;

// The mode bar, and its date selector in Historical.
const TOP_INSET = 104;
const TOP_INSET_WITH_DATE_BAR = 148;

// A selection should not sit under the bottom chrome either.
const BOTTOM_INSET = 132;
// The historical timeline rail spans the whole bottom of the map.
//
// Raised with the rail's redesign: the hour stamps went from 8px to 12px, the
// day labels moved out of the track into their own row, and the track itself
// grew for a usable drag target -- about 38px taller overall. Left at 190 a
// selection would frame just under the rail it is meant to be read against.
const BOTTOM_INSET_WITH_RAIL = 230;

/**
 * The visible map rectangle, as camera padding.
 *
 * @param {object}  options
 * @param {boolean} options.leftPanelOpen
 * @param {boolean} options.rightPanelOpen
 * @param {boolean} options.hasTimelineRail   Historical mode's bottom rail.
 * @param {boolean} options.hasDateBar        Historical mode's date selector.
 */
export const getMapViewportPadding = ({
  leftPanelOpen = true,
  rightPanelOpen = true,
  hasTimelineRail = false,
  hasDateBar = false,
} = {}) => ({
  top: hasDateBar ? TOP_INSET_WITH_DATE_BAR : TOP_INSET,
  bottom: hasTimelineRail ? BOTTOM_INSET_WITH_RAIL : BOTTOM_INSET,
  left: leftPanelOpen ? PANEL_INSET : COLLAPSED_INSET,
  right: rightPanelOpen ? PANEL_INSET : COLLAPSED_INSET,
});

/*
| Orientation per level.
|
| Only Parliament is flat. A parliament is a boundary being read as a shape --
| which areas of the city it covers, where its faults cluster -- and a pitched
| camera foreshortens the far half of that polygon so the two ends cannot be
| compared. Everything deeper is a working view of physical hardware, where the
| pitch is what makes a pole legible as a pole, so those keep their tilt.
|
| Bearing goes flat with the pitch: a rotated top-down polygon is harder to
| read against the panel edges than a square one, and there is no 3D geometry
| left at that level for a bearing to reveal.
*/
export const MAP_LEVEL = Object.freeze({
  CITY: 'city',
  PARLIAMENT: 'parliament',
  AREA: 'area',
  GROUP: 'group',
});

// The city's own tilt and turn: the default view's (KL_CENTER).
const CITY_ORIENTATION = Object.freeze({ pitch: KL_CENTER.pitch, bearing: KL_CENTER.bearing });
const PARLIAMENT_ORIENTATION = Object.freeze({ pitch: 0, bearing: 0 });
const AREA_ORIENTATION = Object.freeze({ pitch: 60, bearing: -18 });
const GROUP_ORIENTATION = Object.freeze({ pitch: 54, bearing: -18 });

export const getLevelOrientation = (level) => {
  switch (level) {
    case MAP_LEVEL.PARLIAMENT:
      return PARLIAMENT_ORIENTATION;
    case MAP_LEVEL.AREA:
      return AREA_ORIENTATION;
    case MAP_LEVEL.GROUP:
      return GROUP_ORIENTATION;
    default:
      return CITY_ORIENTATION;
  }
};

/** True only for the one level the 2D default applies to. */
export const isFlatLevel = (level) => getLevelOrientation(level).pitch === 0;

export default getMapViewportPadding;
