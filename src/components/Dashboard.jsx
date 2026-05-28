import { useEffect, useState } from 'react';
import { useAnalyticsStore, useLanternStore } from '../store';
import { formatPower, formatBrightness, timeAgo } from '../utils/formatters';
import { LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

// Stat Card Component
function StatCard({ title, value, icon, color = 'blue', trend = null }) {
  const colorClasses = {
    blue: 'from-blue-500 to-cyan-500',
    green: 'from-green-500 to-emerald-500',
    purple: 'from-purple-500 to-pink-500',
    orange: 'from-orange-500 to-red-500',
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg overflow-hidden hover:shadow-xl transition">
      <div className={`h-1 bg-gradient-to-r ${colorClasses[color]}`}></div>
      <div className="p-6">
        <div className="flex justify-between items-start">
          <div className="flex-1">
            <p className="text-gray-500 dark:text-gray-400 text-sm font-medium">{title}</p>
            <p className="text-3xl font-bold mt-2 text-gray-900 dark:text-white">{value}</p>
            {trend && (
              <div className={`mt-2 text-sm flex items-center gap-1 ${trend.positive ? 'text-green-500' : 'text-red-500'}`}>
                <span>{trend.positive ? '↑' : '↓'}</span>
                <span>{trend.percent}% vs last 24h</span>
              </div>
            )}
          </div>
          <div className={`text-4xl p-3 bg-gradient-to-br ${colorClasses[color]} bg-opacity-10 rounded-lg`}>
            {icon}
          </div>
        </div>
      </div>
    </div>
  );
}

// Energy Chart Component
function EnergyChart({ data = [] }) {
  const chartData = [
    { time: '00:00', power: 120 },
    { time: '04:00', power: 95 },
    { time: '08:00', power: 200 },
    { time: '12:00', power: 280 },
    { time: '16:00', power: 320 },
    { time: '20:00', power: 250 },
    { time: '24:00', power: 150 },
  ];

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <h3 className="text-lg font-bold mb-4 text-gray-900 dark:text-white">Energy Consumption (24h)</h3>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis dataKey="time" stroke="#9ca3af" />
          <YAxis stroke="#9ca3af" />
          <Tooltip 
            contentStyle={{ backgroundColor: '#1f2937', border: 'none', borderRadius: '8px', color: '#fff' }}
            formatter={(value) => formatPower(value)}
          />
          <Legend />
          <Line 
            type="monotone" 
            dataKey="power" 
            stroke="#3b82f6" 
            strokeWidth={3}
            dot={{ fill: '#3b82f6', r: 5 }}
            activeDot={{ r: 7 }}
            name="Power (W)"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// Status Distribution Chart
function StatusChart({ online = 85, offline = 12, error = 3 }) {
  const data = [
    { name: 'Online', value: online, fill: '#10b981' },
    { name: 'Offline', value: offline, fill: '#ef4444' },
    { name: 'Error', value: error, fill: '#f59e0b' },
  ];

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <h3 className="text-lg font-bold mb-4 text-gray-900 dark:text-white">Device Status</h3>
      <ResponsiveContainer width="100%" height={250}>
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            innerRadius={60}
            outerRadius={100}
            paddingAngle={2}
            dataKey="value"
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.fill} />
            ))}
          </Pie>
          <Tooltip formatter={(value) => `${value} units`} />
        </PieChart>
      </ResponsiveContainer>
      <div className="mt-4 grid grid-cols-3 gap-4">
        {data.map((item) => (
          <div key={item.name} className="text-center">
            <div className="text-2xl font-bold" style={{ color: item.fill }}>
              {item.value}
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400">{item.name}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// Brightness Distribution Chart
function BrightnessChart() {
  const data = [
    { brightness: '0-20%', count: 5, fill: '#ef4444' },
    { brightness: '20-40%', count: 12, fill: '#f59e0b' },
    { brightness: '40-60%', count: 25, fill: '#3b82f6' },
    { brightness: '60-80%', count: 35, fill: '#10b981' },
    { brightness: '80-100%', count: 23, fill: '#059669' },
  ];

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <h3 className="text-lg font-bold mb-4 text-gray-900 dark:text-white">Brightness Distribution</h3>
      <ResponsiveContainer width="100%" height={250}>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis dataKey="brightness" stroke="#9ca3af" />
          <YAxis stroke="#9ca3af" />
          <Tooltip 
            contentStyle={{ backgroundColor: '#1f2937', border: 'none', borderRadius: '8px', color: '#fff' }}
            formatter={(value) => `${value} lanterns`}
          />
          <Bar dataKey="count" fill="#3b82f6" name="Lanterns">
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// Recent Activities Component
function RecentActivities() {
  const activities = [
    { id: 1, action: 'Lantern A-01 turned ON', time: new Date(Date.now() - 5 * 60000), type: 'on' },
    { id: 2, action: 'Lantern B-12 brightness set to 75%', time: new Date(Date.now() - 15 * 60000), type: 'dim' },
    { id: 3, action: 'Lantern C-05 went OFFLINE', time: new Date(Date.now() - 30 * 60000), type: 'offline' },
    { id: 4, action: 'Group North dimmed to 50%', time: new Date(Date.now() - 45 * 60000), type: 'group' },
  ];

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <h3 className="text-lg font-bold mb-4 text-gray-900 dark:text-white">Recent Activities</h3>
      <div className="space-y-3">
        {activities.map((activity) => (
          <div key={activity.id} className="flex items-center gap-4 p-3 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-lg transition">
            <div className={`w-3 h-3 rounded-full ${
              activity.type === 'on' ? 'bg-green-500' :
              activity.type === 'dim' ? 'bg-blue-500' :
              activity.type === 'offline' ? 'bg-red-500' :
              'bg-purple-500'
            }`}></div>
            <div className="flex-1">
              <p className="text-sm font-medium text-gray-900 dark:text-white">{activity.action}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{timeAgo(activity.time)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { dashboardSummary, fetchDashboardSummary } = useAnalyticsStore();
  const { lanterns, fetchLanterns } = useLanternStore();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      await Promise.all([fetchDashboardSummary(), fetchLanterns()]);
      setLoading(false);
    };
    loadData();

    // Refresh every 30 seconds
    const interval = setInterval(loadData, 30000);
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  const total = dashboardSummary?.total_lanterns || 0;
  const online = dashboardSummary?.online_count || 0;
  const offline = dashboardSummary?.offline_count || 0;
  const avgBrightness = dashboardSummary?.avg_brightness || 0;
  const totalPower = dashboardSummary?.total_power || 0;

  return (
    <div className="space-y-8 p-8">
      {/* Page Header */}
      <div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">Dashboard</h1>
        <p className="text-gray-600 dark:text-gray-400">Real-time monitoring of your lighting system</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-6">
        <StatCard 
          title="Total Lanterns" 
          value={total} 
          icon="💡"
          color="blue"
          trend={{ positive: true, percent: 5 }}
        />
        <StatCard 
          title="Online" 
          value={online} 
          icon="✅"
          color="green"
          trend={{ positive: true, percent: 2 }}
        />
        <StatCard 
          title="Offline" 
          value={offline} 
          icon="❌"
          color="orange"
          trend={{ positive: false, percent: 1 }}
        />
        <StatCard 
          title="Avg Brightness" 
          value={formatBrightness(avgBrightness)} 
          icon="🌟"
          color="purple"
        />
        <StatCard 
          title="Total Power" 
          value={formatPower(totalPower)} 
          icon="⚡"
          color="orange"
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <EnergyChart />
        </div>
        <StatusChart online={online} offline={offline} error={0} />
      </div>

      {/* Second Row Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <BrightnessChart />
        <RecentActivities />
      </div>

      {/* Alert Section */}
      <div className="bg-gradient-to-r from-yellow-50 to-orange-50 dark:from-yellow-900 dark:to-orange-900 rounded-xl p-6 border border-yellow-200 dark:border-yellow-700">
        <div className="flex items-start gap-4">
          <span className="text-3xl">⚠️</span>
          <div className="flex-1">
            <h3 className="font-bold text-gray-900 dark:text-white mb-1">System Alert</h3>
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {offline} lanterns are currently offline. Review and take action in the <strong>Alerts</strong> section.
            </p>
          </div>
          <button className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-medium transition">
            View Details
          </button>
        </div>
      </div>
    </div>
  );
}
