import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { initializeSocket } from './services/realtime.js'

// Initialize real-time updates
initializeSocket().catch(err => {
  console.warn('Real-time updates unavailable:', err.message);
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
