import { Component, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { listBlackoutIncidentEpisodes, listBlackoutIncidentGroups } from '../api/alerts';

const views = [
  ['recent', 'Recently resolved'],
  ['recurring', 'Recurring groups'],
  ['archive', 'Archived / test data'],
];

const EPISODE_PAGE_SIZE = 100;
const FIRST_STARTED_LOOKUP_CONCURRENCY = 5;
const firstStartedCache = new Map();

const formatDate = (value) => {
  if (!value) return '—';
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

const formatDuration = (start, end) => {
  const startMs = new Date(start).getTime();
  const endMs = new Date(end || Date.now()).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return '—';
  const minutes = Math.max(1, Math.round((endMs - startMs) / 60000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

const statusStyle = {
  active: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  fault: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  acknowledged: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  resolved: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  recovered: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
};

const safeText = (value, fallback = '—') => {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return fallback;
};

const safePayload = (value) => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const normalizeGroup = (group, index) => {
  const source = group && typeof group === 'object' ? group : {};
  return {
    ...source,
    scope_key: safeText(source.scope_key, `unknown-scope-${index}`),
    source: safeText(source.source, 'unknown'),
    parliament: safeText(source.parliament, 'Unknown parliament'),
    blackout_group: safeText(source.blackout_group, 'Unknown group'),
    current_status: safeText(source.current_status, 'resolved').toLowerCase(),
    total_episodes: Number(source.total_episodes) || 0,
    episodes_7d: Number(source.episodes_7d) || 0,
    merged_duplicates: Number(source.merged_duplicates) || 0,
    affected_count: Number(source.affected_count) || 0,
    denominator_count: Number(source.denominator_count) || 0,
    first_started_at: source.first_started_at || null,
  };
};

const normalizeEpisode = (episode, index) => {
  const source = episode && typeof episode === 'object' ? episode : {};
  return {
    ...source,
    id: safeText(source.id, `unknown-episode-${index}`),
    alert_key: safeText(source.alert_key, ''),
    status: safeText(source.status, 'resolved').toLowerCase(),
    archived_reason: safeText(source.archived_reason, ''),
    latest_payload: safePayload(source.latest_payload),
  };
};

const episodeTimestamp = (episode) => episode.first_seen_at || episode.createdAt;

const earliestTimestamp = (items) =>
  items.reduce((earliest, item) => {
    const value = episodeTimestamp(item || {});
    const time = new Date(value).getTime();
    if (!Number.isFinite(time)) return earliest;
    if (!earliest || time < new Date(earliest).getTime()) return value;
    return earliest;
  }, null);

const loadFirstStartedAt = async (group, signal) => {
  if (!group?.scope_key) return null;
  if (group.first_started_at) {
    firstStartedCache.set(group.scope_key, group.first_started_at);
    return group.first_started_at;
  }
  if (firstStartedCache.has(group.scope_key)) return firstStartedCache.get(group.scope_key);

  try {
    const firstPage = await listBlackoutIncidentEpisodes(
      group.scope_key,
      { page: 1, limit: 1 },
      { signal },
    );
    const totalEpisodes = Number(firstPage?.total || 0);
    let oldest = earliestTimestamp(Array.isArray(firstPage?.items) ? firstPage.items : []);

    if (totalEpisodes > 1) {
      const lastPage = await listBlackoutIncidentEpisodes(
        group.scope_key,
        { page: totalEpisodes, limit: 1 },
        { signal },
      );
      oldest = earliestTimestamp(Array.isArray(lastPage?.items) ? lastPage.items : []) || oldest;
    }

    if (oldest) firstStartedCache.set(group.scope_key, oldest);
    return oldest;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
};

const addFirstStartedTimes = async (response, signal) => {
  const items = Array.isArray(response?.items) ? response.items : [];
  const enriched = [...items];
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      const group = items[index];
      const firstStartedAt = await loadFirstStartedAt(group, signal);
      enriched[index] = {
        ...group,
        first_started_at: firstStartedAt || group.first_started_at || null,
      };
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(FIRST_STARTED_LOOKUP_CONCURRENCY, items.length) }, () =>
      worker(),
    ),
  );
  return { ...response, items: enriched };
};

const episodeIncidentId = (episode) =>
  episode.latest_payload?.incident_id || episode.alert_key || episode.id;

const episodeImpact = (episode, transition) => {
  const payload = episode.latest_payload || {};
  const affected =
    transition === 'fault'
      ? (payload.peak_affected_count ?? payload.affected_count)
      : payload.affected_count;
  return `${affected ?? '—'}/${payload.denominator_count || '—'}`;
};

const episodeTransitions = (episode) => {
  const startedAt = episodeTimestamp(episode);
  const payload = episode.latest_payload || {};
  const rows = [];

  if (episode.resolved_at) {
    const remaining = Number(payload.affected_count);
    const denominator = Number(payload.denominator_count);
    const remainingDetail =
      Number.isFinite(remaining) && Number.isFinite(denominator) && remaining > 0
        ? ` ${remaining}/${denominator} lanterns remained affected, below the group-fault threshold.`
        : ' The group returned to its recovered state.';
    rows.push({
      key: `${episode.id}:recovered`,
      at: episode.resolved_at,
      transition: 'recovered',
      label: 'Recovered',
      icon: CheckCircle2,
      impact: episodeImpact(episode, 'recovered'),
      duration: formatDuration(startedAt, episode.resolved_at),
      detail: `Fault episode ended.${remainingDetail}`,
    });
  }

  rows.push({
    key: `${episode.id}:fault`,
    at: startedAt,
    transition: 'fault',
    label: 'Fault detected',
    icon: AlertTriangle,
    impact: episodeImpact(episode, 'fault'),
    duration: episode.resolved_at ? '—' : formatDuration(startedAt),
    detail: episode.resolved_at
      ? 'Group entered the blackout fault state.'
      : 'Fault is still active; recovery has not been recorded.',
  });

  return rows.map((row) => ({ ...row, episode }));
};

class IncidentRegisterErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    // Boundary children are intentionally opaque; only render failures are contained here.
    // eslint-disable-next-line react/prop-types
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-[280px] place-items-center p-8 text-center">
        <div>
          <Archive className="mx-auto h-8 w-8 text-rose-500" />
          <h4 className="mt-3 text-sm font-black text-slate-900 dark:text-white">
            Stored incidents could not be displayed
          </h4>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            The incident register rejected an invalid historical record instead of closing the
            Incident module.
          </p>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="mt-4 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-black text-slate-950"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }
}

function StoredIncidentRegister() {
  const [view, setView] = useState('recent');
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [source, setSource] = useState('');
  const [parlimen, setParlimen] = useState('');
  const [groupId, setGroupId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filters, setFilters] = useState({
    search: '',
    source: '',
    parlimen: '',
    group_id: '',
    date_from: '',
    date_to: '',
  });
  const [selected, setSelected] = useState(null);
  const [episodePage, setEpisodePage] = useState(1);
  const [firstStartedByScope, setFirstStartedByScope] = useState({});
  const params = useMemo(() => ({ view, page, limit: 25, ...filters }), [filters, page, view]);
  const groupsQuery = useQuery({
    queryKey: ['alerts', 'blackout-groups', params],
    queryFn: async ({ signal }) => {
      const response = await listBlackoutIncidentGroups(params, { signal });
      return addFirstStartedTimes(response, signal);
    },
    staleTime: 20_000,
  });
  const episodeQuery = useQuery({
    queryKey: ['alerts', 'blackout-groups', selected?.scope_key, 'episodes', episodePage],
    queryFn: ({ signal }) =>
      listBlackoutIncidentEpisodes(
        selected.scope_key,
        { page: episodePage, limit: EPISODE_PAGE_SIZE },
        { signal },
      ),
    enabled: Boolean(selected?.scope_key),
    staleTime: 20_000,
  });
  const groups = useMemo(
    () =>
      (Array.isArray(groupsQuery.data?.items) ? groupsQuery.data.items : [])
        .map(normalizeGroup)
        .filter((group) => group.current_status !== 'active'),
    [groupsQuery.data],
  );
  const total = Number(groupsQuery.data?.total || 0);
  const pages = Math.max(1, Math.ceil(total / 25));
  const episodes = useMemo(
    () =>
      (Array.isArray(episodeQuery.data?.items) ? episodeQuery.data.items : []).map(
        normalizeEpisode,
      ),
    [episodeQuery.data],
  );
  const episodeTotal = Number(episodeQuery.data?.total || 0);
  const episodePages = Math.max(1, Math.ceil(episodeTotal / EPISODE_PAGE_SIZE));
  const transitions = useMemo(() => episodes.flatMap(episodeTransitions), [episodes]);

  useEffect(() => setPage(1), [view, filters]);

  useEffect(() => {
    if (!selected?.scope_key || !episodes.length || episodePage !== episodePages) return;
    const oldestStartedAt = episodes.reduce((oldest, episode) => {
      const value = episodeTimestamp(episode);
      const time = new Date(value).getTime();
      if (!Number.isFinite(time)) return oldest;
      if (!oldest || time < new Date(oldest).getTime()) return value;
      return oldest;
    }, null);
    if (!oldestStartedAt) return;
    firstStartedCache.set(selected.scope_key, oldestStartedAt);
    setFirstStartedByScope((current) =>
      current[selected.scope_key] === oldestStartedAt
        ? current
        : { ...current, [selected.scope_key]: oldestStartedAt },
    );
  }, [episodePage, episodePages, episodes, selected?.scope_key]);

  return (
    <>
      <div className="border-b border-slate-200 p-4 dark:border-white/10">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h3 className="text-sm font-black">Blackout incident register</h3>
            <p className="mt-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
              One operational row per parliament and blackout group. Raw episodes remain available
              in details.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {views.map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setView(value)}
                className={`rounded-lg px-3 py-2 text-[10px] font-black transition ${view === value ? 'bg-slate-950 text-white dark:bg-amber-400 dark:text-slate-950' : 'bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-300'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setFilters({
              search: searchDraft.trim(),
              source,
              parlimen: parlimen.trim(),
              group_id: groupId.trim(),
              date_from: dateFrom,
              date_to: dateTo,
            });
          }}
          className="mt-3 flex flex-wrap gap-2"
        >
          <div className="relative min-w-[260px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search parliament or blackout group"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-xs font-semibold text-slate-900 outline-none focus:border-amber-400 dark:border-white/10 dark:bg-white/5 dark:text-white"
            />
          </div>
          <select
            value={source}
            onChange={(event) => setSource(event.target.value)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-900 outline-none dark:border-white/10 dark:bg-[#0b1728] dark:text-white"
          >
            <option value="">All sources</option>
            <option value="native">Native</option>
            <option value="selmos">SELMOS</option>
            <option value="derived">Derived</option>
          </select>
          <input
            value={parlimen}
            onChange={(event) => setParlimen(event.target.value)}
            placeholder="Parliament (exact)"
            className="h-10 w-40 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 outline-none focus:border-amber-400 dark:border-white/10 dark:bg-white/5 dark:text-white"
          />
          <input
            value={groupId}
            onChange={(event) => setGroupId(event.target.value)}
            placeholder="Group (exact)"
            className="h-10 w-36 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 outline-none focus:border-amber-400 dark:border-white/10 dark:bg-white/5 dark:text-white"
          />
          <input
            type="date"
            title="Started from"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 outline-none dark:border-white/10 dark:bg-[#0b1728] dark:text-white"
          />
          <input
            type="date"
            title="Started to"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 outline-none dark:border-white/10 dark:bg-[#0b1728] dark:text-white"
          />
          <button
            type="submit"
            className="h-10 rounded-xl bg-cyan-500 px-4 text-xs font-black text-slate-950 hover:bg-cyan-400 transition"
          >
            Apply
          </button>
          <button
            type="button"
            title="Refresh grouped incidents"
            onClick={() => groupsQuery.refetch()}
            className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5 transition"
          >
            <RefreshCw className={`h-4 w-4 ${groupsQuery.isFetching ? 'animate-spin' : ''}`} />
          </button>
        </form>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1050px] border-collapse text-left text-xs text-slate-800 dark:text-slate-200">
          <thead className="bg-slate-100/80 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-black/20 dark:text-slate-400">
            <tr>
              <th className="p-3">Parliament</th>
              <th className="p-3">Blackout group</th>
              <th className="p-3">Current status</th>
              <th className="p-3">Affected</th>
              <th className="p-3">First detected</th>
              <th className="p-3">Duration</th>
              <th className="p-3">Recent activity</th>
              <th className="p-3">Details</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr
                key={group.scope_key}
                className="border-t border-slate-200 transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/[0.035]"
              >
                <td className="p-3 font-bold text-slate-900 dark:text-white">{group.parliament}</td>
                <td className="p-3">
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-black text-slate-800 dark:bg-white/5 dark:text-slate-200">
                    {group.blackout_group}
                  </span>
                  <span className="mt-1 block text-[9px] font-bold uppercase text-slate-400">
                    {group.source}
                  </span>
                </td>
                <td className="p-3">
                  <span
                    className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${statusStyle[group.current_status] || statusStyle.resolved}`}
                  >
                    {group.current_status}
                  </span>
                  {group.is_archived && (
                    <span className="ml-1 rounded-full bg-slate-500/10 px-2 py-1 text-[9px] font-black text-slate-500">
                      Archived
                    </span>
                  )}
                </td>
                <td className="p-3">
                  <strong className="text-base text-slate-900 dark:text-white">
                    {group.affected_count ?? 0}
                  </strong>
                  <span className="ml-1 text-slate-500 dark:text-slate-400">
                    /{group.denominator_count || '—'}
                  </span>
                </td>
                <td className="p-3">
                  {formatDate(
                    firstStartedByScope[group.scope_key] ||
                      group.first_started_at ||
                      group.current_started_at,
                  )}
                </td>
                <td className="p-3 font-bold">
                  {group.is_active ? formatDuration(group.current_started_at) : '—'}
                </td>
                <td className="p-3">
                  <span className="font-black">{group.episodes_7d} episodes in 7 days</span>
                  {Number(group.episodes_7d) >= 2 && (
                    <span className="ml-2 rounded-full bg-violet-500/10 px-2 py-1 text-[9px] font-black text-violet-600 dark:text-violet-300">
                      Recurring {group.episodes_7d} times
                    </span>
                  )}
                  {Number(group.merged_duplicates) > 0 && (
                    <span className="mt-1 block text-[9px] font-semibold text-slate-400">
                      {group.merged_duplicates} duplicate records merged
                    </span>
                  )}
                </td>
                <td className="p-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEpisodePage(1);
                      setSelected(group);
                    }}
                    className="flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-2 font-black text-slate-700 hover:bg-slate-200 transition dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10"
                  >
                    Episode history <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!groupsQuery.isFetching && !groups.length && (
          <div className="grid min-h-[240px] place-items-center p-8 text-center">
            <div>
              <Archive className="mx-auto h-7 w-7 text-slate-400" />
              <h4 className="mt-3 text-sm font-black text-slate-900 dark:text-white">
                No incidents in this view
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try another view, source, or search term.
              </p>
            </div>
          </div>
        )}
        {groupsQuery.error && (
          <p className="p-4 text-xs font-bold text-rose-500">
            {groupsQuery.error?.body?.error || groupsQuery.error.message}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-white/10">
        <span className="font-semibold text-slate-500 dark:text-slate-400">
          {total} grouped incident{total === 1 ? '' : 's'} · 25 per page
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-30 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="font-black text-slate-800 dark:text-slate-200">
            Page {page} / {pages}
          </span>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setPage((value) => value + 1)}
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-30 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {selected && (
        <div
          className="fixed inset-0 z-[110] grid place-items-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onMouseDown={(event) => event.target === event.currentTarget && setSelected(null)}
        >
          <section className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#0b1728] dark:text-white">
            <header className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-white/10">
              <div className="flex gap-3">
                <History className="mt-0.5 h-5 w-5 text-cyan-600 dark:text-cyan-400" />
                <div>
                  <strong className="text-slate-900 dark:text-white">
                    {selected.parliament} · {selected.blackout_group}
                  </strong>
                  <p className="mt-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Status-change timeline · faults and recoveries are shown as separate entries
                  </p>
                  <p className="mt-1 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    First detected{' '}
                    {formatDate(
                      firstStartedByScope[selected.scope_key] ||
                        selected.first_started_at ||
                        selected.current_started_at,
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:bg-white/5 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="custom-scrollbar overflow-auto">
              <table className="w-full min-w-[850px] text-left text-xs text-slate-800 dark:text-slate-200">
                <thead className="sticky top-0 bg-slate-100/90 text-[9px] uppercase tracking-wider text-slate-500 dark:bg-[#122136] dark:text-slate-400">
                  <tr>
                    <th className="p-3">Changed at</th>
                    <th className="p-3">Status change</th>
                    <th className="p-3">Affected</th>
                    <th className="p-3">Episode duration</th>
                    <th className="p-3">Technical incident ID</th>
                    <th className="p-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                  {transitions.map((row) => {
                    const { episode } = row;
                    const Icon = row.icon;
                    return (
                      <tr
                        key={row.key}
                        className="transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                      >
                        <td className="p-3 font-semibold text-slate-800 dark:text-slate-200">
                          {formatDate(row.at)}
                        </td>
                        <td className="p-3">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[9px] font-black uppercase ${statusStyle[row.transition]}`}
                          >
                            <Icon className="h-3 w-3" />
                            {row.label}
                          </span>
                        </td>
                        <td className="p-3 font-black text-slate-900 dark:text-white">
                          {row.impact}
                        </td>
                        <td className="p-3 font-bold text-slate-800 dark:text-slate-200">
                          {row.duration}
                        </td>
                        <td className="p-3 font-mono text-[10px] font-semibold text-cyan-600 dark:text-cyan-300">
                          {episodeIncidentId(episode)}
                        </td>
                        <td className="max-w-xs p-3 text-slate-500 dark:text-slate-400">
                          {row.detail}
                          {episode.merged_into_id ? ` Merged into #${episode.merged_into_id}.` : ''}
                          {episode.archived_reason ? ` ${episode.archived_reason}` : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {episodeQuery.isFetching && (
                <div className="p-5 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                  Loading episode history…
                </div>
              )}
              {episodeQuery.error && (
                <div className="p-5 text-center text-xs font-bold text-rose-500">
                  {episodeQuery.error?.body?.error ||
                    episodeQuery.error.message ||
                    'Episode history is unavailable.'}
                </div>
              )}
            </div>
            <footer className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs dark:border-white/10">
              <span className="font-semibold text-slate-500 dark:text-slate-400">
                {episodeTotal} episodes · {transitions.length} status changes on this page
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={episodePage <= 1}
                  onClick={() => setEpisodePage((value) => value - 1)}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-30 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
                >
                  <ChevronLeft className="h-4 w-4 text-slate-700 dark:text-slate-300" />
                </button>
                <span className="font-black text-slate-800 dark:text-slate-200">
                  Page {episodePage} / {episodePages}
                </span>
                <button
                  type="button"
                  disabled={episodePage >= episodePages}
                  onClick={() => setEpisodePage((value) => value + 1)}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-30 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
                >
                  <ChevronRight className="h-4 w-4 text-slate-700 dark:text-slate-300" />
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

export default function StoredIncidentGroups() {
  return (
    <IncidentRegisterErrorBoundary>
      <StoredIncidentRegister />
    </IncidentRegisterErrorBoundary>
  );
}
