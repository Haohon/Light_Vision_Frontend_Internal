import { useEffect, useMemo, useState } from 'react';
import { Clock, TrendingUp, Zap, AlertTriangle, Calendar } from 'lucide-react';
import { generateMorningReport, getMorningAnalytics, analyzeHeartbeatsByState, isInTimeWindow } from '../utils/analyticsInterpreter';

/**
 * Morning Analytics Panel
 * Shows what happened during selected time window
 * 
 * Per Guide: "Every morning, the operator should be able to answer:
 * which lanterns operated normally last night, which were OFF, which were DIM,
 * which had faults, which lost heartbeat, and how much energy was consumed"
 */
export default function MorningAnalyticsPanel({ heartbeatHistory = [] }) {
  const [report, setReport] = useState(null);
  const [selectedRange, setSelectedRange] = useState('today');
  const [customStartDate, setCustomStartDate] = useState(null);
  const [customEndDate, setCustomEndDate] = useState(null);

  // Determine time window based on selected range
  const timeWindow = useMemo(() => {
    const now = new Date();
    
    switch (selectedRange) {
      case 'today': {
        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        const end = new Date(now);
        end.setHours(23, 59, 59, 999);
        return { start, end, label: 'Today' };
      }
      case '7days': {
        const start = new Date(now);
        start.setDate(start.getDate() - 7);
        start.setHours(0, 0, 0, 0);
        const end = new Date(now);
        end.setHours(23, 59, 59, 999);
        return { start, end, label: 'Last 7 Days' };
      }
      case '30days': {
        const start = new Date(now);
        start.setDate(start.getDate() - 30);
        start.setHours(0, 0, 0, 0);
        const end = new Date(now);
        end.setHours(23, 59, 59, 999);
        return { start, end, label: 'Last 30 Days' };
      }
      case 'custom': {
        if (customStartDate && customEndDate) {
          const start = new Date(customStartDate);
          start.setHours(0, 0, 0, 0);
          const end = new Date(customEndDate);
          end.setHours(23, 59, 59, 999);
          return { start, end, label: `${start.toDateString()} - ${end.toDateString()}` };
        }
        // Fallback to today if custom dates not set
        const start = new Date(now);
        start.setHours(0, 0, 0, 0);
        const end = new Date(now);
        end.setHours(23, 59, 59, 999);
        return { start, end, label: 'Today' };
      }
      default:
        return null;
    }
  }, [selectedRange, customStartDate, customEndDate]);

  // Update report when time window changes
  useEffect(() => {
    if (heartbeatHistory.length > 0 && timeWindow) {
      const metrics = analyzeHeartbeatsByState(heartbeatHistory, timeWindow.start, timeWindow.end);
      
      const activeCount = metrics.ON + metrics.DIM;
      const issueCount = metrics.FAULT + metrics.UNKNOWN;
      const totalInWindow = metrics.total;
      
      const health = totalInWindow > 0 
        ? Math.round((activeCount / totalInWindow) * 100)
        : 0;

      setReport({
        timeWindow,
        metrics,
        analysis: {
          activeCount,
          offCount: metrics.OFF,
          faultCount: metrics.FAULT,
          unknownCount: metrics.UNKNOWN,
          healthPercentage: health,
          summary: totalInWindow > 0
            ? `During ${timeWindow.label}: ${activeCount}/${totalInWindow} lanterns active, ${metrics.OFF} off, ${metrics.FAULT} faults, ${metrics.UNKNOWN} offline`
            : `No data for ${timeWindow.label}`
        },
        morningQuestions: {
          operatedNormally: `${metrics.ON} lanterns were ON, ${metrics.DIM} were DIM`,
          werOff: `${metrics.OFF} lanterns were intentionally OFF`,
          hadFaults: `${metrics.FAULT} lanterns reported errors`,
          lostHeartbeat: `${metrics.UNKNOWN} lanterns were offline/unknown`,
        }
      });
    }
  }, [heartbeatHistory, timeWindow]);

  if (!report) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <p className="text-sm text-slate-500 dark:text-slate-400">No analytics data available</p>
      </div>
    );
  }

  const { metrics, analysis, timeWindow: tw } = report;

  return (
    <div className="space-y-4">
      {/* HEADER WITH DATE RANGE SELECTOR */}
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/30 dark:bg-blue-950/20">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h3 className="font-bold text-slate-900 dark:text-white">Analytics Report</h3>
          </div>
          
          {/* DATE RANGE BUTTONS */}
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'today', label: 'Today' },
              { key: '7days', label: '7 Days' },
              { key: '30days', label: '30 Days' },
              { key: 'custom', label: 'Custom' }
            ].map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setSelectedRange(key)}
                className={`px-3 py-1.5 rounded-md text-sm font-semibold transition-colors ${
                  selectedRange === key
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* CUSTOM DATE PICKER */}
          {selectedRange === 'custom' && (
            <div className="flex flex-col gap-2 pt-2 border-t border-blue-200 dark:border-blue-900/30">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <label className="text-sm font-semibold text-slate-900 dark:text-white">Date Range</label>
              </div>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={customStartDate ? customStartDate.split('T')[0] : ''}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white text-sm"
                />
                <span className="self-center text-slate-600 dark:text-slate-400">to</span>
                <input
                  type="date"
                  value={customEndDate ? customEndDate.split('T')[0] : ''}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white text-sm"
                />
              </div>
            </div>
          )}

          <p className="text-sm text-slate-700 dark:text-slate-300">{tw.label}</p>
        </div>
      </div>

      {/* METRICS GRID */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* ON */}
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900/30 dark:bg-emerald-950/20">
          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">ON</p>
          <p className="mt-2 text-2xl font-black text-emerald-700 dark:text-emerald-300">{metrics.ON}</p>
        </div>

        {/* DIM */}
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/30 dark:bg-amber-950/20">
          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">DIM</p>
          <p className="mt-2 text-2xl font-black text-amber-700 dark:text-amber-300">{metrics.DIM}</p>
        </div>

        {/* OFF */}
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900/30 dark:bg-red-950/20">
          <p className="text-[11px] font-bold uppercase tracking-wide text-red-600 dark:text-red-400">OFF</p>
          <p className="mt-2 text-2xl font-black text-red-700 dark:text-red-300">{metrics.OFF}</p>
          <p className="mt-1 text-[10px] text-red-600 dark:text-red-400">(Intentional)</p>
        </div>

        {/* FAULT */}
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 dark:border-rose-900/30 dark:bg-rose-950/20">
          <p className="text-[11px] font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400">FAULT</p>
          <p className="mt-2 text-2xl font-black text-rose-700 dark:text-rose-300">{metrics.FAULT}</p>
        </div>

        {/* UNKNOWN */}
        <div className="rounded-lg border border-slate-300 bg-slate-100 p-3 dark:border-slate-700 dark:bg-slate-800">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">UNKNOWN</p>
          <p className="mt-2 text-2xl font-black text-slate-700 dark:text-slate-300">{metrics.UNKNOWN}</p>
          <p className="mt-1 text-[10px] text-slate-600 dark:text-slate-400">(No heartbeat)</p>
        </div>

        {/* TOTAL */}
        <div className="rounded-lg border border-cyan-200 bg-cyan-50 p-3 dark:border-cyan-900/30 dark:bg-cyan-950/20">
          <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-600 dark:text-cyan-400">Total</p>
          <p className="mt-2 text-2xl font-black text-cyan-700 dark:text-cyan-300">{metrics.total}</p>
        </div>
      </div>

      {/* STATE DISTRIBUTION PIE CHART */}
      {metrics.total > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-4">State Distribution</h4>
          
          {/* VISUAL BAR CHART */}
          <div className="space-y-3">
            {[
              { state: 'ON', count: metrics.ON, color: 'bg-emerald-500', label: 'On' },
              { state: 'DIM', count: metrics.DIM, color: 'bg-amber-500', label: 'Dim' },
              { state: 'OFF', count: metrics.OFF, color: 'bg-red-500', label: 'Off' },
              { state: 'FAULT', count: metrics.FAULT, color: 'bg-rose-600', label: 'Fault' },
              { state: 'UNKNOWN', count: metrics.UNKNOWN, color: 'bg-slate-400', label: 'Unknown' },
            ].map(({ state, count, color, label }) => {
              const percentage = Math.round((count / metrics.total) * 100);
              return (
                <div key={state}>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{label}</span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{count} ({percentage}%)</span>
                  </div>
                  <div className="h-2 bg-slate-200 rounded-full overflow-hidden dark:bg-slate-800">
                    <div className={`h-full ${color} transition-all`} style={{ width: `${percentage}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUMMARY */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
        <div className="space-y-3">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white mb-1">Health Score</p>
            <div className="flex items-center gap-2">
              <div className="flex-grow h-3 bg-slate-200 rounded-full overflow-hidden dark:bg-slate-800">
                <div 
                  className={`h-full transition-all ${
                    analysis.healthPercentage >= 90 ? 'bg-emerald-500' :
                    analysis.healthPercentage >= 50 ? 'bg-amber-500' :
                    'bg-red-500'
                  }`}
                  style={{ width: `${analysis.healthPercentage}%` }}
                />
              </div>
              <span className="text-sm font-bold text-slate-700 dark:text-slate-300 w-12 text-right">
                {analysis.healthPercentage}%
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Key Questions Answered:</p>
            <ul className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
              <li>✓ <strong>Operated normally:</strong> {analysis.operatedNormally}</li>
              <li>✓ <strong>Intentionally OFF:</strong> {analysis.werOff}</li>
              <li>✓ <strong>Had faults:</strong> {analysis.hadFaults}</li>
              <li>✓ <strong>Lost heartbeat:</strong> {analysis.lostHeartbeat}</li>
            </ul>
          </div>
        </div>
      </div>

      {/* CRITICAL NOTES */}
      {(metrics.FAULT > 0 || metrics.UNKNOWN > 0) && (
        <div className="rounded-lg border border-orange-200 bg-orange-50 p-4 dark:border-orange-900/30 dark:bg-orange-950/20">
          <div className="flex gap-3">
            <AlertTriangle className="h-5 w-5 text-orange-600 dark:text-orange-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-orange-900 dark:text-orange-100">Issues During {tw.label}</p>
              <ul className="mt-2 space-y-1 text-sm text-orange-800 dark:text-orange-200">
                {metrics.FAULT > 0 && <li>• {metrics.FAULT} lanterns reported faults - check error codes</li>}
                {metrics.UNKNOWN > 0 && <li>• {metrics.UNKNOWN} lanterns offline/unknown - check gateway connectivity</li>}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
