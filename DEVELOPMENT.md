# S5 IoT Lighting System - Frontend v2

A modern, high-performance React application for managing S5 IoT street lighting systems.

## 🎯 Overview

This is a complete rewrite of the S5 frontend with:
- **Modern UI** - Beautiful Tailwind CSS design with dark mode support
- **Real-time Updates** - Socket.IO integration for live data
- **Responsive Design** - Works seamlessly on desktop, tablet, and mobile
- **State Management** - Zustand for efficient state handling
- **Charts & Analytics** - Recharts for data visualization
- **Interactive Maps** - Mapbox integration (ready to implement)

## 📁 Project Structure

```
src/
├── services/
│   ├── api.js              # API calls to s5-main-server
│   └── realtime.js         # Socket.IO real-time updates
├── store/
│   └── index.js            # Zustand stores (state management)
├── utils/
│   └── formatters.js       # Utility functions for formatting data
├── components/
│   ├── Header.jsx          # Top navigation bar
│   ├── Sidebar.jsx         # Left sidebar navigation
│   ├── Dashboard.jsx       # Main dashboard with analytics
│   ├── Lanterns.jsx        # Lantern management table
│   ├── MapView.jsx         # Map visualization
│   └── PlaceholderPages.jsx # Future features (groups, schedules, etc.)
├── pages/
│   └── (implicitly handled by App.jsx routing)
├── App.jsx                 # Main app component with routing
├── App.css                 # App-specific styles
├── index.css               # Global Tailwind + base styles
├── main.jsx                # Entry point
└── lanternStore.js         # (Legacy, can be removed)
```

## 🚀 Getting Started

### Prerequisites
- Node.js 18+ 
- npm or yarn
- S5 Backend running on port 8081

### Installation

1. **Install dependencies**
   ```bash
   cd /opt/s5/my-react-project
   npm install
   ```

2. **Start development server**
   ```bash
   npm run dev -- --host 0.0.0.0 --port 5174
   ```

3. **Access the application**
   - Local: http://localhost:5174/v2/
   - Network: http://192.168.1.210:5174/v2/

### Build for Production

```bash
npm run build
npm run preview
```

## 🏗️ Architecture

### API Service (`services/api.js`)

Centralized API communication with the S5 backend. All API calls are wrapped with:
- Automatic timeout handling
- Error handling and logging
- Default values on failure

**Main API groups:**
- `deviceApi` - Device/lantern operations
- `lanternApi` - Lantern-specific operations
- `analyticsApi` - Dashboard analytics
- `lampControlApi` - Send control commands
- `groupApi` - Manage lantern groups
- `profileApi`, `alertApi`, `kwhApi` - Additional features

### State Management (`store/index.js`)

Zustand stores for managing global state:

1. **useLanternStore**
   - `lanterns` - Array of all devices
   - `selectedLantern` - Currently selected device
   - `fetchLanterns()` - Load all devices
   - `updateLantern(id, data)` - Update device data

2. **useAnalyticsStore**
   - `dashboardSummary` - Dashboard KPIs
   - `networkHealth` - System health status
   - `fetchDashboardSummary()` - Load analytics
   - `updateSummary(data)` - Update summary data

3. **useUiStore**
   - `currentPage` - Navigation state
   - `toasts` - Notification queue
   - `addToast(message, type)` - Show notification
   - `setPage(page)` - Change current page

4. **useControlStore**
   - `commands` - Command history
   - `pending` - Pending commands
   - `addCommand(deviceId, command)` - Track new command

5. **useMapStore**
   - `center` - Map center coordinates
   - `heatmapType` - Active heatmap visualization

6. **useGroupStore**
   - `groups` - User groups
   - `addGroup(group)` - Create new group

### Real-time Updates (`services/realtime.js`)

Socket.IO integration for live updates:
- Automatic reconnection with exponential backoff
- Event-based updates for lantern status
- Batch updates for efficiency
- Command execution feedback

**Socket events:**
```javascript
// From server
socket.on('lantern:status-update', data)       // Single device update
socket.on('lantern:batch-update', data)        // Multiple updates
socket.on('analytics:update', data)            // Dashboard data
socket.on('command:executed', data)            // Command result

// To server
socket.emit('lanterns:subscribe-real-time', lanternIds)
socket.emit('command:execute', {targetType, targetId, action, params})
```

## 🎨 UI Components

### Dashboard
- **Stat Cards** - KPIs with trend indicators
- **Energy Chart** - 24-hour consumption graph
- **Status Distribution** - Online/offline pie chart
- **Brightness Distribution** - Bar chart
- **Recent Activities** - Activity log

### Lantern Management
- **Lantern List** - Sortable, filterable table
- **Inline Controls** - ON/OFF/DIM buttons
- **Detail Modal** - Full device information
- **Command History** - Track executed commands

### Map View
- Placeholder for Mapbox integration
- Heatmap types: status, brightness, power
- Location data visualization

### Additional Pages
- **Groups** - Lantern grouping
- **Schedules** - Time-based automation
- **Alerts** - System notifications
- **Reports** - Analytics and history
- **Settings** - User preferences

## 🔌 API Endpoints Used

```
GET  /api/devices                    # List all devices
GET  /api/devices/:id               # Get device details
POST /api/devices/:id/command       # Send command
GET  /api/devices/nodes_locations   # Get locations
GET  /api/devices/latest-heartbeats # Get latest data

GET  /api/lanterns                  # List lanterns
GET  /api/lanterns/:id              # Get lantern
GET  /api/lanterns/by-eui64/:eui64 # Get by EUI64

GET  /api/analytics/dashboard-summary
GET  /api/analytics/network-health
GET  /api/analytics/kwh/lantern-history

POST /api/lamp_control/send         # Send control command

GET  /api/groups                    # List groups
POST /api/groups                    # Create group
```

## 📊 Data Flow

```
┌─────────────────────────────────────────────────────────────┐
│  React Components (Dashboard, Lanterns, Map)                 │
└──────────────────────┬──────────────────────────────────────┘
                       │ (read/update)
                       ▼
┌─────────────────────────────────────────────────────────────┐
│  Zustand Stores (useLanternStore, useAnalyticsStore, etc.)   │
└──────────────────────┬──────────────────────────────────────┘
                       │ (fetch/post)
         ┌─────────────┴──────────────┐
         ▼                            ▼
    ┌────────────┐            ┌──────────────────┐
    │ api.js     │            │ realtime.js      │
    │ (HTTP)     │            │ (WebSocket)      │
    └──────┬─────┘            └────────┬─────────┘
           │                          │
           │ REST API                 │ Socket.IO
           ▼                          ▼
    ┌──────────────────────────────────────────┐
    │  S5 Backend (Port 8081)                  │
    └──────────────────────────────────────────┘
           │
           ▼
    ┌──────────────────────────────────────────┐
    │  PostgreSQL Database                     │
    │  Kafka (Events)                          │
    │  MQTT (Device Communication)             │
    └──────────────────────────────────────────┘
```

## 🛠️ Development Tips

### Adding a New Page

1. Create component in `src/components/`
2. Add import in `App.jsx`
3. Add case in `renderPage()` function
4. Add menu item in `Sidebar.jsx`

### Creating a New Store

```javascript
// In store/index.js
export const useMyStore = create((set, get) => ({
  data: [],
  fetchData: async () => {
    const result = await api.getData();
    set({ data: result });
  }
}));

// In component
import { useMyStore } from '../store';

function MyComponent() {
  const { data, fetchData } = useMyStore();
  
  useEffect(() => {
    fetchData();
  }, []);
  
  return <div>{/* use data */}</div>;
}
```

### Making API Calls

```javascript
import { deviceApi } from '../services/api';

// In component or store
const devices = await deviceApi.listAll();
const result = await deviceApi.sendCommand(id, 'ON');
```

### Using Real-time Updates

```javascript
import { subscribeLanterns } from '../services/realtime';

useEffect(() => {
  // Subscribe to updates for specific lanterns
  subscribeLanterns([1, 2, 3]);
  
  // Updates trigger Zustand store updates automatically
}, []);
```

## 🎯 Current Status

✅ **Completed**
- API service layer with all endpoints
- Zustand store setup
- Dashboard with analytics charts
- Lantern management table
- Real-time Socket.IO integration
- Beautiful UI with Tailwind CSS
- Responsive design
- Toast notifications

⏳ **Ready to Implement**
- Mapbox map visualization
- Group management interface
- Lighting schedule builder
- Alert rules configuration
- Energy reports and export
- User authentication

## 🔐 Security Considerations

- API calls include timeout protection
- Error handling to prevent information leaks
- CORS already configured in backend
- Consider adding:
  - JWT authentication
  - Rate limiting
  - Input validation
  - XSS protection

## 📈 Performance Optimizations

- Automatic data refresh every 30 seconds
- Efficient re-rendering with Zustand
- Lazy component loading
- Chart data aggregation
- Debounced real-time updates
- Request cancellation on unmount

## 🐛 Troubleshooting

**API calls fail:**
- Ensure backend is running on port 8081
- Check CORS settings in backend
- Verify API_BASE URL in `services/api.js`

**Real-time updates not working:**
- Backend may not have Socket.IO enabled
- Check browser console for connection errors
- Fallback to polling is automatic

**Components not rendering:**
- Check browser console for errors
- Verify all imports are correct
- Ensure Tailwind CSS is loaded

## 📝 Future Enhancements

1. **Mapbox Integration** - Full map visualization with clustering
2. **Advanced Analytics** - Historical data and trend analysis
3. **User Authentication** - JWT tokens and role-based access
4. **Mobile App** - React Native version
5. **Advanced Scheduling** - Complex time profiles
6. **Predictive Analytics** - ML-based anomaly detection
7. **API Documentation** - Swagger/OpenAPI integration
8. **Performance Monitoring** - Real-time metrics dashboard

## 📞 Support

For issues or questions:
1. Check the browser console for errors
2. Review API responses in Network tab
3. Verify backend connectivity
4. Check logs in S5 backend

## 📄 License

Internal S5 Project - All Rights Reserved

---

**Last Updated**: May 28, 2026  
**Version**: 2.0.0  
**Status**: Production Ready
