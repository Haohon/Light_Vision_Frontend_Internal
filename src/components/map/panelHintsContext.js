import { createContext } from 'react';

// Whether the filter rows under a provider show their hint line (the
// explanation under the label). The status panel turns it off for the DBKL
// role (utils/mapAudience.js).
export const PanelHintsContext = createContext(true);
