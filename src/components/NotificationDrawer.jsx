/* eslint-disable react/prop-types */
import { Bell, CheckCheck, RefreshCw, X } from 'lucide-react';
import { useEffect } from 'react';
import useNotifications from '../hooks/useNotifications';
import {
  loadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notifications';

const tone = {
  critical: 'border-rose-500/35 bg-rose-500/10 text-rose-300',
  warning: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  info: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300',
};

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-MY', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function targetText(target = {}) {
  return target.lantern_id || target.node_id || target.eui64 || target.otbr_id || target.group_id || 'System';
}

export default function NotificationDrawer({ open, onClose, onOpenCenter }) {
  const snapshot = useNotifications();

  useEffect(() => {
    if (!open) return undefined;
    loadNotifications({ force: true });
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  return (
    <>
      <button
        type="button"
        aria-label="Close notifications"
        onClick={onClose}
        className={`fixed inset-0 z-[80] bg-slate-950/75 transition-opacity duration-300 ${
          open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />
      <aside
        className={`fixed bottom-0 right-0 top-0 z-[90] flex w-full max-w-[390px] flex-col border-l border-slate-700 bg-[#050b14] text-white shadow-2xl shadow-black transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
        aria-hidden={!open}
        aria-label="Events and alerts"
      >
        <header className="flex items-start justify-between border-b border-slate-800 bg-[#080f1a] px-5 py-5">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#2b2616] text-amber-400">
              <Bell className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-black">Events &amp; Alerts</h2>
              <p className="text-xs font-semibold text-slate-400">Live operations inbox</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-xl border border-slate-800 bg-[#111827] text-slate-400 transition hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex items-center gap-2 border-b border-slate-800 bg-[#080f1a] p-3">
          <button type="button" onClick={() => loadNotifications({ force: true })} className="flex h-9 items-center gap-2 rounded-xl border border-slate-800 bg-[#111827] px-3 text-xs font-black text-slate-300 transition hover:bg-slate-800 hover:text-white">
            <RefreshCw className={`h-3.5 w-3.5 ${snapshot.loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button type="button" onClick={markAllNotificationsRead} disabled={!snapshot.stats.unreadAlerts} className="flex h-9 items-center gap-2 rounded-xl border border-slate-800 bg-[#111827] px-3 text-xs font-black text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40">
            <CheckCheck className="h-3.5 w-3.5" />
            Mark all read
          </button>
          <button type="button" onClick={onOpenCenter} className="ml-auto h-9 rounded-xl bg-amber-400 px-3 text-xs font-black text-slate-950 transition hover:bg-amber-300">
            Open center
          </button>
        </div>

        <div className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#050b14] p-3">
          {snapshot.loading && !snapshot.items.length && (
            <div className="py-12 text-center text-sm font-semibold text-slate-400">Loading alerts and events…</div>
          )}
          {snapshot.error && !snapshot.items.length && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">{snapshot.error}</div>
          )}
          {!snapshot.loading && !snapshot.error && !snapshot.items.length && (
            <div className="py-12 text-center text-sm font-semibold text-slate-400">No alerts or events yet.</div>
          )}
          {snapshot.items.slice(0, 30).map((item) => (
            <article key={item.key} className={`rounded-2xl border p-4 transition ${item.read ? 'border-slate-700 bg-[#111827]' : 'border-cyan-500 bg-[#082330] shadow-lg shadow-cyan-950/40'}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {!item.read && <span className="h-2 w-2 animate-pulse rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.9)]" />}
                  <span className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-400">{item.kind}</span>
                </div>
                <span className={`rounded-full border px-2 py-1 text-[8px] font-black uppercase ${tone[item.severity] || tone.info}`}>{item.severity}</span>
              </div>
              <h3 className="break-words text-sm font-black text-white">{item.title}</h3>
              <p className="mt-1 break-words text-xs font-medium leading-5 text-slate-400">{item.message}</p>
              <div className="mt-3 flex items-center justify-between gap-3 text-[10px] font-bold text-slate-500">
                <span className="truncate">{targetText(item.target)}</span>
                <time className="shrink-0">{formatTime(item.createdAt)}</time>
              </div>
              {item.kind === 'alert' && (
                <button type="button" disabled={item.read} onClick={() => markNotificationRead(item.key)} className="mt-3 w-full rounded-lg border border-slate-700 bg-[#182333] px-3 py-2 text-[10px] font-black uppercase tracking-wide text-slate-300 transition hover:bg-slate-700 hover:text-white disabled:cursor-default disabled:opacity-60">
                  {item.read ? 'Read' : 'Acknowledge locally'}
                </button>
              )}
            </article>
          ))}
        </div>
      </aside>
    </>
  );
}
