/* eslint-disable react/prop-types */
/*
 * Up to three sentences about the night (statMapData nightFindings), as the
 * alert strips of the approved command-centre picture. Each one shows what
 * it is about when pressed: the road group, the area, or the blackout group.
 */
import { AlertTriangle, ZapOff } from 'lucide-react';

// Written out whole so the build finds every class.
const TONES = {
  red: 'border-red-500 bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/45 dark:text-red-200 dark:hover:bg-red-900/45',
  amber:
    'border-amber-500 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/45 dark:text-amber-200 dark:hover:bg-amber-900/45',
  violet:
    'border-violet-500 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:border-violet-400 dark:bg-violet-950/45 dark:text-violet-200 dark:hover:bg-violet-900/45',
};

export default function KeyFindings({ findings = [], onAction, loading = false }) {
  if (loading)
    return <p className="py-3 text-center text-[11px] text-slate-500">Loading last night…</p>;
  if (!findings.length)
    return (
      <p className="py-3 text-center text-[11px] text-slate-500">Nothing stood out last night.</p>
    );
  return (
    <ul className="space-y-1.5">
      {findings.map((finding) => {
        const Icon = finding.tone === 'violet' ? ZapOff : AlertTriangle;
        return (
          <li key={finding.key}>
            <button
              type="button"
              onClick={() => onAction?.(finding.action)}
              title="Show it on the map"
              className={`block w-full rounded border-l-[3px] px-2.5 py-1.5 text-left transition-colors ${TONES[finding.tone] || TONES.amber}`}
            >
              <span className="flex items-center gap-1.5 text-[11.5px] font-bold">
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{finding.title}</span>
              </span>
              <span className="block text-[11px] text-slate-700 dark:text-slate-200">
                {finding.text}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
