/* eslint-disable react/prop-types */
import { Bell, CheckCheck, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import useNotifications from '../hooks/useNotifications';
import {
  loadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notifications';

const tone = {
  critical:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-300',
  warning:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-300',
  info: 'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-500/35 dark:bg-cyan-500/10 dark:text-cyan-300',
};

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const now = Date.now();
  const time = Math.min(date.getTime(), now);
  return new Date(time).toLocaleString('en-MY', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function targetText(target = {}) {
  const device = target.lantern_id || target.node_id || target.eui64 || target.otbr_id;
  if (target.parlimen && target.group_id) return `${target.parlimen} · ${target.group_id}`;
  return device || target.group_id || target.parlimen || 'System';
}

export default function NotificationDrawer({ open, onClose, onOpenCenter }) {
  const snapshot = useNotifications();
  const drawerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    loadNotifications({ force: true });
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    if (open) return;
    if (drawerRef.current?.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-label="Close notifications"
        onClick={onClose}
        tabIndex={open ? 0 : -1}
        className={`fixed inset-0 z-[80] bg-slate-950/75 transition-opacity duration-300 ${
          open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />
      <aside
        ref={drawerRef}
        className={`fixed bottom-0 right-0 top-0 z-[90] flex w-full max-w-[390px] flex-col border-l border-slate-200 dark:border-slate-700 bg-white dark:bg-[#050b14] text-slate-900 dark:text-white shadow-2xl shadow-black/10 dark:shadow-black transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
        inert={open ? undefined : ''}
        aria-label="Events and alerts"
      >
        <header className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080f1a] px-5 py-5">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-100 dark:bg-[#2b2616] text-amber-600 dark:text-amber-400">
              <Bell className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white">
                Events &amp; Alerts
              </h2>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Live operations inbox
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-500 dark:text-slate-400 transition hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080f1a] p-3">
          <button
            type="button"
            onClick={() => loadNotifications({ force: true })}
            className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 text-xs font-black text-slate-600 dark:text-slate-300 transition hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${snapshot.loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={markAllNotificationsRead}
            disabled={!snapshot.stats.unreadAlerts}
            className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 text-xs font-black text-slate-600 dark:text-slate-300 transition hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark all read
          </button>
          <button
            type="button"
            onClick={onOpenCenter}
            className="ml-auto h-9 rounded-xl bg-amber-400 px-3 text-xs font-black text-slate-950 transition hover:bg-amber-300"
          >
            Open center
          </button>
        </div>

        <div className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto bg-white dark:bg-[#050b14] p-3">
          {snapshot.loading && !snapshot.items.length && (
            <div className="py-12 text-center text-sm font-semibold text-slate-500 dark:text-slate-400">
              Loading alerts and events…
            </div>
          )}
          {snapshot.error && !snapshot.items.length && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200">
              {snapshot.error}
            </div>
          )}
          {!snapshot.loading && !snapshot.error && !snapshot.items.length && (
            <div className="py-12 text-center text-sm font-semibold text-slate-500 dark:text-slate-400">
              No alerts or events yet.
            </div>
          )}
          {snapshot.items.slice(0, 30).map((item) => (
            <article
              key={item.key}
              className={`rounded-2xl border p-4 transition ${item.read ? 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-[#111827]' : 'border-cyan-200 bg-cyan-50 dark:border-cyan-500 dark:bg-[#082330] shadow-lg shadow-cyan-950/5'}`}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {!item.read && (
                    <span className="h-2 w-2 animate-pulse rounded-full bg-cyan-500 dark:bg-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.6)] dark:shadow-[0_0_10px_rgba(34,211,238,0.9)]" />
                  )}
                  <span className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                    {item.kind}
                  </span>
                </div>
                <span
                  className={`rounded-full border px-2 py-1 text-[8px] font-black uppercase ${tone[item.severity] || tone.info}`}
                >
                  {item.severity}
                </span>
              </div>
              <h3 className="break-words text-sm font-black text-slate-900 dark:text-white">
                {item.title}
              </h3>
              <p className="mt-1 break-words text-xs font-medium leading-5 text-slate-600 dark:text-slate-400">
                {item.message}
              </p>
              <div className="mt-3 flex items-center justify-between gap-3 text-[10px] font-bold text-slate-500 dark:text-slate-500">
                <span className="truncate">{targetText(item.target)}</span>
                <time className="shrink-0">{formatTime(item.createdAt)}</time>
              </div>
              {item.kind === 'alert' && (
                <button
                  type="button"
                  disabled={item.read}
                  onClick={() => markNotificationRead(item.key)}
                  className="mt-3 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#182333] px-3 py-2 text-[10px] font-black uppercase tracking-wide text-slate-600 dark:text-slate-300 transition hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white disabled:cursor-default disabled:opacity-60"
                >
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
