/* eslint-disable react/prop-types */
/*
 * Last night's blackout groups as a top-10 board on the Test map (user,
 * 18 Nov 2026): "use this last night blackout group leader board, and show
 * the top 10 blackout group with maybe the earliest, and when user click
 * every row, they can see directly in the map with their area and individual
 * lantern just like how live map do".
 *
 * The groups and their numbers are the Statistic page's own (its Blackout
 * groups list): the lanterns counted on a group are the ones that lost power.
 *
 * Since 19 Nov each order puts its own figure at the right of the row and
 * draws its own bar (RankedBoard.jsx): Earliest shows the time the power
 * went and the night bar with the dark spell on it; Most lanterns and
 * Longest dark show the count or the minutes, with a bar against the top
 * group's.
 *
 * Since 4 Dec 2026 it is a panel of the command-centre layout (left column)
 * instead of a board floating over the map.
 */
import { ZapOff } from 'lucide-react';
import { clock, darkMinutes, howItEnded } from '../statistics/blackoutGroupText';
import { BLACKOUT_SORTS, nightSpan, sharesOfTop } from './statMapData';
import RankedBoard from './RankedBoard';
import CommandPanel from './CommandPanel';

const CAPTIONS = {
  earliest: 'First to lose power at the top',
  largest: 'Most lanterns lost power at the top',
  longest: 'Dark the longest at the top',
};

const areaText = (group) =>
  String(group.parlimen || '')
    .replace(/^parlimen\s+/i, '')
    .trim() || 'Unknown area';
const lanternsText = (count) => `${count} ${count === 1 ? 'lantern' : 'lanterns'}`;
const minutesText = (minutes) => (minutes === null ? '' : `${minutes} min dark`);

function boardRows(groups, sortKey, reportDate) {
  const counts = groups.map((group) => group.critical.length);
  const minutes = groups.map((group) => darkMinutes(group));
  const shares =
    sortKey === 'largest'
      ? sharesOfTop(counts)
      : sortKey === 'longest'
        ? sharesOfTop(minutes.map((value) => (value === null ? NaN : value)))
        : null;

  return groups.map((group, index) => {
    const count = counts[index];
    const dark = minutes[index];
    const cut = clock(group.started_at) || '—';
    const base = {
      id: group.id,
      name: group.name,
      title: `Show ${group.name} on the map`,
      detail: howItEnded(group),
    };
    if (sortKey === 'largest') {
      return {
        ...base,
        value: count.toLocaleString('en-US'),
        unit: count === 1 ? 'lantern' : 'lanterns',
        sub: `${areaText(group)} · lost power ${cut}`,
        aside: minutesText(dark),
        bar: { share: shares[index] },
      };
    }
    if (sortKey === 'longest') {
      return {
        ...base,
        value: dark === null ? '—' : dark.toLocaleString('en-US'),
        unit: dark === null ? '' : 'min dark',
        sub: `${areaText(group)} · lost power ${cut}`,
        aside: lanternsText(count),
        bar: { share: shares[index] },
      };
    }
    return {
      ...base,
      value: cut,
      unit: '',
      sub: `${areaText(group)} · ${lanternsText(count)}`,
      aside: minutesText(dark),
      bar: { span: nightSpan(group, reportDate) },
    };
  });
}

export default function BlackoutLeaderboard({
  groups = [],
  total = 0,
  sortKey,
  onSort,
  selectedId,
  onSelect,
  reportDate,
  loading = false,
  className = '',
}) {
  const span = sortKey !== 'largest' && sortKey !== 'longest';
  const lanterns = groups.reduce((sum, group) => sum + group.critical.length, 0);
  return (
    <CommandPanel
      title="Blackout groups"
      icon={ZapOff}
      ariaLabel="Last night's blackout groups"
      meta={
        loading
          ? '…'
          : total
            ? total > groups.length
              ? `top ${groups.length} of ${total}`
              : `${total} · ${lanterns.toLocaleString('en-US')} lanterns`
            : 'none'
      }
      className={className}
    >
      <RankedBoard
        accent="violet"
        ariaLabel="Last night's blackout groups"
        caption={CAPTIONS[sortKey] || CAPTIONS.earliest}
        sorts={BLACKOUT_SORTS}
        sortKey={sortKey}
        onSort={onSort}
        sortLabel="Order the groups by"
        rows={total > 0 ? boardRows(groups, sortKey, reportDate) : []}
        selectedId={selectedId}
        onSelect={onSelect}
        empty={loading ? 'Loading last night…' : 'No blackout groups last night'}
        footer={
          span
            ? { left: '19:00', middle: 'bar = when it was dark', right: '07:00' }
            : { left: '', middle: 'bar = against the top group', right: '' }
        }
      />
    </CommandPanel>
  );
}
