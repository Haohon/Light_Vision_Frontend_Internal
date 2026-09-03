/* eslint-disable react/prop-types */
import { useState } from 'react';
import { PauseCircle, X, AlertTriangle } from 'lucide-react';
import { HOLD_REASONS } from '../maintenanceConstants';

export default function HoldTicketModal({ ticket, onClose, onHold, isSubmitting }) {
  const [holdReason, setHoldReason] = useState('ACCESS_RESTRICTED');
  const [notes, setNotes] = useState('');

  if (!ticket) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onHold({
      hold_reason: holdReason,
      note: notes.trim(),
      actor: 'Technician',
    });
  };

  return (
    <div className="fixed inset-0 z-[150] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#0b1728] dark:text-white">
        <header className="flex items-center justify-between border-b border-slate-200 p-5 dark:border-white/10">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/10 text-amber-500">
              <PauseCircle className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-black">Put Ticket On Hold</h3>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Ticket {ticket.ticket_id || ticket.id}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400">
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Mandatory Hold Reason (Spec §8)
            </label>
            <select
              value={holdReason}
              onChange={(e) => setHoldReason(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
            >
              {HOLD_REASONS.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Blocker Explanation / Expected Resume
            </label>
            <textarea
              rows={3}
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-medium outline-none transition focus:border-amber-400 dark:border-white/10 dark:bg-[#07111f]"
              placeholder="Explain why work is paused and next action required."
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-[11px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              The hold duration will be excluded from active repair time calculations. Linked incidents will display ON_HOLD.
            </span>
          </div>

          <footer className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-xl px-4 text-xs font-bold text-slate-500"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex h-10 items-center gap-2 rounded-xl bg-amber-500 px-5 text-xs font-black text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              <PauseCircle className="h-4 w-4" />
              Confirm Hold
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
