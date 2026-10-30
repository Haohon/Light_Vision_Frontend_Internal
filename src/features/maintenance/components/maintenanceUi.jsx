/* eslint-disable react/prop-types */
import { useEffect } from 'react';
import { X } from 'lucide-react';
import { PRIORITY_META, crewColor } from '../maintenanceConstants';
import { initials } from '../maintenanceUtils';

/*
 * Shared pieces of the Maintenance page.
 *
 * Colours are written as a light value plus a dark: value. White text on a
 * coloured button is text-[#fff] rather than text-white, because the global
 * light theme (index.css, .theme-light) repaints .text-white to near-black.
 */

export const surface = 'border border-slate-200 bg-white dark:border-[#26334d] dark:bg-[#131c2e]';
export const textPrimary = 'text-slate-900 dark:text-slate-50';
export const textSecondary = 'text-slate-600 dark:text-slate-300';
export const textMuted = 'text-slate-500 dark:text-slate-400';
const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#0b111c]';

const BUTTON_TONES = {
  primary: 'bg-sky-600 text-[#fff] hover:bg-sky-700 disabled:bg-sky-600/50',
  secondary:
    'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-[#34425e] dark:bg-[#1a2540] dark:text-slate-100 dark:hover:bg-[#22304f]',
  danger:
    'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-400/40 dark:bg-transparent dark:text-rose-300 dark:hover:bg-rose-400/10',
  success: 'bg-emerald-600 text-[#fff] hover:bg-emerald-700 disabled:bg-emerald-600/50',
  ghost: 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#1a2540]',
};

export function Button({ tone = 'secondary', size = 'md', className = '', children, ...props }) {
  const sizing = size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm';
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${sizing} ${BUTTON_TONES[tone]} ${focusRing} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

const PRIORITY_TONES = {
  P1: 'bg-rose-600 text-[#fff]',
  P2: 'bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-300 dark:bg-amber-400/15 dark:text-amber-100 dark:ring-amber-400/40',
  P3: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300 dark:bg-slate-400/10 dark:text-slate-200 dark:ring-slate-400/30',
};

export function PriorityBadge({ priority }) {
  const meta = PRIORITY_META[priority] || PRIORITY_META.P2;
  return (
    <span
      className={`inline-flex h-6 items-center rounded-md px-2 text-xs font-semibold ${PRIORITY_TONES[priority] || PRIORITY_TONES.P2}`}
    >
      {meta.label}
    </span>
  );
}

export function SourceBadge({ source }) {
  return (
    <span className="inline-flex h-6 items-center rounded-md bg-slate-100 px-2 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200 dark:bg-[#1a2540] dark:text-slate-300 dark:ring-[#2c3a57]">
      {source === 'auto' ? 'Auto' : 'Manual'}
    </span>
  );
}

export function CrewChip({ crew, members = [] }) {
  if (!crew) {
    return <span className={`text-[13px] ${textMuted}`}>Not assigned</span>;
  }
  const color = crewColor(crew.color);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        className={`inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[13px] font-medium ring-1 ring-inset ${color.chip}`}
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${color.dot}`} aria-hidden="true" />
        <span className="truncate">{crew.name}</span>
      </span>
      {members.length > 0 && (
        <span
          className="flex gap-1"
          aria-label={members.map((m) => m.name).join(', ')}
          title={members.map((m) => m.name).join(', ')}
        >
          {members.slice(0, 3).map((member) => (
            <span
              key={member.id}
              className="grid h-6 w-6 place-items-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-700 dark:bg-[#2a3756] dark:text-slate-100"
            >
              {initials(member.name)}
            </span>
          ))}
          {members.length > 3 && (
            <span className="grid h-6 w-6 place-items-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-700 dark:bg-[#2a3756] dark:text-slate-100">
              +{members.length - 3}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export function Field({ label, hint, htmlFor, children }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className={`text-sm font-medium ${textPrimary}`}>
        {label}
      </label>
      {children}
      {hint && <p className={`text-[13px] ${textMuted}`}>{hint}</p>}
    </div>
  );
}

export const inputClass = `h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-[#34425e] dark:bg-[#0f1726] dark:text-slate-50 dark:placeholder:text-slate-500 ${focusRing}`;
export const textareaClass = `w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 dark:border-[#34425e] dark:bg-[#0f1726] dark:text-slate-50 dark:placeholder:text-slate-500 ${focusRing}`;

// A centred dialog. Escape and a click on the backdrop close it.
export function Dialog({ title, description, onClose, children, footer, width = 'max-w-lg' }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[160] grid place-items-center bg-slate-900/50 p-4 dark:bg-black/60"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${width} rounded-xl shadow-xl ${surface}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-[#26334d]">
          <div className="min-w-0">
            <h2 className={`text-lg font-semibold ${textPrimary}`}>{title}</h2>
            {description && <p className={`mt-1 text-sm ${textSecondary}`}>{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`rounded-md p-1.5 ${textMuted} hover:bg-slate-100 dark:hover:bg-[#1a2540] ${focusRing}`}
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-[#26334d]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
