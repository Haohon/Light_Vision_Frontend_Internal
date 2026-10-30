/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, CircleCheck, Sparkles } from 'lucide-react';
import { getAssetLifecycleSettings, updateAssetLifecycleSettings } from '../../../api/settings';
import { queryKeys } from '../../../query/queryKeys';

/*
 * The asset lifecycle periods (user, 2026-10-15): "for those markers which
 * can be updated by operator -- project/construction/accident pole/new
 * lantern -- each one of them should have a configurable lifecycle. Action
 * at the end of the lifecycle: project/construction/accident pole -- prompt
 * operator to update/extend lifecycle (status unchanged)/decommissioned; new
 * lantern -- auto remove marker."
 *
 * One card per period. The slider saves when it is let go
 * (assetLifecycleSettingsService). The Newly Installed period applies to
 * every lantern at once; a project / construction / accident period is
 * copied onto each report when it is made, so a change applies to new
 * reports. Only accounts with assets.manage (administrators, managers) can
 * move them.
 */

// The user's lifecycle table (2026-10-15), in its order.
const REVIEW_FOOTNOTE = (days) =>
  `After ${days} days an operator reviews it: update or restore, extend, decommission or replace. The marker and status stay until then.`;
const PERIOD_CARDS = [
  { kind: 'project', title: 'Project / Construction lifecycle period', footnote: REVIEW_FOOTNOTE },
  { kind: 'accident', title: 'Accident pole lifecycle period', footnote: REVIEW_FOOTNOTE },
  {
    kind: 'newly_installed',
    title: 'New installation highlight period',
    footnote: (days) => `Highlight automatically expires after ${days} days.`,
  },
];

const SAVE_DELAY_MS = 500;

const formatChangedAt = (iso) => {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

const errorText = (error) => error?.body?.error || error?.message || 'Could not save the period';

function PeriodSlider({ value, min, max, disabled, onChange, onCommit, label }) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      step="1"
      value={value}
      disabled={disabled}
      aria-label={label}
      onChange={(event) => onChange(Number(event.target.value))}
      onPointerUp={onCommit}
      onKeyUp={onCommit}
      onBlur={onCommit}
      className={`h-8 w-full appearance-none rounded-full border border-slate-200 bg-slate-200/70 dark:border-transparent dark:bg-white/[0.06]
        [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:w-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full
        [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-slate-400 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-md
        dark:[&::-webkit-slider-thumb]:border-white
        [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:w-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border
        [&::-moz-range-thumb]:border-slate-400 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-md dark:[&::-moz-range-thumb]:border-white
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60
        ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
    />
  );
}

function PeriodCard({ card, settings, canEdit }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(null);
  const saveTimer = useRef(null);
  const saved = settings?.days ?? settings?.default ?? 90;
  const min = settings?.min ?? 30;
  const max = settings?.max ?? 180;
  const value = draft ?? saved;
  const appliesToNewReports = card.kind !== 'newly_installed';

  const mutation = useMutation({
    mutationFn: (days) => updateAssetLifecycleSettings({ [card.kind]: { days } }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.settings.assetLifecycle, data);
      setDraft(null);
      // The map picks the new highlight period up on its next overview.
      // Marked stale only: refetching here would cancel an overview the map
      // is waiting on.
      if (!appliesToNewReports) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.analytics.overviews,
          refetchType: 'none',
        });
      }
    },
  });

  useEffect(() => () => clearTimeout(saveTimer.current), []);

  const commit = () => {
    if (!canEdit || draft === null || draft === saved) return;
    clearTimeout(saveTimer.current);
    const days = draft;
    saveTimer.current = setTimeout(() => mutation.mutate(days), SAVE_DELAY_MS);
  };

  const changedAt = formatChangedAt(settings?.updated_at);
  let status = null;
  if (mutation.isPending) status = { tone: 'muted', text: 'Saving…' };
  else if (mutation.isError) status = { tone: 'error', text: errorText(mutation.error) };
  else if (draft !== null && draft !== saved)
    status = { tone: 'muted', text: 'Let go of the slider to save' };
  else if (mutation.isSuccess) {
    status = {
      tone: 'ok',
      text: appliesToNewReports
        ? 'Saved. Reports made from now on use the new period; open ones keep their end date.'
        : 'Saved. The map uses the new period from its next update.',
    };
  }

  return (
    <section className="max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-black/40">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-black text-slate-950 dark:text-white">{card.title}</h3>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:bg-white/10 dark:text-slate-200">
          Configurable
        </span>
      </div>

      <div className="mt-5 flex items-center gap-5">
        <PeriodSlider
          value={value}
          min={min}
          max={max}
          disabled={!canEdit || mutation.isPending}
          onChange={setDraft}
          onCommit={commit}
          label={`${card.title} in days`}
        />
        <div className="w-24 shrink-0 text-right text-lg font-black tabular-nums text-slate-950 dark:text-white">
          {value} days
        </div>
      </div>
      <div className="mt-3 flex justify-between text-sm text-slate-500 dark:text-slate-400">
        <span>{min} days</span>
        <span>{max} days</span>
      </div>

      <div className="mt-4 border-t border-slate-200 pt-4 dark:border-white/10">
        <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          <CircleCheck className="h-4 w-4 shrink-0 text-emerald-500" />
          {card.footnote(value)}
        </div>
        {status && (
          <div
            className={`mt-2 text-xs font-semibold ${
              status.tone === 'error'
                ? 'text-rose-600 dark:text-rose-300'
                : status.tone === 'ok'
                  ? 'text-emerald-600 dark:text-emerald-300'
                  : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {status.text}
          </div>
        )}
        <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {!canEdit && 'Only administrators and managers can change this. '}
          {changedAt
            ? `Last changed${settings?.updated_by ? ` by ${settings.updated_by}` : ''} on ${changedAt}.`
            : `Not changed yet: the standard ${settings?.default ?? value} days applies.`}
          {appliesToNewReports && changedAt ? ' Applies to reports made from then on.' : ''}
        </div>
      </div>
    </section>
  );
}

// Decommissioned has no period: permanent, never reviewed.
function PermanentCard() {
  return (
    <section className="max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-black/40">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-black text-slate-950 dark:text-white">Decommissioned</h3>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:bg-white/10 dark:text-slate-200">
          Permanent
        </span>
      </div>
      <div className="mt-4 flex items-center gap-2 border-t border-slate-200 pt-4 text-sm text-slate-700 dark:border-white/10 dark:text-slate-200">
        <Archive className="h-4 w-4 shrink-0 text-slate-500" />
        No expiry: a decommissioned lantern stays retired until someone closes its report.
      </div>
    </section>
  );
}

export default function AssetLifecycleTab({ canEdit = false }) {
  const settingsQuery = useQuery({
    queryKey: queryKeys.settings.assetLifecycle,
    queryFn: ({ signal }) => getAssetLifecycleSettings({ signal }),
    staleTime: 60_000,
  });

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-black text-slate-950 dark:text-white">
          <Sparkles className="h-5 w-5 text-emerald-500" />
          Asset conditions
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          How long each condition lasts on the map. A project / construction or an accident pole
          keeps its marker and status until its period ends; then an operator reviews it. A lantern
          installed or replaced recently gets a green ring that is removed by itself at the end of
          its period. Decommissioned is permanent.
        </p>
      </div>
      {settingsQuery.isError ? (
        <div className="rounded-2xl border border-rose-300/50 bg-rose-50 p-4 text-sm font-semibold text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-200">
          The highlight period could not be loaded. {errorText(settingsQuery.error)}
        </div>
      ) : settingsQuery.isLoading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm font-bold text-slate-500 dark:border-white/10 dark:bg-black/40">
          Loading…
        </div>
      ) : (
        <>
          {PERIOD_CARDS.map((card) => (
            <PeriodCard
              key={card.kind}
              card={card}
              settings={settingsQuery.data?.[card.kind]}
              canEdit={canEdit}
            />
          ))}
          <PermanentCard />
        </>
      )}
    </div>
  );
}
