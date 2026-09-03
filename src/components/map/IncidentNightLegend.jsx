/* eslint-disable react/prop-types */
import { memo } from 'react';
import { MousePointerClick } from 'lucide-react';
import {
  INCIDENT_NIGHT_TYPES,
  INCIDENT_NIGHT_TYPE_ORDER,
} from '../../features/incidents/incidentNightMap';
import IncidentNightGlyph from './IncidentNightGlyph';

const STATUS_ROWS = [
  { key: 'affected', label: 'Still affected', color: '#e11d48', shape: 'pin' },
  { key: 'recovered', label: 'Recovered', color: '#16a34a', shape: 'disc', glyph: 'check' },
  { key: 'repeated', label: 'Repeated (3x+)', color: '#7c3aed', shape: 'disc', text: '3+' },
  { key: 'normal', label: 'Normal / No incident', color: '#475569', shape: 'disc', glyph: 'lantern' },
];

const Marker = ({ color, shape, glyph, text }) => (
  <span
    className={`flex h-6 w-6 items-center justify-center border-2 border-white/85 text-[9px] font-black text-white ${shape === 'pin' ? 'rounded-full rounded-bl-[3px] rotate-45' : 'rounded-full'
      }`}
    style={{ backgroundColor: color }}
  >
    <span className={shape === 'pin' ? '-rotate-45' : ''}>
      {text || <IncidentNightGlyph glyph={glyph || 'lantern'} className="h-3.5 w-3.5" />}
    </span>
  </span>
);

function IncidentNightLegend({ onHide }) {
  return (
    <section className="pointer-events-auto absolute left-[352px] top-3 z-20 w-[228px] rounded-2xl border border-white/12 bg-slate-950/85 p-3 text-slate-200 shadow-[0_24px_70px_-30px_rgba(0,0,0,0.95)] backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <h3 className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-100">Map legend</h3>
        <button
          type="button"
          onClick={onHide}
          className="text-[9px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-200"
        >
          Hide
        </button>
      </div>

      <p className="mt-3 text-[9px] font-black uppercase tracking-wider text-slate-500">By status (primary)</p>
      <ul className="mt-2 space-y-2">
        {STATUS_ROWS.map((row) => (
          <li key={row.key} className="flex items-center gap-2.5">
            <Marker {...row} />
            <span className="text-[10px] font-semibold text-slate-300">{row.label}</span>
          </li>
        ))}
      </ul>

      <p className="mt-4 text-[9px] font-black uppercase tracking-wider text-slate-500">By incident type (icon)</p>
      <ul className="mt-2 space-y-2">
        {INCIDENT_NIGHT_TYPE_ORDER.map((key) => {
          const meta = INCIDENT_NIGHT_TYPES[key];
          return (
            <li key={key} className="flex items-center gap-2.5">
              <span
                className="flex h-6 w-6 items-center justify-center rounded-lg"
                style={{ backgroundColor: `${meta.color}22`, border: `1px solid ${meta.color}66` }}
              >
                <IncidentNightGlyph glyph={meta.glyph} className="h-3.5 w-3.5" style={{ color: meta.color }} />
              </span>
              <span className="text-[10px] font-semibold text-slate-300">{meta.label}</span>
            </li>
          );
        })}
      </ul>

      <p className="mt-4 flex items-center gap-2 border-t border-white/10 pt-2.5 text-[9px] text-slate-500">
        <MousePointerClick className="h-3 w-3" />
        Click a marker to view details
      </p>
    </section>
  );
}

export default memo(IncidentNightLegend);
