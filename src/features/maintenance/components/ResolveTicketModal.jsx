/* eslint-disable react/prop-types */
import { useState } from 'react';
import { RESOLVE_OUTCOMES } from '../maintenanceConstants';
import { Button, Dialog, Field, textareaClass, textMuted, textPrimary } from './maintenanceUi';

export default function ResolveTicketModal({ ticket, onClose, onSubmit, isSubmitting }) {
  const [outcome, setOutcome] = useState('repaired');
  const [note, setNote] = useState('');
  return (
    <Dialog
      title="Close ticket"
      description={`${ticket.ticket_no} · ${ticket.title}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            tone="success"
            disabled={isSubmitting}
            onClick={() => onSubmit({ outcome, note })}
          >
            {isSubmitting ? 'Saving…' : 'Close ticket'}
          </Button>
        </>
      }
    >
      <fieldset className="grid gap-2">
        <legend className={`mb-2 text-sm font-medium ${textPrimary}`}>How did the work end?</legend>
        {RESOLVE_OUTCOMES.map((option) => (
          <label
            key={option.id}
            className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 ${
              outcome === option.id
                ? 'border-emerald-500 bg-emerald-50 dark:border-emerald-400 dark:bg-emerald-400/10'
                : 'border-slate-200 hover:bg-slate-50 dark:border-[#2a3756] dark:hover:bg-[#1a2540]'
            }`}
          >
            <input
              type="radio"
              name="resolve-outcome"
              value={option.id}
              checked={outcome === option.id}
              onChange={() => setOutcome(option.id)}
              className="mt-0.5 h-4 w-4 accent-emerald-600"
            />
            <span>
              <span className={`block text-sm font-medium ${textPrimary}`}>{option.label}</span>
              <span className={`block text-[13px] ${textMuted}`}>{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="mt-4">
        <Field label="What was done (optional)" htmlFor="resolve-note">
          <textarea
            id="resolve-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={textareaClass}
            placeholder="For example: replaced the LED driver and tested at night"
          />
        </Field>
      </div>
    </Dialog>
  );
}
