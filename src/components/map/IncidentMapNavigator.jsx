/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Landmark,
  Layers3,
  Lightbulb,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { INCIDENT_TYPE_OPTIONS } from '../../features/incidents/incidentMap';

const formatDate = (value) => {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not recorded'
    : date.toLocaleString('en-MY', {
      timeZone: 'Asia/Kuala_Lumpur',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
};

const readable = (value) => String(value || '').replace(/_/g, ' ');
const identity = (value) => String(value || '')
  .trim()
  .replace(/^parlimen\s+/i, '')
  .toLowerCase();

const stateMeta = {
  new: { label: 'New incident', className: 'bg-red-500/15 text-red-300 border-red-400/30' },
  continuing: { label: 'Still affected', className: 'bg-red-500/15 text-red-300 border-red-400/30' },
  partially_recovered: { label: 'Partial recovery', className: 'bg-amber-500/15 text-amber-300 border-amber-400/30' },
  recovered: { label: 'Recovered', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' },
};

function Stat({ label, value, tone = 'text-white' }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
      <span className="block text-[9px] font-black uppercase tracking-wider text-slate-500">{label}</span>
      <strong className={`mt-1 block text-lg ${tone}`}>{value}</strong>
    </div>
  );
}

const averagePosition = (incidents) => {
  const located = incidents.filter((incident) => (
    Number.isFinite(Number(incident.longitude))
    && Number.isFinite(Number(incident.latitude))
  ));
  if (!located.length) return { longitude: null, latitude: null };
  return {
    longitude: located.reduce((sum, incident) => sum + Number(incident.longitude), 0) / located.length,
    latitude: located.reduce((sum, incident) => sum + Number(incident.latitude), 0) / located.length,
  };
};

const buildHierarchy = (incidents) => {
  const parliaments = new Map();
  incidents.forEach((incident) => {
    const parliamentKey = identity(incident.parliament);
    const groupKey = identity(incident.groupId);
    if (!parliaments.has(parliamentKey)) {
      parliaments.set(parliamentKey, {
        key: parliamentKey,
        name: incident.parliament,
        incidents: [],
        groups: new Map(),
      });
    }
    const parliament = parliaments.get(parliamentKey);
    parliament.incidents.push(incident);
    if (!parliament.groups.has(groupKey)) {
      parliament.groups.set(groupKey, {
        key: groupKey,
        name: incident.groupId,
        incidents: [],
      });
    }
    parliament.groups.get(groupKey).incidents.push(incident);
  });

  return [...parliaments.values()]
    .map((parliament) => ({
      ...parliament,
      groups: [...parliament.groups.values()]
        .map((group) => ({
          ...group,
          assets: group.incidents.flatMap((incident) => (
            incident.assets.map((asset) => ({ ...asset, incident }))
          )),
          ...averagePosition(group.incidents),
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      ...averagePosition(parliament.incidents),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
};

const uniqueAssetCount = (incidents) => new Set(
  incidents.flatMap((incident) => incident.assetIds)
).size;

const recoveredAssetCount = (incidents) => new Set(
  incidents.flatMap((incident) => (
    incident.assets.filter((asset) => asset.recovered).map((asset) => asset.id)
  ))
).size;

const sourceSummary = (incidents) => {
  const values = new Set(incidents.flatMap((incident) => incident.sources || []));
  const labels = [];
  if ([...values].some((value) => String(value).toLowerCase().includes('selmos'))) labels.push('SELMOS');
  if ([...values].some((value) => !String(value).toLowerCase().includes('selmos'))) labels.push('S5');
  return labels.join(' + ') || 'Unknown source';
};

export default function IncidentMapNavigator({
  incidents,
  selectedIncident,
  onSelectIncident,
  onFocusIncident,
  onScopeChange,
  isLoading,
  historicalDate,
}) {
  const [showList, setShowList] = useState(true);
  const [showDetails, setShowDetails] = useState(true);
  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');
  const [state, setState] = useState('all');
  const [level, setLevel] = useState('parliament');
  const [selectedParliamentKey, setSelectedParliamentKey] = useState(null);
  const [selectedGroupKey, setSelectedGroupKey] = useState(null);

  const filteredIncidents = useMemo(() => incidents.filter((incident) => (
    (type === 'all' || incident.type === type)
    && (state === 'all' || incident.state === state)
  )), [incidents, state, type]);
  const hierarchy = useMemo(() => buildHierarchy(filteredIncidents), [filteredIncidents]);
  const selectedParliament = hierarchy.find((item) => item.key === selectedParliamentKey) || null;
  const selectedGroup = selectedParliament?.groups.find((item) => item.key === selectedGroupKey) || null;
  const search = query.trim().toLowerCase();
  const selectedState = selectedIncident ? stateMeta[selectedIncident.state] || stateMeta.continuing : null;
  const recoveredTotal = recoveredAssetCount(filteredIncidents);
  const activeTotal = Math.max(0, uniqueAssetCount(filteredIncidents) - recoveredTotal);

  useEffect(() => {
    if (!selectedIncident) return;
    setSelectedParliamentKey(identity(selectedIncident.parliament));
    setSelectedGroupKey(identity(selectedIncident.groupId));
    setLevel('lantern');
  }, [selectedIncident]);

  useEffect(() => {
    if (selectedParliamentKey && !selectedParliament) {
      setSelectedParliamentKey(null);
      setSelectedGroupKey(null);
      setLevel('parliament');
    } else if (selectedGroupKey && !selectedGroup) {
      setSelectedGroupKey(null);
      setLevel('group');
    }
  }, [selectedGroup, selectedGroupKey, selectedParliament, selectedParliamentKey]);

  const goBack = () => {
    setQuery('');
    if (level === 'lantern') {
      setSelectedGroupKey(null);
      setLevel('group');
      onScopeChange({ parliament: selectedParliament?.name || null });
    } else if (level === 'group') {
      setSelectedParliamentKey(null);
      setLevel('parliament');
      onScopeChange(null);
    }
  };

  const levelTitle = level === 'parliament'
    ? 'Select Parliament'
    : level === 'group'
      ? selectedParliament?.name || 'Select Group'
      : selectedGroup?.name || 'Select Lantern';
  const LevelIcon = level === 'parliament' ? Landmark : level === 'group' ? Layers3 : Lightbulb;

  const parliamentRows = hierarchy.filter((item) => (
    !search || item.name.toLowerCase().includes(search)
  ));
  const groupRows = (selectedParliament?.groups || []).filter((item) => (
    !search
    || item.name.toLowerCase().includes(search)
    || item.incidents.some((incident) => incident.typeLabel.toLowerCase().includes(search))
  ));
  const lanternRows = (selectedGroup?.assets || []).filter(({ id, warningType }) => (
    !search || `${id} ${warningType}`.toLowerCase().includes(search)
  ));

  return (
    <>
      <div className="pointer-events-none absolute bottom-[56px] left-3 top-3 z-20 hidden w-[340px] max-w-[calc(100vw-1.5rem)] lg:block">
        <button type="button" onClick={() => setShowList(true)} title="Show incident hierarchy" className={`pointer-events-auto absolute left-0 top-0 grid h-12 w-12 place-items-center rounded-xl border border-slate-500/40 bg-[#1e293b] text-slate-200 shadow-xl transition ${showList ? '-translate-x-5 scale-75 opacity-0 pointer-events-none' : ''}`}>
          <PanelLeftOpen className="h-5 w-5" />
        </button>

        <section className={`pointer-events-auto absolute inset-0 flex origin-left flex-col overflow-hidden rounded-xl border border-slate-500/50 bg-[#080b10] text-slate-100 shadow-2xl transition duration-500 ${showList ? '' : '-translate-x-[105%] scale-x-95 opacity-0 pointer-events-none'}`}>
          <header className="border-b border-white/10 px-3 py-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <strong className="flex items-center gap-2 text-sm"><ShieldAlert className="h-4 w-4 text-rose-400" />Incident hierarchy</strong>
                <span className="mt-1 block text-[9px] font-semibold uppercase tracking-wider text-slate-500">{historicalDate} · whole operation night</span>
              </div>
              <button type="button" onClick={() => setShowList(false)} className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-slate-400 hover:bg-white/10"><PanelLeftClose className="h-4 w-4" /></button>
            </div>
            <div className="mt-3 flex items-center gap-1 text-[8px] font-black uppercase tracking-wider">
              {['Parliament', 'Group', 'Lantern'].map((item, index) => {
                const activeIndex = level === 'parliament' ? 0 : level === 'group' ? 1 : 2;
                return (
                  <span key={item} className="flex items-center gap-1">
                    {index > 0 && <ChevronRight className="h-3 w-3 text-slate-700" />}
                    <span className={index === activeIndex ? 'text-cyan-300' : index < activeIndex ? 'text-slate-400' : 'text-slate-700'}>{item}</span>
                  </span>
                );
              })}
            </div>
          </header>

          <div className="space-y-2 border-b border-white/10 p-3">
            <div className="flex items-center gap-2">
              {level !== 'parliament' && <button type="button" onClick={goBack} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5 hover:bg-white/10"><ChevronLeft className="h-4 w-4" /></button>}
              <div className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-cyan-300"><LevelIcon className="h-3.5 w-3.5" />{levelTitle}</span>
              </div>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${level}`} className="h-10 w-full rounded-xl border border-white/10 bg-white/5 pl-9 pr-3 text-xs outline-none focus:border-cyan-400" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={type} onChange={(event) => { setType(event.target.value); setQuery(''); }} className="h-9 min-w-0 rounded-lg border border-white/10 bg-[#182232] px-2 text-[10px] font-bold outline-none">
                {INCIDENT_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select value={state} onChange={(event) => { setState(event.target.value); setQuery(''); }} className="h-9 min-w-0 rounded-lg border border-white/10 bg-[#182232] px-2 text-[10px] font-bold outline-none">
                <option value="all">All recovery states</option>
                <option value="continuing">Still affected</option>
                <option value="partially_recovered">Partial recovery</option>
                <option value="recovered">Recovered</option>
              </select>
            </div>
            {level === 'parliament' && <div className="grid grid-cols-2 gap-2"><Stat label="Still affected" value={activeTotal} tone="text-rose-300" /><Stat label="Recovered" value={recoveredTotal} tone="text-emerald-300" /></div>}
          </div>

          <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-2">
            {level === 'parliament' && parliamentRows.map((parliament) => (
              <button key={parliament.key} type="button" onClick={() => { setSelectedParliamentKey(parliament.key); setLevel('group'); setQuery(''); onScopeChange({ parliament: parliament.name }); }} className="mb-2 w-full rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-cyan-400/50 hover:bg-cyan-500/[0.07]">
                <span className="flex items-center justify-between gap-2"><strong className="truncate text-xs">{parliament.name}</strong><ChevronRight className="h-4 w-4 text-slate-500" /></span>
                <span className="mt-2 flex gap-3 text-[9px] font-bold text-slate-500"><span>{parliament.groups.length} incident groups</span><span>{uniqueAssetCount(parliament.incidents)} lanterns</span><span className="text-cyan-500">{sourceSummary(parliament.incidents)}</span></span>
              </button>
            ))}

            {level === 'group' && groupRows.map((group) => (
              <button key={group.key} type="button" onClick={() => { setSelectedGroupKey(group.key); setLevel('lantern'); setQuery(''); onScopeChange({ parliament: selectedParliament?.name, groupId: group.name }); }} className="mb-2 w-full rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-cyan-400/50 hover:bg-cyan-500/[0.07]">
                <span className="flex items-center justify-between gap-2"><strong className="truncate text-xs">{group.name}</strong><ChevronRight className="h-4 w-4 text-slate-500" /></span>
                <span className="mt-2 flex flex-wrap gap-3 text-[9px] font-bold text-slate-500"><span>{uniqueAssetCount(group.incidents)} incident lanterns</span><span>{group.incidents.length} issue types</span><span>{recoveredAssetCount(group.incidents)} recovered</span><span className="text-cyan-500">{sourceSummary(group.incidents)}</span></span>
              </button>
            ))}

            {level === 'lantern' && lanternRows.map(({ incident, ...asset }) => {
              const meta = stateMeta[incident.state] || stateMeta.continuing;
              return (
                <button key={`${incident.id}:${asset.id}:${asset.warningType}`} type="button" onClick={() => { onSelectIncident(incident); onScopeChange({ parliament: incident.parliament, groupId: incident.groupId, assetId: asset.id }); }} className={`mb-2 w-full rounded-xl border p-3 text-left transition ${selectedIncident?.id === incident.id ? 'border-cyan-400 bg-cyan-500/10' : 'border-white/10 bg-white/[0.04] hover:border-white/25'}`}>
                  <span className="flex items-center justify-between gap-2"><strong className="truncate font-mono text-xs">{asset.id}</strong><ChevronRight className="h-4 w-4 text-slate-500" /></span>
                  <span className="mt-1 block truncate text-[9px] text-slate-500">{readable(asset.warningType)}</span>
                  <span className={`mt-2 inline-flex rounded-full border px-2 py-1 text-[8px] font-black uppercase ${asset.recovered ? stateMeta.recovered.className : meta.className}`}>{asset.recovered ? 'Recovered' : meta.label}</span>
                </button>
              );
            })}

            {isLoading && <div className="p-5 text-center text-xs text-slate-400">Loading whole-night incidents…</div>}
            {!isLoading && ((level === 'parliament' && !parliamentRows.length) || (level === 'group' && !groupRows.length) || (level === 'lantern' && !lanternRows.length)) && (
              <div className="p-7 text-center"><AlertTriangle className="mx-auto h-6 w-6 text-slate-600" /><strong className="mt-3 block text-xs">No incidents at this level</strong><span className="mt-1 block text-[10px] text-slate-500">Try another incident type, recovery state, or search.</span></div>
            )}
          </div>
        </section>
      </div>

      <div className="pointer-events-none absolute bottom-[56px] right-3 top-3 z-20 hidden w-[360px] max-w-[calc(100vw-1.5rem)] lg:block">
        <button type="button" onClick={() => setShowDetails(true)} title="Show incident details" className={`pointer-events-auto absolute right-0 top-0 grid h-12 w-12 place-items-center rounded-xl border border-slate-500/40 bg-[#1e293b] text-slate-200 shadow-xl transition ${showDetails ? 'translate-x-5 scale-75 opacity-0 pointer-events-none' : ''}`}>
          <PanelRightOpen className="h-5 w-5" />
        </button>

        <section className={`pointer-events-auto absolute inset-0 flex origin-right flex-col overflow-hidden rounded-xl border border-slate-500/50 bg-[#080b10] text-slate-100 shadow-2xl transition duration-500 ${showDetails ? '' : 'translate-x-[105%] scale-x-95 opacity-0 pointer-events-none'}`}>
          <header className="flex items-center justify-between border-b border-white/10 px-3 py-3">
            <div><strong className="text-sm">Incident details</strong><span className="mt-1 block text-[9px] uppercase tracking-wider text-slate-500">Impact · recovery · maintenance</span></div>
            <button type="button" onClick={() => setShowDetails(false)} className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-slate-400 hover:bg-white/10"><PanelRightClose className="h-4 w-4" /></button>
          </header>

          {!selectedIncident ? (
            <div className="grid flex-1 place-items-center p-8 text-center"><div><MapPin className="mx-auto h-8 w-8 text-cyan-500/70" /><strong className="mt-4 block text-sm">Select a lantern incident</strong><p className="mt-2 text-xs leading-5 text-slate-500">Drill down through Parliament, group, and lantern, or click a map marker to inspect its impact, recovery, and maintenance work.</p></div></div>
          ) : (
            <div className="custom-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
              <section>
                <span className={`inline-flex rounded-full border px-2 py-1 text-[8px] font-black uppercase ${selectedState.className}`}>{selectedState.label}</span>
                <h2 className="mt-3 text-lg font-black">{selectedIncident.typeLabel}</h2>
                <p className="mt-1 text-xs text-slate-400">{selectedIncident.parliament} · {selectedIncident.groupId}</p>
                <button type="button" onClick={() => onFocusIncident(selectedIncident)} className="mt-3 flex h-9 items-center gap-2 rounded-lg bg-cyan-400 px-3 text-[10px] font-black uppercase text-slate-950 hover:bg-cyan-300"><MapPin className="h-3.5 w-3.5" />Focus on map</button>
              </section>

              <section>
                <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500">Whole-night result</h3>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Stat label="Affected" value={selectedIncident.affectedCount} tone="text-rose-300" />
                  <Stat label="Recovered" value={selectedIncident.recoveredCount} tone="text-emerald-300" />
                  <Stat label="Remaining" value={selectedIncident.remainingCount ?? selectedIncident.affectedCount} tone="text-amber-300" />
                  <Stat label="Severity" value={readable(selectedIncident.severity)} />
                </div>
              </section>

              <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <h3 className="flex items-center gap-2 text-xs font-black"><CheckCircle2 className="h-4 w-4 text-emerald-400" />Recovery determination</h3>
                <dl className="mt-3 space-y-2 text-[10px]">
                  <div className="flex justify-between gap-3"><dt className="text-slate-500">Method</dt><dd className="text-right font-bold">{selectedIncident.recoveryType || 'Not recovered'}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-slate-500">Evidence</dt><dd className="text-right font-bold">{selectedIncident.recoveredCount ? 'Linked alert resolved during selected operation night' : 'Warning remains unresolved'}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-slate-500">Last evidence</dt><dd className="text-right font-bold">{formatDate(selectedIncident.latestAt)}</dd></div>
                </dl>
              </section>

              <section>
                <h3 className="flex items-center gap-2 text-xs font-black"><Wrench className="h-4 w-4 text-amber-400" />Maintenance</h3>
                <div className="mt-2 space-y-2">
                  {selectedIncident.maintenance.map((issue) => (
                    <article key={issue.id || issue.issueNumber} className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3">
                      <span className="flex items-center justify-between gap-2"><strong className="truncate text-xs">{issue.issueNumber || issue.title}</strong><span className="rounded-full bg-amber-400/15 px-2 py-1 text-[8px] font-black uppercase text-amber-300">{readable(issue.status)}</span></span>
                      <p className="mt-2 text-[10px] leading-4 text-slate-400">{issue.actionNote || 'No maintenance action note recorded.'}</p>
                      <span className="mt-2 flex items-center gap-1 text-[9px] text-slate-500"><Clock3 className="h-3 w-3" />{formatDate(issue.updatedAt || issue.createdAt)} · {issue.assignedTo || 'Unassigned'}</span>
                    </article>
                  ))}
                  {!selectedIncident.maintenance.length && <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-[10px] text-slate-500">No maintenance ticket is linked by asset or group identity.</div>}
                </div>
              </section>

              <section>
                <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500">Lanterns in this incident</h3>
                <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                  {selectedIncident.assets.map((asset) => (
                    <div key={`${asset.id}:${asset.warningType}`} className="rounded-lg bg-white/[0.04] px-3 py-2 text-[10px]">
                      <span className="flex items-center justify-between gap-2"><strong className="truncate font-mono">{asset.id}</strong><span className={asset.recovered ? 'text-emerald-300' : 'text-rose-300'}>{asset.recovered ? 'Recovered' : 'Affected'}</span></span>
                      <span className="mt-1 block truncate text-slate-500">{readable(asset.warningType)} · {asset.voltage == null ? 'No voltage reading' : `${Number(asset.voltage).toFixed(1)} V`}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
