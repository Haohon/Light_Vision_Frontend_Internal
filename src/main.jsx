import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './bootstrap/mapboxTelemetry.js'
import App from './App.jsx'
import './index.css'
import { queryClient } from './query/queryClient.js'
import { initializeSocket } from './services/realtime.js'

// Initialize real-time updates
initializeSocket().catch(err => {
  console.warn('Real-time updates unavailable:', err.message);
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
)
