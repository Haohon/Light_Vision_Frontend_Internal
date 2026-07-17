const TELEMETRY_HOST = 'events.mapbox.com';

const shouldBlockMapboxTelemetry = (value) => {
  if (!value) return false;
  try {
    const url = new URL(String(value), window.location.href);
    return url.hostname === TELEMETRY_HOST;
  } catch {
    return String(value).includes(TELEMETRY_HOST);
  }
};

const blockTelemetry = () => {
  if (typeof window === 'undefined') return;

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const requestUrl = typeof input === 'string' ? input : input?.url;
    if (shouldBlockMapboxTelemetry(requestUrl)) {
      return Promise.resolve(new Response(null, { status: 204, statusText: 'No Content' }));
    }
    return originalFetch(input, init);
  };

  if (window.navigator?.sendBeacon) {
    const originalSendBeacon = window.navigator.sendBeacon.bind(window.navigator);
    window.navigator.sendBeacon = (url, data) => {
      if (shouldBlockMapboxTelemetry(url)) return true;
      return originalSendBeacon(url, data);
    };
  }

  const originalOpen = window.XMLHttpRequest?.prototype?.open;
  const originalSend = window.XMLHttpRequest?.prototype?.send;
  if (originalOpen && originalSend) {
    window.XMLHttpRequest.prototype.open = function patchedOpen(method, url, ...rest) {
      this.__mapboxTelemetryBlocked = shouldBlockMapboxTelemetry(url);
      return originalOpen.call(this, method, url, ...rest);
    };

    window.XMLHttpRequest.prototype.send = function patchedSend(...args) {
      if (this.__mapboxTelemetryBlocked) {
        try {
          this.abort();
        } catch {
          // Ignore abort errors for blocked telemetry requests.
        }
        return;
      }
      return originalSend.apply(this, args);
    };
  }
};

blockTelemetry();
