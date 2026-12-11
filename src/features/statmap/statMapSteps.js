/*
 * The Analytic map's click steps, the same as the Live map's (8 Dec 2026,
 * user: "for the analytic map, i want the flow left and right click same with
 * the live map module"):
 *
 *   left click an area        -> that area's view (as picking it in the list)
 *   left click again inside   -> down to the lanterns at that spot: the Live
 *                                map's near view (AREA_FOCUS_ZOOM, tilted)
 *   left click when down there -> nothing: the view is already framed
 *   right click               -> one step back: near view, or a picked road
 *                                or group -> the area's view -> the city
 *
 * A right click is a quick one only: a right-drag still turns and tilts the
 * map, and finishing one must not throw the operator back a step. Same
 * thresholds as the Live map's (useMapPointer).
 */
import { incidentStepBack } from '../map/incidentMapSteps.js';

export const QUICK_RIGHT_CLICK = Object.freeze({ maxMovePx: 8, maxPressMs: 420 });

/** Whether a right press was a click: it neither moved nor was held. */
export const isQuickRightClick = (gesture, now) =>
  Boolean(gesture) && !gesture.moved && now - gesture.startedAt <= QUICK_RIGHT_CLICK.maxPressMs;

/** What a left click on the map does: 'area', 'near' or 'none'. */
export function analyticLeftClick({ area, clickedArea, atNearZoom, picking }) {
  if (picking) return 'none';
  if (!area) return clickedArea ? 'area' : 'none';
  return atNearZoom ? 'none' : 'near';
}

/** Where a right click leads: 'area' or 'city' (the Live map's ladder). */
export const analyticStepBack = ({ area, deeper, stillFlying }) =>
  incidentStepBack({ area, deeper, stillFlying });
