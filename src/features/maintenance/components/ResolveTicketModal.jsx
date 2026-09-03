/* eslint-disable react/prop-types */
import { useState } from 'react';
import { CheckCircle2, X, ShieldCheck } from 'lucide-react';
import {
  ROOT_CAUSE_TAXONOMY,
  CORRECTIVE_ACTION_TAXONOMY,
  TICKET_RESOLUTION_SOURCE,
} from '../maintenanceConstants';

export default function ResolveTicketModal({ ticket, onClose, onResolve, isSubmitting }) {
  const [rootCause, setRootCause] = useState('RC_LED_DRIVER_FAILURE');
  const [correctiveAction, setCorrectiveAction] = useState('ACT_REPLACED_DRIVER');
  const [resolutionSource, setResolutionSource] = useState(TICKET_RESOLUTION_SOURCE.FIELD_WORK_COMPLETED);
  const [notes, setNotes] = useState('');
  const [partNo, setPartNo] = useState('');
  const [serialBatch, setSerialBatch] = useState('');

  if (!ticket) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onResolve({
      root_cause_code: rootCause,
      corrective_action_code: correctiveAction,
      resolution_source: resolutionSource,
      notes: notes.trim(),
      part: partNo ? { part_no: partNo, serial_batch: serialBatch, qty: 1, action: 'INSTALLED' } : null,
      actor: 'Technician',
    });
  };

  return (
    <div className="fixed inset-0 z-[150] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#0b1728] dark:text-white">
        <header className="flex items-center justify-between border-b border-slate-200 p-5 dark:border-white/10">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500/10 text-emerald-500">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-black">Complete Maintenance Work</h3>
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
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Diagnosed Root Cause (Spec §8)
              </label>
              <select
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              >
                {ROOT_CAUSE_TAXONOMY.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Corrective Action Completed
              </label>
              <select
                value={correctiveAction}
                onChange={(e) => setCorrectiveAction(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              >
                {CORRECTIVE_ACTION_TAXONOMY.map((a) => (
                  <option key={a.id} value={a.id}>{a.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Ticket Resolution Source
            </label>
            <select
              value={resolutionSource}
              onChange={(e) => setResolutionSource(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
            >
              <option value="FIELD_WORK_COMPLETED">Field Work Completed & Tested</option>
              <option value="NO_FAULT_FOUND">No Fault Found / Transient Restored</option>
              <option value="SOURCE_INCIDENT_AUTO_RESOLVED">Source Incident Auto-Resolved Before Field Work</option>
              <option value="DUPLICATE_MERGED">Duplicate Work Order Merged</option>
              <option value="CANCELLED_BY_POLICY">Cancelled By Operational Policy</option>
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Replaced Part Number (Optional)
              </label>
              <input
                value={partNo}
                onChange={(e) => setPartNo(e.target.value)}
                placeholder="e.g. DRV-PHILIPS-150W"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
                Serial / Batch Number (Optional)
              </label>
              <input
                value={serialBatch}
                onChange={(e) => setSerialBatch(e.target.value)}
                placeholder="e.g. SN-2026-0819"
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#07111f]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
              Technician Field Completion Notes
            </label>
            <textarea
              rows={3}
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-medium outline-none transition focus:border-emerald-400 dark:border-white/10 dark:bg-[#07111f]"
              placeholder="Describe work performed, test readings, and site condition upon departure."
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-cyan-500/10 p-3 text-[11px] text-cyan-800 dark:text-cyan-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <strong>Non-Negotiable Rule (Spec §1):</strong> Marking this ticket RESOLVED completes the field work item. The linked Incident will automatically transition to <strong>MONITORING</strong> to verify technical recovery before final incident closure.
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
              className="flex h-10 items-center gap-2 rounded-xl bg-emerald-500 px-5 text-xs font-black text-white transition hover:bg-emerald-600 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              Complete & Resolve Work
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
