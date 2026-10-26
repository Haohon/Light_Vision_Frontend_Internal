import { apiGet, apiPost } from './client.js';

/*
 * Heartbeat simulator (s5-api heartbeatSimulationController). Builds an
 * s3-gateway canonical heartbeat for a SELMOS lantern and runs it through the
 * rule engine: `test` writes nothing, `send` goes through the Kafka consumer's
 * own handler and changes the live lantern, `undo` puts it back.
 */

const enc = encodeURIComponent;

export const getSimulationStatus = (options) => apiGet('/simulation/status', options);

export const listSimulationParliaments = (options) => apiGet('/simulation/parliaments', options);

// Area and group go in the query string, never the path: many street codes
// contain "/" ("BT_10/ 2"), and the proxy in front of the API decodes %2F in
// a path back into a separator.
export const listSimulationGroups = (parliamentId, options) => apiGet(
  `/simulation/groups?parliament_id=${enc(parliamentId)}`,
  options,
);

export const listSimulationLanterns = (parliamentId, groupId, options) => apiGet(
  `/simulation/group-lanterns?parliament_id=${enc(parliamentId)}&group_id=${enc(groupId)}`,
  options,
);

export const getSimulationLantern = (nodeId, options) => apiGet(
  `/simulation/lanterns/${enc(nodeId)}`,
  options,
);

export const testSimulatedHeartbeat = (payload) => apiPost(
  '/simulation/heartbeat/test',
  payload,
  { timeout: 30000 },
);

export const sendSimulatedHeartbeat = (payload) => apiPost(
  '/simulation/heartbeat/send',
  payload,
  { timeout: 60000 },
);

export const undoSimulation = (payload) => apiPost('/simulation/undo', payload, { timeout: 60000 });

// History tab. mode: 'all' | 'live' (sent to the live system) | 'test'.
export const listSimulationHistory = (mode = 'all', options) => apiGet(
  `/simulation/history?mode=${enc(mode)}`,
  options,
);

export const getSimulationHistory = (nodeId, mode = 'all', options) => apiGet(
  `/simulation/history/entries?node_id=${enc(nodeId)}&mode=${enc(mode)}`,
  options,
);

// The API answers a refused request with { error: "plain sentence" }.
export const simulationErrorMessage = (error) => (
  error?.body?.error || error?.message || 'Something went wrong.'
);
