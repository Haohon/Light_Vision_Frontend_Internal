import { createContext } from 'react';

// How the filter rows under a provider show their hint (the explanation of
// the row, e.g. "Switched off · 693 not yet confirmed by a heartbeat"):
//   true    a line under the label (the default, for panels with no provider);
//   'hover' in the row's hover tooltip only;
//   false   not at all.
// The live map's right panel uses 'hover' for every role (8 Dec 2026, user:
// "remove all this sub word from the live map right side bar for every
// role"), and false for the DBKL role, which sees the label and count only
// (user, 3 Nov; utils/mapAudience.js).
export const HINTS_AS_HOVER = 'hover';
export const PanelHintsContext = createContext(true);

// The hover text of a row whose hint is not drawn as a line: the hint first,
// then what pressing the row does.
export function hintTitle(mode, title, hint) {
  if (mode !== HINTS_AS_HOVER || !hint) return title;
  return title ? `${hint}\n${title}` : hint;
}
