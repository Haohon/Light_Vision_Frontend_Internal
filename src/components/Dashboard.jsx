// src/components/Dashboard.jsx
import React, { useState, useEffect } from 'react';
import { fetchDashboardStats } from '../services/api';
import { Zap, AlertTriangle, Lightbulb, TrendingUp } from 'lucide-react';

export default function Dashboard() {
  const [lanterns, setLanterns] = useState([]);
  
  useEffect(() => {
    const getData = async () => {
      const data = await fetchDashboardStats();
      setLanterns(data);
    };
    getData();
  }, []);

  return (
    <div className="p-8 h-full bg-slate-950 text-white overflow-auto rounded-2xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold bg-gradient-to-r from-cyan-400 to-blue-500 bg-clip-text text-transparent">
          System Analytics
        </h1>
        <p className="text-slate-400 mt-2">Real-time telemetry from s5-main-server</p>
      </div>

      {/* Modern KPI Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <GlassCard 
          icon={<Lightbulb className="w-6 h-6 text-cyan-400" />}
          title="Commissioned Lanterns" 
          value={lanterns.length || '...'} 
        />
        <GlassCard 
          icon={<Zap className="w-6 h-6 text-yellow-400" />}
          title="Active Power Draw" 
          value="4.2 MW" 
          subtitle="System wide estimate"
        />
        <GlassCard 
          icon={<AlertTriangle className="w-6 h-6 text-red-400" />}
          title="Fault Alerts" 
          value="0" 
          border="border-red-500/30"
        />
      </div>

      {/* Dark Mode Data Table */}
      <div className="bg-slate-900 border border-white/5 rounded-2xl overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-white/5 bg-slate-800/50">
          <h3 className="font-semibold text-slate-200">Recent API Activity</h3>
        </div>
        <div className="p-6">
          {lanterns.length > 0 ? (
            <p className="text-cyan-400 font-mono text-sm">✅ Successfully pulled {lanterns.length} rows from PostgreSQL via Express API.</p>
          ) : (
            <p className="text-slate-500 font-mono text-sm animate-pulse">Waiting for backend data on port 8282...</p>
          )}
        </div>
      </div>
    </div>
  );
}

// Reusable Glass UI Component
function GlassCard({ title, value, icon, subtitle, border = "border-white/10" }) {
  return (
    <div className={`bg-slate-900/80 backdrop-blur-lg border ${border} p-6 rounded-2xl shadow-xl hover:shadow-cyan-500/10 transition-all duration-300`}>
      <div className="flex justify-between items-start mb-4">
        <div className="p-3 bg-slate-800 rounded-xl border border-white/5">{icon}</div>
        {subtitle && <span className="text-xs text-slate-500 font-medium bg-slate-800 px-2 py-1 rounded-md">{subtitle}</span>}
      </div>
      <div>
        <h4 className="text-slate-400 text-sm font-medium mb-1">{title}</h4>
        <div className="text-4xl font-bold text-white">{value}</div>
      </div>
    </div>
  );
}