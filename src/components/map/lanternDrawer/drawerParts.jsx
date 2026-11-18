/* eslint-disable react/prop-types */
/*
 * The lantern drawer's small parts: its error boundary, card facts, panel header and telemetry table rows, and the tab and colour constants.
 *
 * Moved verbatim out of LanternDetailsDrawer.jsx.
 */
import { Component } from 'react';
import { Ban, CircleHelp, Lightbulb, LightbulbOff } from 'lucide-react';
import {
  DEVICE_HEALTH,
  SEVERITY_CRITICAL,
  SEVERITY_MAJOR,
  SEVERITY_WARNING,
} from '../../../features/map/lanternCardSummary';

class DrawerErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(previousProps) {
    if (previousProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-lg border border-rose-400/40 bg-rose-50/90 px-3 py-2 text-[11px] font-bold text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200">
          {this.props.message || 'Unable to render lantern details for this record.'}
        </div>
      );
    }

    return this.props.children;
  }
}

/*
 * The right-hand column's three views. The Lantern Details card on the left
 * never changes with them; only this column does.
 */
const DETAIL_TAB_PRIMARY = 'primary';
const DETAIL_TAB_HISTORY = 'history';
const DETAIL_TAB_TELEMETRY = 'telemetry';
// Historical only (user, 11 Nov 2026): everything that happened to the lantern.
const DETAIL_TAB_INCIDENTS = 'incidents';
// Not a tab any more: opened by the Field Report button on the card's header
// (user spec 2026-10-19), into the same right-hand column.
const DETAIL_TAB_FIELD_REPORT = 'field-report';
const CARD_DETAILS_STORAGE_KEY = 'lv.lanternCard.detailsOpen';

// The card's headline cells: ON / OFF / UNKNOWN as the map draws them, and
// device health and severity in the map's own fault colours.
const OPERATING_VALUE_CLASS = {
  ON: 'text-[#8f6608] dark:text-[#f0c552]',
  OFF: 'text-blue-600 dark:text-blue-300',
  UNKNOWN: 'text-slate-500 dark:text-slate-300',
  LIFECYCLE: 'text-slate-500 dark:text-slate-300',
};
const OPERATING_ICON = { ON: Lightbulb, OFF: LightbulbOff, UNKNOWN: CircleHelp, LIFECYCLE: Ban };
const OPERATING_FAULT_CLASS = 'text-rose-600 dark:text-rose-300';
const HEALTH_TONE_CLASS = {
  [DEVICE_HEALTH.NORMAL]: 'text-emerald-600 dark:text-emerald-300',
  [DEVICE_HEALTH.NODE_DEGRADED]: 'text-amber-600 dark:text-amber-300',
  [DEVICE_HEALTH.NODE_FAULTY]: 'text-rose-600 dark:text-rose-300',
  [DEVICE_HEALTH.LANTERN_FAULTY]: 'text-rose-600 dark:text-rose-300',
  [DEVICE_HEALTH.MULTIPLE]: 'text-rose-600 dark:text-rose-300',
  [DEVICE_HEALTH.UNKNOWN]: 'text-slate-500 dark:text-slate-300',
};
const SEVERITY_TONE_CLASS = {
  [SEVERITY_CRITICAL]: 'text-rose-600 dark:text-rose-400',
  [SEVERITY_MAJOR]: 'text-orange-600 dark:text-orange-300',
  [SEVERITY_WARNING]: 'text-amber-600 dark:text-amber-300',
};

// One of the card's four headline cells.
const CardFact = ({
  label,
  labelExtra = null,
  icon: Icon,
  iconClass,
  value,
  valueClass,
  title,
  compact = false,
  children,
}) => (
  <div
    className="min-w-0 rounded-lg border border-cyan-400/20 bg-white/55 px-2 py-1.5 dark:border-cyan-400/15 dark:bg-slate-950/35"
    title={title}
  >
    <div className="flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-300">
      <Icon className={`h-3 w-3 shrink-0 ${iconClass || ''}`} aria-hidden="true" />
      <span className="truncate">{label}</span>
      {labelExtra}
    </div>
    <div
      className={`mt-0.5 font-black leading-tight [overflow-wrap:anywhere] ${compact ? 'text-xs sm:text-[13px]' : 'text-sm sm:text-[15px]'} ${valueClass || 'text-slate-950 dark:text-white'}`}
    >
      {value}
    </div>
    {children}
  </div>
);

// Title and subtitle on the left, badges or controls on the right: the same
// header for all three views, so switching tabs never moves the chart.
const DetailPanelHeader = ({ title, subtitle, subtitleTitle, children }) => (
  <div className="mb-1.5 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
    <div className="min-w-0 flex-1">
      <h3 className="text-xs sm:text-sm font-black leading-tight text-slate-900 dark:text-white">
        {title}
      </h3>
      {subtitle && (
        <p
          className="mt-0.5 break-words text-[10px] font-semibold leading-snug text-slate-500 dark:text-slate-400"
          title={subtitleTitle || subtitle}
        >
          {subtitle}
        </p>
      )}
    </div>
    {children && (
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">{children}</div>
    )}
  </div>
);

const TELEMETRY_STATUS_TONE_CLASS = {
  ok: 'text-emerald-600 dark:text-emerald-300',
  warn: 'text-amber-600 dark:text-amber-300',
  bad: 'text-rose-600 dark:text-rose-300',
};

// One line per field where the width allows: the plain name, then the raw
// field name it came from, muted, for whoever needs to match it to the feed.
const TelemetryTableRow = ({ row, known }) => (
  <tr className="text-[11px] leading-tight">
    <td className="px-2 py-[3px] align-top [overflow-wrap:anywhere]">
      <span
        className={`font-black text-slate-800 dark:text-slate-100 ${known ? '' : 'font-mono text-[10px]'}`}
      >
        {row.label}
      </span>
      {known && row.field !== row.label && (
        <span className="ml-1.5 font-mono text-[9px] font-bold text-slate-400 dark:text-slate-500">
          {row.field}
        </span>
      )}
    </td>
    <td
      className="px-2 py-[3px] text-right align-top font-mono font-bold text-slate-900 [overflow-wrap:anywhere] dark:text-white"
      title={row.empty ? 'No value in this record' : row.value}
    >
      {row.empty ? <span className="text-slate-400 dark:text-slate-500">—</span> : row.value}
    </td>
    <td className="px-2 py-[3px] align-top font-bold text-slate-500 dark:text-slate-400">
      {row.unit || '—'}
    </td>
    <td
      className={`px-2 py-[3px] align-top font-black [overflow-wrap:anywhere] ${row.status ? TELEMETRY_STATUS_TONE_CLASS[row.tone] || 'text-slate-700 dark:text-slate-200' : 'text-slate-400 dark:text-slate-500'}`}
    >
      {row.status || '—'}
    </td>
  </tr>
);

export {
  CARD_DETAILS_STORAGE_KEY,
  CardFact,
  DETAIL_TAB_FIELD_REPORT,
  DETAIL_TAB_HISTORY,
  DETAIL_TAB_INCIDENTS,
  DETAIL_TAB_PRIMARY,
  DETAIL_TAB_TELEMETRY,
  DetailPanelHeader,
  DrawerErrorBoundary,
  HEALTH_TONE_CLASS,
  OPERATING_FAULT_CLASS,
  OPERATING_ICON,
  OPERATING_VALUE_CLASS,
  SEVERITY_TONE_CLASS,
  TelemetryTableRow,
};
