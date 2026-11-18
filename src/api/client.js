const DEFAULT_API_BASE = '/api';

// The API's answer to a protected request without a valid session
// (s5-api middleware/accountAccess.js), and the window event it raises here.
const SESSION_REQUIRED_ERROR = 'Authentication required';
export const SESSION_EXPIRED_EVENT = 's5:session-expired';

export const getApiBase = () => {
  const base =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE) ||
    (typeof globalThis !== 'undefined' && globalThis.process?.env?.VITE_API_BASE) ||
    DEFAULT_API_BASE;
  return base.replace(/\/$/, '');
};

export class ApiError extends Error {
  constructor(message, { status, path, body } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.path = path;
    this.body = body;
  }
}

/*
 * Two distinct concerns, deliberately kept apart:
 *
 * 1. UNIMPLEMENTED_ROUTES - routes this backend has never served. Incidents
 *    and parliament summaries are synthesised client-side from /alerts and
 *    /devices, so a request to these would always 404. Skipping them is
 *    permanent and intentional. (/maintenance was here too until the API
 *    gained real ticket and crew endpoints under it.)
 *
 * 2. routeCooldowns - a circuit breaker for routes that 404 at runtime. These
 *    MUST expire: a transient 404 during an API rolling restart used to
 *    blacklist a route for the entire browser session, so the client kept
 *    failing locally without ever retrying the network, and the only recovery
 *    was a manual page reload.
 */
const UNIMPLEMENTED_ROUTES = new Set(['/incidents', '/parlimens']);

export const ROUTE_COOLDOWN_MS = 60_000;

const routeCooldowns = new Map();

const matchesRoutePrefix = (base, prefix) => base === prefix || base.startsWith(`${prefix}/`);

export const markRouteUnavailable = (path) => {
  const base = path.split('?')[0];
  if (UNIMPLEMENTED_ROUTES.has(base)) return;
  routeCooldowns.set(base, Date.now() + ROUTE_COOLDOWN_MS);
};

export const isRouteKnownUnavailable = (path) => {
  const base = path.split('?')[0];

  for (const prefix of UNIMPLEMENTED_ROUTES) {
    if (matchesRoutePrefix(base, prefix)) return true;
  }

  for (const [prefix, expiresAt] of routeCooldowns) {
    if (!matchesRoutePrefix(base, prefix)) continue;
    if (Date.now() < expiresAt) return true;
    // The cooldown elapsed: drop the entry so the next call probes the network.
    routeCooldowns.delete(prefix);
  }

  return false;
};

// Exposed for tests and for an explicit "retry now" affordance in the UI.
export const clearRouteCooldowns = () => routeCooldowns.clear();

export const isRouteUnavailableError = (error) =>
  error instanceof ApiError &&
  (error.status === 404 ||
    error.status === 501 ||
    error.status === 0 ||
    (typeof error.message === 'string' && error.message.startsWith('API route is unavailable:')));

export async function apiFetch(path, options = {}) {
  const { timeout = 10000, headers, body, signal: externalSignal, ...fetchOptions } = options;

  if (isRouteKnownUnavailable(path)) {
    throw new ApiError(`API route is unavailable: ${path}`, { path, status: 404 });
  }

  if (typeof window === 'undefined' && !getApiBase().startsWith('http')) {
    throw new ApiError(`Offline environment: ${path}`, { path, status: 0 });
  }

  const controller = new AbortController();
  const safeSetTimeout = typeof window !== 'undefined' ? window.setTimeout : setTimeout;
  const safeClearTimeout = typeof window !== 'undefined' ? window.clearTimeout : clearTimeout;
  const timeoutId = safeSetTimeout(() => controller.abort(), timeout);
  const abortFromExternalSignal = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', abortFromExternalSignal, { once: true });
  }

  const requestBody = body && typeof body !== 'string' ? JSON.stringify(body) : body;

  try {
    const response = await fetch(`${getApiBase()}${path}`, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(headers || {}),
      },
      ...fetchOptions,
      body: requestBody,
      signal: controller.signal,
    });

    if (response.status === 204) return null;

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : await response.text();

    if (!contentType.includes('application/json')) {
      const looksLikeHtml = typeof data === 'string' && /<!doctype|<html/i.test(data);
      throw new ApiError(
        looksLikeHtml
          ? `API route is unavailable: ${path}`
          : `API returned an unsupported response: ${path}`,
        {
          status: response.status,
          path,
          body: looksLikeHtml
            ? { error: 'The server returned an HTML page instead of API JSON.' }
            : data,
        },
      );
    }

    if (!response.ok) {
      if (response.status === 404) markRouteUnavailable(path);
      // The session expired or was revoked while the page stayed open: say so,
      // so the account check runs now (useAccountSession) and the sign-in
      // screen replaces a page whose protected requests would only keep
      // failing (4 Nov: a tab open overnight, its admin session 12 h old).
      if (
        response.status === 403 &&
        data?.error === SESSION_REQUIRED_ERROR &&
        typeof window !== 'undefined'
      ) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
      throw new ApiError(`API ${response.status}: ${path}`, {
        status: response.status,
        path,
        body: data,
      });
    }

    return data;
  } catch (error) {
    if (error.name === 'AbortError') {
      // Tagged so the query client does not retry it: the server finishes an
      // abandoned request regardless, so a retry after a timeout only stacks a
      // second and third copy of the same slow query behind the first.
      const abortError = new ApiError(`API timeout: ${path}`, { path });
      abortError.code = externalSignal?.aborted ? 'ABORTED' : 'TIMEOUT';
      throw abortError;
    }
    throw error;
  } finally {
    safeClearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', abortFromExternalSignal);
  }
}

export const apiGet = (path, options) => apiFetch(path, { ...options, method: 'GET' });
export const apiPost = (path, body, options) =>
  apiFetch(path, { ...options, method: 'POST', body });
export const apiPatch = (path, body, options) =>
  apiFetch(path, { ...options, method: 'PATCH', body });
export const apiPut = (path, body, options) => apiFetch(path, { ...options, method: 'PUT', body });
export const apiDelete = (path, options) => apiFetch(path, { ...options, method: 'DELETE' });

export const apiGetOptional = async (path, options = {}) => {
  const { fallback = null, ...fetchOptions } = options;

  try {
    return await apiGet(path, fetchOptions);
  } catch (error) {
    if (isRouteUnavailableError(error)) return fallback;
    throw error;
  }
};

export const asArray = (value) => {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.devices)) return value.devices;
  if (Array.isArray(value?.heartbeats)) return value.heartbeats;
  if (value && typeof value === 'object') return Object.values(value);
  return [];
};
