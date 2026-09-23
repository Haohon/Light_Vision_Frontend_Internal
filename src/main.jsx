import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './bootstrap/mapboxTelemetry.js'
import App from './App.jsx'
import AppErrorBoundary from './components/common/AppErrorBoundary.jsx'
import './index.css'
import { queryClient } from './query/queryClient.js'
import { initializeSocket } from './services/realtime.js'

// A tab opened before a deployment can still request an old lazy chunk after
// the new index is live. Recover once by loading the current entry document
// instead of leaving the application on a blank 404 screen.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  const recoveryKey = 's5_vite_chunk_recovery'
  const lastRecoveryAt = Number(sessionStorage.getItem(recoveryKey) || 0)
  if (Date.now() - lastRecoveryAt < 30_000) return
  sessionStorage.setItem(recoveryKey, String(Date.now()))
  window.location.reload()
})

// Initialize real-time updates
initializeSocket().catch(err => {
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
)
