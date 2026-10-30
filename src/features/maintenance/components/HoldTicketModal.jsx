/* eslint-disable react/prop-types */
import { useState } from 'react';
import { HOLD_REASONS } from '../maintenanceConstants';
import { Button, Dialog, Field, textareaClass, textPrimary } from './maintenanceUi';

export default function HoldTicketModal({ ticket, onClose, onSubmit, isSubmitting }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  return (
    <Dialog
      title="Put on hold"
      description={`${ticket.ticket_no} · ${ticket.title}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            tone="primary"
            disabled={!reason || isSubmitting}
            onClick={() => onSubmit({ reason, note })}
          >
            {isSubmitting ? 'Saving…' : 'Put on hold'}
          </Button>
        </>
      }
    >
      <fieldset className="grid gap-2">
        <legend className={`mb-2 text-sm font-medium ${textPrimary}`}>
          Why is the work blocked?
        </legend>
        {HOLD_REASONS.map((option) => (
          <label
            key={option.id}
            className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm ${
              reason === option.id
                ? 'border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-400 dark:bg-sky-400/10 dark:text-sky-100'
                : 'border-slate-200 text-slate-800 hover:bg-slate-50 dark:border-[#2a3756] dark:text-slate-100 dark:hover:bg-[#1a2540]'
            }`}
          >
            <input
              type="radio"
              name="hold-reason"
              value={option.id}
              checked={reason === option.id}
              onChange={() => setReason(option.id)}
              className="h-4 w-4 accent-sky-600"
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <div className="mt-4">
        <Field label="Note (optional)" htmlFor="hold-note">
          <textarea
            id="hold-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={textareaClass}
            placeholder="For example: driver ordered, arriving Friday"
          />
        </Field>
      </div>
    </Dialog>
  );
}
