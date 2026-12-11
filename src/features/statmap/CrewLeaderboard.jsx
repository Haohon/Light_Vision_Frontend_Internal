/* eslint-disable react/prop-types */
/*
 * "Where to send a crew first" on the Test map, beside the Site issues panel
 * (user, 19 Nov 2026: "this leaderboard please add to the right hand side
 * beside the site issues side bar, like how the left hand side blackout
 * groups did, the same size of the box").
 *
 * The road groups and their numbers are the Statistic page's own (its list
 * of the same name, buildRoadNightOutcomes): the road groups with the most
 * faulty lanterns last night, ranked by how many lamps are broken, not by
 * percentage. Pressing a row draws that road on the map.
 *
 * Since 4 Dec 2026 it is a panel of the command-centre layout (right column),
 * each row's share of its road in a badge, red from 20%.
 */
import { Wrench } from 'lucide-react';
import { sharesOfTop } from './statMapData';
import RankedBoard from './RankedBoard';
import CommandPanel from './CommandPanel';

const count = (value) => Number(value || 0).toLocaleString('en-US');
const areaText = (road) =>
  String(road.parliament || '')
    .replace(/^parlimen\s+/i, '')
    .trim() || 'Unknown area';
const shareText = (road) =>
  road.total > 0 ? `${Math.round((road.faulted / road.total) * 100)}%` : '';

export default function CrewLeaderboard({
  roads = null,
  selectedKey,
  onSelect,
  detail = '',
  loading = false,
  className = '',
}) {
  const top = roads?.top || [];
  const shares = sharesOfTop(top.map((road) => road.faulted));
  const rows = top.map((road, index) => {
    const share = road.total > 0 ? road.faulted / road.total : 0;
    return {
      id: road.key,
      name: road.name,
      value: count(road.faulted),
      unit: 'faulty',
      sub: areaText(road),
      aside: `of ${count(road.total)}`,
      badge: road.total > 0 ? { text: shareText(road), hot: share >= 0.2 } : null,
      bar: { share: shares[index] },
      title: `Show ${road.name} on the map`,
      detail: road.key === selectedKey ? detail : '',
    };
  });

  return (
    <CommandPanel
      title="Most Fault Lanterns"
      icon={Wrench}
      ariaLabel="Road groups with the most faulty lanterns last night"
      meta={
        loading
          ? '…'
          : top.length
            ? `top ${top.length} of ${count(roads.groupCount)} road groups`
            : ''
      }
      className={className}
    >
      <RankedBoard
        accent="rose"
        ariaLabel="Road groups with the most faulty lanterns last night"
        caption="Most faulty lanterns at the top · press a row"
        rows={rows}
        selectedId={selectedKey}
        onSelect={onSelect}
        empty={loading ? 'Loading last night…' : 'No faulty lanterns last night'}
        footer={{
          left: `${count(roads?.faultyTotal)} faulty in all`,
          middle: '',
          right: 'bar = against the top road',
        }}
      />
    </CommandPanel>
  );
}
