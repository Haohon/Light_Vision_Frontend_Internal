import { apiDelete, apiGet, apiPatch, apiPost } from './client';

const LONG_REQUEST = { timeout: 120000 };

export const listSimulationScenarios = () => apiGet('/simulations');
export const previewSimulation = (payload) => apiPost('/simulations/preview', payload, LONG_REQUEST);
export const createSimulation = (payload) => apiPost('/simulations', payload, LONG_REQUEST);
export const deleteSimulation = (scenarioId) => apiDelete(`/simulations/${scenarioId}`, LONG_REQUEST);
export const listSimulationLanterns = (scenarioId) => apiGet(`/simulations/${scenarioId}/lanterns`);
export const updateSimulationLantern = (lanternId, status) => (
  apiPatch(`/simulations/lanterns/${lanternId}`, { status })
);
