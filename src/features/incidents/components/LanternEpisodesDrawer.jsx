/* eslint-disable react/prop-types */
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock3, X, Zap } from 'lucide-react';
import { getLanternEpisodes } from '../../../api/incidents';
import { queryKeys } from '../../../query/queryKeys';
import InfoHint from './InfoHint';
import {
  EPISODE_DEFINITION,
  classifyReliability,
  formatCount,
  formatFaultDuration,
} from '../incidentAnalytics';
import { formatDateTime } from '../incidentPresentation';

/**
 * The recovery timeline behind "View episodes".
 *
 * The button used to be wired to nothing: `RepeatedIssuesView` accepted an
 * `onSelectLantern` prop that its parent never passed, so clicking it did
 * nothing at all. The data path behind it was broken too — it asked the
 * fault-history *list* for `query=<node>`, a parameter that endpoint does not
 * accept, and got back the unfiltered first page of the whole estate.
 *
 * This reads the per-device episode route, which is what actually answers
 * "how many times has this lantern failed, and did each repair hold?".
 */
export default function LanternEpisodesDrawer({ lantern, onClose }) {
  const identityKey = lantern?.identity_key || lantern?.node_id;

  const { data, isPending, error } = useQuery({
    queryKey: queryKeys.incidents.lanternEpisodes(identityKey),
    queryFn: () => getLanternEpisodes(identityKey),
    enabled: Boolean(identityKey),
  });

  const episodes = data?.episodes || [];
  const band = classifyReliability(lantern?.episodes);

  const resolved = episodes.filter((episode) => episode.recovered_at);
  const meanRecovery = resolved.length
    ? resolved.reduce((sum, episode) => sum + (Number(episode.recovery_seconds) || 0), 0) /
      resolved.length
    : 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close episode history"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
      />
      <aside className="custom-scrollbar relative flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#0b1728]">
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 p-5 backdrop-blur dark:border-white/10 dark:bg-[#0b1728]/95">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
                Fault history
              </span>
              <h2 className="mt-1 font-mono text-xl font-black text-slate-950 dark:text-white">
                {lantern?.node_id || identityKey}
              </h2>
              <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {lantern?.parlimen || 'Unattributed'}
                {lantern?.group ? ` · ${lantern.group}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 text-[9px] font-black uppercase ${band.badge}`}
              >
                {band.label}
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-600 transition hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <p className="mt-3 rounded-xl bg-slate-50 p-2.5 text-[11px] font-semibold leading-relaxed text-slate-600 dark:bg-white/[0.03] dark:text-slate-300">
            {band.meaning}
          </p>
        </header>

        <div className="space-y-5 p-5">
          <dl className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200 p-3 dark:border-white/10">
              <dt className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-slate-400">
                Episodes
                <InfoHint label="Episodes">{EPISODE_DEFINITION}</InfoHint>
              </dt>
              <dd className="mt-1 text-2xl font-black text-slate-950 dark:text-white">
                {formatCount(data?.total ?? episodes.length)}
              </dd>
            </div>
            <div className="rounded-2xl border border-slate-200 p-3 dark:border-white/10">
              <dt className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                Recovered
              </dt>
              <dd className="mt-1 text-2xl font-black text-emerald-500">
                {formatCount(resolved.length)}
              </dd>
            </div>
            <div className="rounded-2xl border border-slate-200 p-3 dark:border-white/10">
              <dt className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-slate-400">
                Avg repair
                <InfoHint label="Avg repair" align="right">
                  Average time from fault to verified recovery, across the episodes that recovered.
                </InfoHint>
              </dt>
              <dd className="mt-1 text-2xl font-black text-slate-950 dark:text-white">
                {formatFaultDuration(meanRecovery)}
              </dd>
            </div>
          </dl>

          {isPending && (
            <p className="text-xs font-bold text-cyan-600 dark:text-cyan-400">
              Loading recovery timeline…
            </p>
          )}
          {error && (
            <p className="rounded-xl bg-rose-500/10 p-3 text-xs font-bold text-rose-500">
              Could not load this lantern&apos;s history. Try again from the Refresh button.
            </p>
          )}
          {!isPending && !error && !episodes.length && (
            <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs font-semibold text-slate-500 dark:border-white/10 dark:text-slate-400">
              The platform holds no individual episode records for this lantern.
            </p>
          )}

          {episodes.length > 0 && (
            <ol className="space-y-2">
              {episodes.map((episode, index) => {
                const isOpen = !episode.recovered_at;
                return (
                  <li
                    key={episode.id || `${episode.started_at}-${index}`}
                    className={`rounded-2xl border p-3.5 ${
                      isOpen
                        ? 'border-rose-500/30 bg-rose-500/[0.04]'
                        : 'border-slate-200 dark:border-white/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <span className="text-[10px] font-black text-slate-400">
                          #{(data?.total ?? episodes.length) - index}
                        </span>
                        {episode.fault_code && (
                          <span className="rounded-md bg-rose-500/10 px-2 py-0.5 font-mono text-[11px] font-black text-rose-500">
                            {episode.fault_code}
                          </span>
                        )}
                        <strong className="text-xs font-black text-slate-900 dark:text-white">
                          {String(episode.fault_label || 'Fault').replace(/_/g, ' ')}
                        </strong>
                      </span>
                      {isOpen ? (
                        <span className="flex items-center gap-1 rounded-full bg-rose-500 px-2 py-0.5 text-[9px] font-black uppercase text-white">
                          <Zap className="h-3 w-3" /> Still faulty
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black uppercase text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" /> Recovered
                        </span>
                      )}
                    </div>

                    <div className="mt-2.5 grid gap-1.5 text-[11px] font-semibold sm:grid-cols-3">
                      <div>
                        <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400">
                          Started
                        </span>
                        <span className="text-slate-700 dark:text-slate-200">
                          {formatDateTime(episode.started_at)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400">
                          Recovered
                        </span>
                        <span className="text-slate-700 dark:text-slate-200">
                          {episode.recovered_at ? formatDateTime(episode.recovered_at) : 'Not yet'}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400">
                          Out of service
                        </span>
                        <span className="flex items-center gap-1 text-slate-700 dark:text-slate-200">
                          <Clock3 className="h-3 w-3 text-slate-400" />
                          {episode.recovery_seconds != null
                            ? formatFaultDuration(episode.recovery_seconds)
                            : formatFaultDuration(
                                (Date.now() - new Date(episode.started_at).getTime()) / 1000,
                              )}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {data?.total > episodes.length && (
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Showing the {formatCount(episodes.length)} most recent of {formatCount(data.total)}{' '}
              recorded episodes.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
