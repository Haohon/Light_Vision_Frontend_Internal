import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import './bootstrap/mapboxTelemetry.js';
import App from './App.jsx';
import AppErrorBoundary from './components/common/AppErrorBoundary.jsx';
import './index.css';
import { queryClient } from './query/queryClient.js';
import { initializeSocket } from './services/realtime.js';
import { reloadForFailedChunk } from './utils/chunkRecovery.js';

// A tab opened before a deployment can still request an old lazy chunk after
// the new index is live, and a download can fail while the server is
// overloaded. Recover once by loading the current entry document. The error is
// cancelled only when that reload happens: cancelled without one, the import
// resolved to undefined and React crashed reading `.default` (19 Oct). Left
// alone it rejects, and the page that needed it shows the error screen.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForFailedChunk()) event.preventDefault();
});

// Initialize real-time updates
initializeSocket().catch((err) => {
  console.warn('Real-time updates unavailable:', err.message);
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </AppErrorBoundary>
  </React.StrictMode>,
);
