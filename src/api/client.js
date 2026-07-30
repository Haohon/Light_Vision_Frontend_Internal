const DEFAULT_API_BASE = '/api';

export const getApiBase = () => {
  const base = import.meta.env.VITE_API_BASE || DEFAULT_API_BASE;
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

export const isRouteUnavailableError = (error) => (
  error instanceof ApiError
  && typeof error.message === 'string'
  && error.message.startsWith('API route is unavailable:')
);

export async function apiFetch(path, options = {}) {
  const {
    timeout = 10000,
    headers,
    body,
    signal: externalSignal,
    ...fetchOptions
  } = options;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeout);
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
        }
      );
    }

    if (!response.ok) {
      throw new ApiError(`API ${response.status}: ${path}`, {
        status: response.status,
        path,
        body: data,
      });
    }

    return data;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new ApiError(`API timeout: ${path}`, { path });
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', abortFromExternalSignal);
  }
}

export const apiGet = (path, options) => apiFetch(path, { ...options, method: 'GET' });
export const apiPost = (path, body, options) => apiFetch(path, { ...options, method: 'POST', body });
export const apiPatch = (path, body, options) => apiFetch(path, { ...options, method: 'PATCH', body });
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
