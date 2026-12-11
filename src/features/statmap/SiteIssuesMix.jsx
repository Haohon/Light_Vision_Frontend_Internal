/* eslint-disable react/prop-types */
/*
 * Last night's site issues as one ring (statMapData siteIssueMix): the pieces
 * that never overlap, so they add up to the lanterns with a site issue. A
 * piece, or its row, shows its figure on the map.
 */
import { shareText, siteIssueMix } from './statMapData';

const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const count = (value) => Number(value || 0).toLocaleString('en-US');

export default function SiteIssuesMix({ rows, activeKey, onSelect, loading = false }) {
  const mix = siteIssueMix(rows);
  let offset = 0;
  const arcs = mix.parts
    .filter((part) => part.count > 0)
    .map((part) => {
      const length = CIRCUMFERENCE * part.share;
      const arc = { ...part, length, offset };
      offset += length;
      return arc;
    });
  return (
    <div className="flex h-full items-center gap-3">
      <svg
        viewBox="0 0 120 120"
        className="h-24 w-24 shrink-0 xl:h-[112px] xl:w-[112px]"
        role="img"
        aria-label="Site issues by kind"
      >
        <circle
          cx="60"
          cy="60"
          r={RADIUS}
          fill="none"
          strokeWidth="14"
          className="stroke-slate-200 dark:stroke-slate-400/[0.12]"
        />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx="60"
            cy="60"
            r={RADIUS}
            fill="none"
            stroke={arc.color}
            strokeWidth={arc.metricKey === activeKey ? 17 : 14}
            strokeDasharray={`${Math.max(0, arc.length - (arcs.length > 1 ? 1.5 : 0))} ${CIRCUMFERENCE}`}
            strokeDashoffset={-arc.offset}
            transform="rotate(-90 60 60)"
            className="cursor-pointer"
            onClick={() => onSelect(arc.metricKey)}
          >
            <title>{`${arc.fullLabel}: ${count(arc.count)} (${shareText(arc.share)})`}</title>
          </circle>
        ))}
        <text
          x="60"
          y="58"
          textAnchor="middle"
          className="fill-slate-900 text-[17px] font-extrabold dark:fill-slate-50"
        >
          {loading ? '—' : count(mix.total)}
        </text>
        <text x="60" y="73" textAnchor="middle" className="fill-slate-500 text-[9px]">
          lanterns
        </text>
      </svg>
      <ul className="min-w-0 flex-1 text-[11px]">
        {mix.parts.map((part) => {
          const active = part.metricKey === activeKey;
          return (
            <li key={part.key}>
              <button
                type="button"
                onClick={() => onSelect(part.metricKey)}
                aria-pressed={active}
                title={`${part.fullLabel} · show it on the map`}
                className={`grid w-full grid-cols-[10px_minmax(0,1fr)_auto_34px] items-center gap-1.5 border-b border-slate-200 px-1 py-[5px] text-left transition-colors dark:border-slate-400/10 ${
                  active
                    ? 'bg-sky-50 dark:bg-sky-400/10'
                    : 'hover:bg-slate-100 dark:hover:bg-white/[0.04]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: part.color }}
                />
                <span className="truncate text-slate-600 dark:text-slate-300">{part.label}</span>
                <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {loading ? '—' : count(part.count)}
                </span>
                <span className="text-right tabular-nums text-slate-500">
                  {loading ? '' : shareText(part.share)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
