/* eslint-disable react/prop-types */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  History,
  Landmark,
  LightbulbOff,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { listDeviceFaultEpisodes, listDeviceFaultHistory } from '../api/alerts';

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('en-MY', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
};

const formatSeconds = (value) => {
  const seconds = Math.max(0, Number(value) || 0);
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

const liveDuration = (startedAt) => {
  const start = new Date(startedAt).getTime();
  if (!Number.isFinite(start)) return '—';
  return formatSeconds((Date.now() - start) / 1000);
};

const text = (value, fallback = '—') => String(value ?? '').trim() || fallback;
const readable = (value, fallback = 'Unknown fault') => text(value, fallback).replace(/_/g, ' ');

function RecoveryTimeline({ asset, onClose }) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['alerts', 'fault-history', asset.identity_key, 'episodes', page],
    queryFn: ({ signal }) =>
      listDeviceFaultEpisodes(asset.identity_key, { page, limit: 25 }, { signal }),
    staleTime: 20_000,
  });
  const episodes = Array.isArray(query.data?.items) ? query.data.items : [];
  const total = Number(query.data?.total || 0);
  const pages = Math.max(1, Math.ceil(total / 25));

  return (
    <div
      className="fixed inset-0 z-[120] grid place-items-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#0b1728] dark:text-white">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div className="flex min-w-0 gap-3">
            <History className="mt-0.5 h-5 w-5 shrink-0 text-cyan-500" />
            <div className="min-w-0">
              <strong className="block truncate">
                {text(asset.lantern_id || asset.node_id || asset.eui64 || asset.identity_key)}
              </strong>
              <p className="mt-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                {total} fault episode{total === 1 ? '' : 's'} ·{' '}
                {text(asset.parliament, 'Unknown parliament')} ·{' '}
                {text(asset.group_id, 'No group recorded')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="custom-scrollbar overflow-auto">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="sticky top-0 bg-slate-100/95 text-[9px] uppercase tracking-wider text-slate-500 dark:bg-[#122136] dark:text-slate-400">
              <tr>
                <th className="p-3">Fault</th>
                <th className="p-3">Fault started</th>
                <th className="p-3">Last fault signal</th>
                <th className="p-3">Recovered</th>
                <th className="p-3">Recovery time</th>
                <th className="p-3">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-white/10">
              {episodes.map((episode) => {
                const active = episode.status === 'active';
                return (
                  <tr key={episode.id}>
                    <td className="p-3">
                      <strong className="block">{readable(episode.fault_label)}</strong>
                      <span className="mt-1 block text-[9px] font-bold uppercase text-slate-400">
                        {text(episode.fault_code)} · {text(episode.source)}
                      </span>
                    </td>
                    <td className="p-3">{formatDate(episode.started_at)}</td>
                    <td className="p-3">{formatDate(episode.last_fault_at)}</td>
                    <td className="p-3">
                      {active ? 'Not recovered' : formatDate(episode.recovered_at)}
                    </td>
                    <td className="p-3 font-bold">
                      {active
                        ? liveDuration(episode.started_at)
                        : formatSeconds(episode.recovery_seconds)}
                    </td>
                    <td className="p-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-black uppercase ${active ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}
                      >
                        {active ? (
                          <Clock3 className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {active ? 'Still faulty' : 'Recovered'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {query.isFetching && (
            <div className="p-5 text-center text-xs text-slate-500">Loading recovery timeline…</div>
          )}
          {query.error && (
            <div className="p-5 text-center text-xs text-rose-500">
              {query.error?.body?.error || query.error.message}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs dark:border-white/10">
          <span className="text-slate-500">{total} retained episodes</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 disabled:opacity-30 dark:border-white/10"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span>
              Page {page} / {pages}
            </span>
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => setPage((current) => current + 1)}
              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 disabled:opacity-30 dark:border-white/10"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

export default function LanternRecoveryHistory() {
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [status, setStatus] = useState('all');
  const [parliament, setParliament] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filters, setFilters] = useState({
    search: '',
    status: 'all',
    parliament: '',
    date_from: '',
    date_to: '',
  });
  const [selected, setSelected] = useState(null);
  const params = useMemo(() => ({ page, limit: 25, ...filters }), [filters, page]);
  const query = useQuery({
    queryKey: ['alerts', 'fault-history', params],
    queryFn: ({ signal }) => listDeviceFaultHistory(params, { signal }),
    staleTime: 20_000,
  });
  const rows = Array.isArray(query.data?.items) ? query.data.items : [];
  const total = Number(query.data?.total || 0);
  const pages = Math.max(1, Math.ceil(total / 25));
  const parliamentSummary = useMemo(
    () => (Array.isArray(query.data?.parliament_summary) ? query.data.parliament_summary : []),
    [query.data?.parliament_summary],
  );
  const allSummary = useMemo(
    () =>
      parliamentSummary.reduce(
        (summary, item) => ({
          lantern_count: summary.lantern_count + Number(item.lantern_count || 0),
          faulty_lanterns: summary.faulty_lanterns + Number(item.faulty_lanterns || 0),
          recovered_lanterns: summary.recovered_lanterns + Number(item.recovered_lanterns || 0),
          total_episodes: summary.total_episodes + Number(item.total_episodes || 0),
        }),
        {
          lantern_count: 0,
          faulty_lanterns: 0,
          recovered_lanterns: 0,
          total_episodes: 0,
        },
      ),
    [parliamentSummary],
  );

  const apply = (event) => {
    event.preventDefault();
    setPage(1);
    setFilters({
      search: searchDraft.trim(),
      status,
      parliament,
      date_from: dateFrom,
      date_to: dateTo,
    });
  };

  const selectParliament = (value) => {
    setParliament(value);
    setPage(1);
    setFilters((current) => ({ ...current, parliament: value }));
  };

  return (
    <>
      <div className="border-b border-slate-200 p-4 dark:border-white/10">
        <div>
          <h3 className="text-sm font-black">Lantern fault and recovery record</h3>
          <p className="mt-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            Categorized by parliament. Select a parliament to review its affected lanterns and full
            recovery timeline.
          </p>
        </div>

        <div className="custom-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {[{ parliament: '', ...allSummary }, ...parliamentSummary].map((item) => {
            const value = item.parliament || '';
            const active = filters.parliament === value;
            return (
              <button
                key={value || 'all-parliaments'}
                type="button"
                onClick={() => selectParliament(value)}
                className={`min-w-[190px] rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-cyan-400 bg-cyan-500/10 ring-1 ring-cyan-400/30'
                    : 'border-slate-200 bg-slate-50 hover:border-cyan-400/50 dark:border-white/10 dark:bg-white/[0.03]'
                }`}
              >
                <span className="flex items-center gap-2 truncate text-[10px] font-black uppercase tracking-wide">
                  <Landmark
                    className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-cyan-500' : 'text-slate-400'}`}
                  />
                  {value || 'All parliaments'}
                </span>
                <span className="mt-2 flex items-end justify-between gap-3">
                  <span>
                    <strong className="text-xl">{Number(item.lantern_count || 0)}</strong>
                    <small className="ml-1 text-[9px] font-bold text-slate-500">lanterns</small>
                  </span>
                  <span
                    className={`text-[10px] font-black ${Number(item.faulty_lanterns) ? 'text-rose-500' : 'text-emerald-500'}`}
                  >
                    {Number(item.faulty_lanterns || 0)} faulty now
                  </span>
                </span>
                <span className="mt-1 block text-[9px] text-slate-500">
                  {Number(item.recovered_lanterns || 0)} recovered ·{' '}
                  {Number(item.total_episodes || 0)} episodes
                </span>
              </button>
            );
          })}
        </div>

        <form onSubmit={apply} className="mt-3 flex flex-wrap gap-2">
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search lantern, EUI64, node or group"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-xs outline-none focus:border-cyan-400 dark:border-white/10 dark:bg-white/5"
            />
          </div>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#0b1728]"
          >
            <option value="all">All recovery states</option>
            <option value="active">Still faulty</option>
            <option value="resolved">Recovered</option>
          </select>
          <select
            value={parliament}
            onChange={(event) => setParliament(event.target.value)}
            className="h-10 max-w-[220px] rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#0b1728]"
          >
            <option value="">All parliaments</option>
            {parliamentSummary.map((item) => (
              <option key={item.parliament} value={item.parliament}>
                {item.parliament}
              </option>
            ))}
          </select>
          <input
            type="date"
            title="Fault started from"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#0b1728]"
          />
          <input
            type="date"
            title="Fault started to"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#0b1728]"
          />
          <button
            type="submit"
            className="h-10 rounded-xl bg-cyan-500 px-4 text-xs font-black text-slate-950"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={() => query.refetch()}
            title="Refresh recovery history"
            className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 dark:border-white/10"
          >
            <RefreshCw className={`h-4 w-4 ${query.isFetching ? 'animate-spin' : ''}`} />
          </button>
        </form>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1050px] text-left text-xs">
          <thead className="bg-slate-100/80 text-[9px] uppercase tracking-wider text-slate-500 dark:bg-black/20 dark:text-slate-400">
            <tr>
              <th className="p-3">Lantern</th>
              <th className="p-3">Parliament</th>
              <th className="p-3">Current state</th>
              <th className="p-3">Latest fault</th>
              <th className="p-3">Fault started</th>
              <th className="p-3">Recovered</th>
              <th className="p-3">Episodes</th>
              <th className="p-3">Total fault time</th>
              <th className="p-3">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.identity_key}
                className="border-t border-slate-200 hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/[0.03]"
              >
                <td className="p-3">
                  <strong className="block">
                    {text(row.lantern_id || row.node_id || row.eui64 || row.identity_key)}
                  </strong>
                  <span className="mt-1 block font-mono text-[9px] text-slate-400">
                    {row.identity_key}
                  </span>
                  <span className="mt-1 block text-[9px] text-slate-500">
                    {text(row.group_id, 'No group')}
                  </span>
                </td>
                <td className="p-3">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <Landmark className="h-3.5 w-3.5 text-cyan-500" />
                    {text(row.parliament, 'Unknown parliament')}
                  </span>
                </td>
                <td className="p-3">
                  <span
                    className={`inline-flex rounded-full border px-2 py-1 text-[9px] font-black uppercase ${row.is_faulty ? 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}
                  >
                    {row.is_faulty ? 'Still faulty' : 'Recovered'}
                  </span>
                </td>
                <td className="p-3">
                  <strong className="block">{readable(row.latest_fault_label)}</strong>
                  <span className="text-[9px] text-slate-400">
                    {text(row.latest_fault_code)} · {text(row.source)}
                  </span>
                </td>
                <td className="p-3">
                  {formatDate(row.current_fault_started_at || row.last_fault_started_at)}
                </td>
                <td className="p-3">
                  {row.is_faulty ? 'Not yet' : formatDate(row.last_recovered_at)}
                </td>
                <td className="p-3">
                  <strong>{Number(row.total_episodes) || 0}</strong>
                  <span className="ml-1 text-[10px] text-slate-400">
                    ({Number(row.recovered_episodes) || 0} recovered)
                  </span>
                </td>
                <td className="p-3 font-bold">{formatSeconds(row.total_fault_seconds)}</td>
                <td className="p-3">
                  <button
                    type="button"
                    onClick={() => setSelected(row)}
                    className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-[10px] font-black dark:bg-white/5 dark:text-cyan-300"
                  >
                    Recovery timeline <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!query.isFetching && !rows.length && (
          <div className="grid min-h-[240px] place-items-center p-8 text-center">
            <div>
              <LightbulbOff className="mx-auto h-7 w-7 text-slate-400" />
              <h4 className="mt-3 text-sm">No lantern fault episodes</h4>
              <p className="mt-1 text-xs text-slate-500">
                New episodes will appear when a device enters a persisted fault state.
              </p>
            </div>
          </div>
        )}
        {query.error && (
          <div className="p-4 text-xs text-rose-500">
            {query.error?.body?.error || query.error.message}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-white/10">
        <span className="text-slate-500">
          {total} lantern record{total === 1 ? '' : 's'}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 disabled:opacity-30 dark:border-white/10"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span>
            Page {page} / {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setPage((current) => current + 1)}
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 disabled:opacity-30 dark:border-white/10"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {selected && <RecoveryTimeline asset={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
