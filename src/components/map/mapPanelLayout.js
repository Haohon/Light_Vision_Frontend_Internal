/*
|--------------------------------------------------------------------------
| Map Panel Layout
|--------------------------------------------------------------------------
| One set of measurements for all three map dashboards (live, historical,
| incidents) so the shared slots line up no matter which mode is showing:
|
|   LEFT   = WHERE            (geographic hierarchy)
|   MAP    = WHAT / WHERE
|   RIGHT  = WHAT'S HAPPENING  (summary, legend, filters, and the mode's WHEN)
|   BOTTOM = the selected object
|   TOP    = mode bar
|
| WHEN sits at the bottom of the right-hand panel rather than in a bar along the
| bottom of the map: it belongs with the filters that scope the same question,
| and it leaves the bottom of the map for whatever the operator selected.
|--------------------------------------------------------------------------
*/

// Both side panels are the same width in every mode, which is what lets the
// bottom elements use one shared inset.
export const MAP_PANEL_WIDTH = 320;

// Gap kept between the viewport edge and anything docked against it.
export const MAP_BOTTOM_GUTTER = 12;

/**
 * Horizontal inset shared by the mode bar, the bottom dock and every bottom
 * drawer: sit between whichever side panels are currently open, falling back to
 * clearing just their collapsed reopen buttons.
 */
export const mapPanelInsetClass = (leftPanelOpen, rightPanelOpen) =>
  [
    'left-3 right-3 sm:left-4 sm:right-4',
    leftPanelOpen ? 'lg:left-[348px] xl:left-[360px]' : 'lg:left-[68px] xl:left-[72px]',
    rightPanelOpen ? 'lg:right-[348px] xl:right-[360px]' : 'lg:right-[68px] xl:right-[72px]',
  ].join(' ');

export default {
  MAP_PANEL_WIDTH,
  MAP_BOTTOM_GUTTER,
  mapPanelInsetClass,
};
