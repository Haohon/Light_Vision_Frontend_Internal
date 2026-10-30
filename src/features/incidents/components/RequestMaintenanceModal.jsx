/* eslint-disable react/prop-types */
import { useState } from 'react';
import { PRIORITY_META, PRIORITY_OPTIONS } from '../../maintenance/maintenanceConstants';
import { useMaintenanceCrews } from '../../maintenance/hooks/useMaintenanceData';
import {
  Button,
  Dialog,
  Field,
  inputClass,
  textareaClass,
  textSecondary,
} from '../../maintenance/components/maintenanceUi';

/*
 * Raise a maintenance ticket from an incident. The ticket goes to the shared
 * Maintenance board and stays linked to the incident.
 */
export default function RequestMaintenanceModal({ incident, onClose, onSubmit, isSubmitting }) {
  const crewsQuery = useMaintenanceCrews();
  const crews = crewsQuery.data || [];
  const [title, setTitle] = useState(incident?.fault_title || 'Field check');
  const [priority, setPriority] = useState(incident?.severity === 'CRITICAL' ? 'P1' : 'P2');
  const [crewId, setCrewId] = useState('');
  const [notes, setNotes] = useState('');

  if (!incident) return null;

  const submit = (event) => {
    event.preventDefault();
    onSubmit({
      title: title.trim() || 'Field check',
      priority,
      crew_id: crewId ? Number(crewId) : null,
      team_name: crews.find((c) => String(c.id) === crewId)?.name || null,
      notes: notes.trim() || null,
      incident_id: incident.incident_id,
      asset_ids: (incident.members || []).map((m) => m.node_id).filter(Boolean),
      parlimen: incident.parlimen_name,
      group_id: incident.group_id,
    });
  };

  return (
    <Dialog
      title="Request maintenance"
      description={`Creates a ticket on the Maintenance board, linked to ${incident.incident_id}.`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            tone="primary"
            type="submit"
            form="request-maintenance-form"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Creating…' : 'Create ticket'}
          </Button>
        </>
      }
    >
      <form id="request-maintenance-form" onSubmit={submit} className="grid gap-4">
        <p className={`text-sm ${textSecondary}`}>
          {incident.parlimen_name}
          {incident.group_name || incident.group_id
            ? ` · ${incident.group_name || incident.group_id}`
            : ''}
          {incident.affected_current
            ? ` · ${incident.affected_current} affected lantern${incident.affected_current === 1 ? '' : 's'}`
            : ''}
        </p>
        <Field label="What needs doing?" htmlFor="request-title">
          <input
            id="request-title"
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Priority" htmlFor="request-priority">
          <select
            id="request-priority"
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
              : 'No crews yet. Create one on the Maintenance page.'
          }
          htmlFor="request-crew"
        >
          <select
            id="request-crew"
            className={inputClass}
            value={crewId}
            onChange={(e) => setCrewId(e.target.value)}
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
        <Field label="Notes for the crew (optional)" htmlFor="request-notes">
          <textarea
            id="request-notes"
            rows={3}
            className={textareaClass}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Safety notes, access details"
          />
        </Field>
      </form>
    </Dialog>
  );
}
