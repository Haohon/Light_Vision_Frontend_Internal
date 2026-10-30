/* eslint-disable react/prop-types */
import { useMemo, useState } from 'react';
import { PRIORITY_META, PRIORITY_OPTIONS } from '../maintenanceConstants';
import {
  Button,
  Dialog,
  Field,
  inputClass,
  textareaClass,
  textMuted,
  textPrimary,
} from './maintenanceUi';

/*
 * A ticket raised by hand, for work the rule engine does not detect (a broken
 * pole door, a request from the council). Only the description is required.
 */
export default function CreateTicketModal({ crews = [], onClose, onSubmit, isSubmitting }) {
  const [title, setTitle] = useState('');
  const [lantern, setLantern] = useState('');
  const [street, setStreet] = useState('');
  const [priority, setPriority] = useState('P2');
  const [crewId, setCrewId] = useState('');
  const [memberIds, setMemberIds] = useState([]);
  const [description, setDescription] = useState('');
  const crew = useMemo(
    () => crews.find((c) => String(c.id) === String(crewId)) || null,
    [crews, crewId],
  );

  const toggleMember = (id) =>
    setMemberIds((current) =>
      current.includes(id) ? current.filter((m) => m !== id) : [...current, id],
    );
  const submit = (event) => {
    event.preventDefault();
    if (!title.trim()) return;
    onSubmit({
      title: title.trim(),
      lantern: lantern.trim() || null,
      group_id: street.trim() || null,
      priority,
      crew_id: crew ? crew.id : null,
      member_ids: crew ? memberIds : [],
      description: description.trim() || null,
    });
  };

  return (
    <Dialog
      title="New ticket"
      description="For work the system does not detect on its own. Faults the rule engine confirms get a ticket automatically."
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            tone="primary"
            type="submit"
            form="create-ticket-form"
            disabled={!title.trim() || isSubmitting}
          >
            {isSubmitting ? 'Creating…' : 'Create ticket'}
          </Button>
        </>
      }
    >
      <form id="create-ticket-form" onSubmit={submit} className="grid gap-4">
        <Field label="What needs doing?" htmlFor="ticket-title">
          <input
            id="ticket-title"
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="For example: pole door missing"
            autoFocus
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Lantern or node ID"
            hint="Optional. Fills in the street and parliament."
            htmlFor="ticket-lantern"
          >
            <input
              id="ticket-lantern"
              className={inputClass}
              value={lantern}
              onChange={(e) => setLantern(e.target.value)}
              placeholder="For example: BF0B"
            />
          </Field>
          <Field label="Street / group" hint="Optional" htmlFor="ticket-street">
            <input
              id="ticket-street"
              className={inputClass}
              value={street}
              onChange={(e) => setStreet(e.target.value)}
              placeholder="For example: SP_JKLM"
            />
          </Field>
        </div>
        <Field label="Priority" htmlFor="ticket-priority">
          <select
            id="ticket-priority"
            className={inputClass}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Crew"
          hint={
            crews.length
              ? 'Optional. You can assign it later.'
              : 'No crews yet. Create one in the Crews tab.'
          }
          htmlFor="ticket-crew"
        >
          <select
            id="ticket-crew"
            className={inputClass}
            value={crewId}
            onChange={(e) => {
              setCrewId(e.target.value);
              setMemberIds([]);
            }}
            disabled={!crews.length}
          >
            <option value="">Not assigned</option>
            {crews.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        {crew && crew.members.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className={`mb-1 text-sm font-medium ${textPrimary}`}>Who is going?</legend>
            <div className="flex flex-wrap gap-2">
              {crew.members.map((member) => (
                <label
                  key={member.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${memberIds.includes(member.id) ? 'border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-400 dark:bg-sky-400/10 dark:text-sky-100' : 'border-slate-200 text-slate-800 dark:border-[#2a3756] dark:text-slate-100'}`}
                >
                  <input
                    type="checkbox"
                    checked={memberIds.includes(member.id)}
                    onChange={() => toggleMember(member.id)}
                    className="h-4 w-4 accent-sky-600"
                  />
                  {member.name}
                  {member.role && <span className={`text-[13px] ${textMuted}`}>{member.role}</span>}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <Field label="Details (optional)" htmlFor="ticket-description">
          <textarea
            id="ticket-description"
            rows={3}
            className={textareaClass}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Anything the crew should know"
          />
        </Field>
      </form>
    </Dialog>
  );
}
