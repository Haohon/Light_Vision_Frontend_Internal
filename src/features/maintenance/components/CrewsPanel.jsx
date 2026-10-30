/* eslint-disable react/prop-types */
import { useState } from 'react';
import { Pencil, Phone, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import { CREW_COLOR_IDS, crewColor } from '../maintenanceConstants';
import { initials } from '../maintenanceUtils';
import {
  Button,
  Field,
  inputClass,
  surface,
  textMuted,
  textPrimary,
  textSecondary,
  textareaClass,
} from './maintenanceUi';

function ColorPicker({ value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Crew colour">
      {CREW_COLOR_IDS.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          aria-label={id}
          onClick={() => onChange(id)}
          className={`grid h-8 w-8 place-items-center rounded-full ring-offset-2 ring-offset-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:ring-offset-[#131c2e] ${value === id ? 'ring-2 ring-slate-900 dark:ring-slate-100' : ''}`}
        >
          <span className={`h-6 w-6 rounded-full ${crewColor(id).dot}`} />
        </button>
      ))}
    </div>
  );
}

function CrewForm({ initial = {}, submitLabel, onSubmit, onCancel, busy }) {
  const [name, setName] = useState(initial.name || '');
  const [description, setDescription] = useState(initial.description || '');
  const [color, setColor] = useState(initial.color || 'sky');
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim())
          onSubmit({ name: name.trim(), description: description.trim() || null, color });
      }}
    >
      <Field label="Crew name" htmlFor={`crew-name-${initial.id || 'new'}`}>
        <input
          id={`crew-name-${initial.id || 'new'}`}
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="For example: Seputeh night crew"
          autoFocus
        />
      </Field>
      <Field label="What this crew does (optional)" htmlFor={`crew-desc-${initial.id || 'new'}`}>
        <textarea
          id={`crew-desc-${initial.id || 'new'}`}
          rows={2}
          className={textareaClass}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="For example: lantern repairs, Seputeh and Lembah Pantai"
        />
      </Field>
      <Field label="Colour on the board">
        <ColorPicker value={color} onChange={setColor} />
      </Field>
      <div className="flex gap-2">
        <Button tone="primary" type="submit" disabled={!name.trim() || busy}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function MemberForm({ initial = {}, submitLabel, onSubmit, onCancel, busy }) {
  const [name, setName] = useState(initial.name || '');
  const [role, setRole] = useState(initial.role || '');
  const [phone, setPhone] = useState(initial.phone || '');
  const id = initial.id || 'new';
  return (
    <form
      className="grid gap-3 rounded-lg bg-slate-50 p-3 dark:bg-[#1a2540]"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim())
          onSubmit({ name: name.trim(), role: role.trim() || null, phone: phone.trim() || null });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name" htmlFor={`member-name-${id}`}>
          <input
            id={`member-name-${id}`}
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </Field>
        <Field label="Role" htmlFor={`member-role-${id}`}>
          <input
            id={`member-role-${id}`}
            className={inputClass}
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Electrician"
          />
        </Field>
        <Field label="Phone" htmlFor={`member-phone-${id}`}>
          <input
            id={`member-phone-${id}`}
            className={inputClass}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="012-345 6789"
            inputMode="tel"
          />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button tone="primary" size="sm" type="submit" disabled={!name.trim() || busy}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function CrewCard({ crew, canManage, actions, notify }) {
  const [mode, setMode] = useState(null); // 'edit' | 'add-member' | 'remove' | `member-<id>`
  const color = crewColor(crew.color);
  const run = async (mutation, variables, message) => {
    try {
      await mutation.mutateAsync(variables);
      notify(message, 'success');
      setMode(null);
    } catch (error) {
      notify(error?.body?.error || 'That change could not be saved.', 'error');
    }
  };

  return (
    <article className={`grid content-start gap-4 rounded-xl p-5 ${surface}`}>
      {mode === 'edit' ? (
        <CrewForm
          initial={crew}
          submitLabel="Save crew"
          busy={actions.updateCrew.isPending}
          onCancel={() => setMode(null)}
          onSubmit={(data) => run(actions.updateCrew, { id: crew.id, data }, 'Crew updated.')}
        />
      ) : (
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className={`flex items-center gap-2 text-lg font-semibold ${textPrimary}`}>
              <span className={`h-3 w-3 shrink-0 rounded-full ${color.dot}`} aria-hidden="true" />
              <span className="truncate">{crew.name}</span>
            </h3>
            {crew.description && (
              <p className={`mt-1 text-sm ${textSecondary}`}>{crew.description}</p>
            )}
            <p className={`mt-1 text-[13px] ${textMuted}`}>
              {crew.members.length} {crew.members.length === 1 ? 'person' : 'people'} ·{' '}
              {crew.open_tickets} open {crew.open_tickets === 1 ? 'ticket' : 'tickets'}
            </p>
          </div>
          {canManage && (
            <div className="flex shrink-0 gap-1">
              <Button
                size="sm"
                tone="ghost"
                aria-label={`Edit ${crew.name}`}
                onClick={() => setMode('edit')}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                tone="ghost"
                aria-label={`Remove ${crew.name}`}
                onClick={() => setMode('remove')}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </header>
      )}

      {mode === 'remove' && (
        <div className="grid gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 dark:border-rose-400/30 dark:bg-rose-400/10">
          <p className="text-sm text-rose-900 dark:text-rose-100">
            Remove {crew.name}?
            {crew.open_tickets
              ? ` Its ${crew.open_tickets} open ${crew.open_tickets === 1 ? 'ticket goes' : 'tickets go'} back to Not assigned.`
              : ''}{' '}
            Closed tickets keep its name.
          </p>
          <div className="flex gap-2">
            <Button
              tone="danger"
              size="sm"
              disabled={actions.removeCrew.isPending}
              onClick={() => run(actions.removeCrew, crew.id, `${crew.name} removed.`)}
            >
              Remove crew
            </Button>
            <Button size="sm" onClick={() => setMode(null)}>
              Keep it
            </Button>
          </div>
        </div>
      )}

      <ul className="grid gap-2">
        {crew.members.map((member) => (
          <li key={member.id}>
            {mode === `member-${member.id}` ? (
              <MemberForm
                initial={member}
                submitLabel="Save"
                busy={actions.updateMember.isPending}
                onCancel={() => setMode(null)}
                onSubmit={(data) =>
                  run(
                    actions.updateMember,
                    { crewId: crew.id, memberId: member.id, data },
                    'Member updated.',
                  )
                }
              />
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-lg px-1 py-1">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-200 text-sm font-semibold text-slate-700 dark:bg-[#2a3756] dark:text-slate-100">
                    {initials(member.name)}
                  </span>
                  <div className="min-w-0">
                    <p className={`truncate text-sm font-medium ${textPrimary}`}>{member.name}</p>
                    <p className={`flex flex-wrap items-center gap-x-2 text-[13px] ${textMuted}`}>
                      {member.role && <span>{member.role}</span>}
                      {member.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="h-3 w-3" aria-hidden="true" />
                          {member.phone}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                {canManage && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="sm"
                      tone="ghost"
                      aria-label={`Edit ${member.name}`}
                      onClick={() => setMode(`member-${member.id}`)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      tone="ghost"
                      aria-label={`Remove ${member.name}`}
                      disabled={actions.removeMember.isPending}
                      onClick={() =>
                        run(
                          actions.removeMember,
                          { crewId: crew.id, memberId: member.id },
                          `${member.name} removed from ${crew.name}.`,
                        )
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            )}
          </li>
        ))}
        {!crew.members.length && mode !== 'add-member' && (
          <li className={`text-sm ${textMuted}`}>No one in this crew yet.</li>
        )}
      </ul>

      {canManage &&
        (mode === 'add-member' ? (
          <MemberForm
            submitLabel="Add to crew"
            busy={actions.addMember.isPending}
            onCancel={() => setMode(null)}
            onSubmit={(data) =>
              run(
                actions.addMember,
                { crewId: crew.id, data },
                `${data.name} added to ${crew.name}.`,
              )
            }
          />
        ) : (
          <div>
            <Button size="sm" onClick={() => setMode('add-member')}>
              <UserPlus className="h-4 w-4" />
              Add person
            </Button>
          </div>
        ))}
    </article>
  );
}

export default function CrewsPanel({ crews = [], loading, canManage, actions, notify }) {
  const [creating, setCreating] = useState(false);
  const create = async (data) => {
    try {
      await actions.createCrew.mutateAsync(data);
      notify(`${data.name} created. Add the people in it next.`, 'success');
      setCreating(false);
    } catch (error) {
      notify(error?.body?.error || 'The crew could not be created.', 'error');
    }
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className={`text-lg font-semibold ${textPrimary}`}>Crews</h2>
          <p className={`mt-1 text-sm ${textSecondary}`}>
            Field teams that tickets are assigned to. Create a crew, add the people in it, then
            assign tickets from the ticket panel.
          </p>
        </div>
        {canManage && !creating && (
          <Button tone="primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            New crew
          </Button>
        )}
      </div>

      {creating && (
        <div className={`max-w-xl rounded-xl p-5 ${surface}`}>
          <CrewForm
            submitLabel="Create crew"
            busy={actions.createCrew.isPending}
            onCancel={() => setCreating(false)}
            onSubmit={create}
          />
        </div>
      )}

      {loading ? (
        <p className={`text-sm ${textMuted}`}>Loading crews…</p>
      ) : crews.length ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {crews.map((crew) => (
            <CrewCard
              key={crew.id}
              crew={crew}
              canManage={canManage}
              actions={actions}
              notify={notify}
            />
          ))}
        </div>
      ) : (
        !creating && (
          <div
            className={`grid justify-items-center gap-3 rounded-xl px-6 py-12 text-center ${surface}`}
          >
            <Users className={`h-8 w-8 ${textMuted}`} aria-hidden="true" />
            <p className={`text-base font-semibold ${textPrimary}`}>No crews yet</p>
            <p className={`max-w-md text-sm ${textSecondary}`}>
              {canManage
                ? 'Create your first crew, then add the people in it. Tickets can then be assigned to the crew and to the people going out.'
                : 'No crews have been set up yet.'}
            </p>
            {canManage && (
              <Button tone="primary" onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" />
                New crew
              </Button>
            )}
          </div>
        )
      )}
    </div>
  );
}
