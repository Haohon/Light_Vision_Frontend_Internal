import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import {
  METRIC_BY_KEY,
  areaFigureRows,
  areaLabelPoints,
  buildAreaIndex,
  compactBlackoutGroups,
  densestStartWindow,
  metricFigure,
  morningLabel,
  nightFindings,
  shareText,
  shortLabel,
  siteIssueMix,
  timelineDots,
} from '../src/features/statmap/statMapData.js';

/*
 * The Test map as a command centre (user, 4 Dec 2026: "something like the
 * image ... where the data visualization clearly arrange and place
 * properly"). These are the figures its tiles, by-area chart, ring, timeline
 * and findings show, counted from the same per-area rows as before.
 */

// Per-area rows as areaChartRows builds them (only the keys used here).
const ROWS = [
  {
    name: 'SEPUTEH',
    total: 400,
    operating_ON: 300,
    device_LANTERN: 40,
    site_GROUP_POWER_LOSS: 9,
    site_SUPPLY_LOSS: 12,
    site_VOLTAGE: 5,
    site_UNDER_VOLTAGE: 4,
    site_OVER_VOLTAGE: 1,
    seg_site_GROUP_POWER_LOSS: 9,
    seg_site_POWER_LOSS: 3,
    seg_site_LATE_POWER_ON: 20,
    seg_site_VOLTAGE: 5,
  },
  {
    name: 'CHERAS',
    total: 600,
    operating_ON: 100,
    device_LANTERN: 10,
    site_GROUP_POWER_LOSS: 0,
    site_SUPPLY_LOSS: 2,
    site_VOLTAGE: 2,
    site_UNDER_VOLTAGE: 1,
    site_OVER_VOLTAGE: 1,
    seg_site_GROUP_POWER_LOSS: 0,
    seg_site_POWER_LOSS: 2,
    seg_site_LATE_POWER_ON: 8,
    seg_site_VOLTAGE: 2,
  },
];

test('a tile shows its lanterns and their share of the night', () => {
  const figure = metricFigure(METRIC_BY_KEY.device_LANTERN, ROWS, 3);
  assert.equal(figure.value, 50);
  assert.equal(figure.share, 50 / 1000);
  assert.equal(figure.detail, null);
  assert.equal(shareText(figure.share), '5.0%');
  assert.equal(shareText(0), '0%');
  assert.equal(shareText(0.0004), '<0.1%');
  assert.equal(shareText(0.42), '42%');
});

test('the blackout tile counts groups, its lanterns under them, as Statistic does', () => {
  const figure = metricFigure(METRIC_BY_KEY.site_GROUP_POWER_LOSS, ROWS, 3);
  assert.equal(figure.value, 3);
  assert.equal(figure.lanterns, 9);
  assert.equal(figure.detail, '9 lanterns');
  assert.equal(metricFigure(METRIC_BY_KEY.site_VOLTAGE, ROWS).detail, '5 low · 2 high');
  assert.equal(shortLabel(METRIC_BY_KEY.site_GROUP_POWER_LOSS), 'Blackout groups');
  assert.equal(shortLabel(METRIC_BY_KEY.device_LANTERN), 'Lantern fault');
});

test('the by-area chart follows the picked figure, most first', () => {
  const rows = areaFigureRows(ROWS, 'device_LANTERN');
  assert.deepEqual(
    rows.map((row) => [row.name, row.count]),
    [
      ['SEPUTEH', 40],
      ['CHERAS', 10],
    ],
  );
  assert.equal(rows[0].share, 0.1);
  assert.deepEqual(
    areaFigureRows(ROWS, 'operating_ON').map((row) => row.name),
    ['SEPUTEH', 'CHERAS'],
  );
});

test('the site ring adds up without counting a blackout lantern twice', () => {
  const mix = siteIssueMix(ROWS);
  assert.equal(mix.total, 9 + 5 + 28 + 7);
  assert.deepEqual(
    mix.parts.map((part) => [part.metricKey, part.count]),
    [
      ['site_GROUP_POWER_LOSS', 9],
      ['site_SUPPLY_LOSS', 5],
      ['site_LATE_POWER_ON', 28],
      ['site_VOLTAGE', 7],
    ],
  );
  const shares = mix.parts.reduce((sum, part) => sum + part.share, 0);
  assert.ok(Math.abs(shares - 1) < 1e-9);
});

// Last night's groups as the night report sends them (19:00 = 11:00 UTC).
const group = (id, name, startUtc, lanterns, parlimen = 'Parlimen Seputeh') => ({
  id,
  name,
  parlimen,
  status: 'ended',
  started_at: startUtc,
  ended_at: new Date(Date.parse(startUtc) + 5 * 60000).toISOString(),
  member_ids: Array.from({ length: lanterns }, (_, index) => `${id}-${index}`),
  critical_lanterns: Array.from({ length: lanterns }, (_, index) => ({
    lantern_id: `${id}-${index}`,
    cut_at: startUtc,
  })),
});
// 3 Dec 19:00 -> 4 Dec 07:00 MYT; report date = the morning.
const NIGHT = compactBlackoutGroups([
  group('a', 'SP_SJKM', '2026-12-03T11:00:00Z', 3),
  group('b', 'S_JKL', '2026-12-03T14:16:00Z', 21, 'Parlimen Lembah Pantai'),
  group('c', 'SP_4/109F', '2026-12-03T22:51:00Z', 20),
  group('d', 'SP_JCD', '2026-12-03T22:56:00Z', 5),
  group('e', 'SP_KLS', '2026-12-03T22:58:00Z', 19),
  group('f', 'PHMP', '2026-12-03T22:59:00Z', 7, 'Parlimen Bukit Bintang'),
]);

test('the timeline puts each group where it went dark, stacking close ones', () => {
  const dots = timelineDots(NIGHT, '2026-12-04');
  assert.equal(dots.length, 6);
  assert.equal(dots[0].name, 'SP_SJKM');
  assert.equal(dots[0].x, 0);
  assert.equal(dots[0].clock, '19:00');
  assert.equal(dots[0].area, 'Seputeh');
  // 06:51, 06:56, 06:58, 06:59 sit within a few minutes: they stack.
  const dawn = dots.filter((dot) => dot.x > 0.9);
  assert.deepEqual(dawn.map((dot) => dot.level).sort(), [0, 1, 2, 3]);
  assert.equal(morningLabel('2026-12-04'), '4 Dec');
});

test('the tightest bunch of blackouts is found', () => {
  const bunch = densestStartWindow(NIGHT);
  assert.equal(bunch.count, 4);
  assert.deepEqual(bunch.ids, ['c', 'd', 'e', 'f']);
  assert.equal(densestStartWindow(NIGHT.slice(0, 1)), null);
});

const ROADS = {
  top: [
    { key: 'S_JKL', name: 'S_JKL', parliament: 'Parlimen Lembah Pantai', total: 593, faulted: 97 },
    { key: 'SP_SJKM', name: 'SP_SJKM', parliament: 'Parlimen Seputeh', total: 221, faulted: 54 },
    { key: 'SP_KLS', name: 'SP_KLS', parliament: 'Parlimen Seputeh', total: 371, faulted: 49 },
    { key: 'SP_4/109F', name: 'SP_4/109F', parliament: 'Parlimen Seputeh', total: 40, faulted: 20 },
    { key: 'TINY', name: 'TINY', parliament: 'Parlimen Seputeh', total: 4, faulted: 3 },
  ],
};

test('key findings: worst road share, the crowded area, the dawn bunch', () => {
  const findings = nightFindings({ roads: ROADS, groups: NIGHT, rows: ROWS });
  assert.deepEqual(
    findings.map((finding) => finding.key),
    ['worst-road', 'area-roads', 'blackout-bunch'],
  );
  const [road, area, bunch] = findings;
  // 3 of 4 is too few lanterns to mean much; 20 of 40 is the worst share.
  assert.equal(road.title, 'SP_4/109F · Seputeh');
  assert.equal(road.text, 'Half its lanterns faulty · 20 of 40');
  assert.deepEqual(road.action, { type: 'road', key: 'SP_4/109F' });
  assert.equal(area.title, 'Seputeh');
  assert.equal(area.text, '4 of the 5 worst road groups');
  assert.deepEqual(area.action, { type: 'area', name: 'SEPUTEH' });
  assert.equal(bunch.title, 'Dawn blackouts');
  assert.equal(bunch.text, '4 of 6 groups went dark 06:51–06:59');
});

test('key findings fall back to what the night has', () => {
  const spread = nightFindings({
    roads: { top: [ROADS.top[0], ROADS.top[1]] },
    groups: NIGHT.slice(0, 2),
    rows: ROWS,
  });
  assert.deepEqual(
    spread.map((finding) => finding.key),
    ['worst-road', 'area-faults', 'first-blackout'],
  );
  assert.equal(spread[1].text, '40 of 50 lantern faults (80%)');
  assert.equal(spread[2].title, 'First blackout · SP_SJKM');
  assert.deepEqual(nightFindings({}), []);
});

test('the page is laid out as the approved command centre', () => {
  const page = readFileSync('src/components/StatisticMapPage.jsx', 'utf8');
  for (const part of [
    'MetricTiles',
    'AreaBreakdown',
    'KeyFindings',
    'NightTimeline',
    'SiteIssuesMix',
    'BlackoutLeaderboard',
    'CrewLeaderboard',
  ])
    assert.match(page, new RegExp(`<${part}\\b`), `${part} is on the page`);
  assert.match(page, /Night operations centre/i);
  // The old floating panels are gone.
  assert.doesNotMatch(page, /StatMapSectionChart/);
  assert.equal(existsSync('src/features/statmap/StatMapSectionChart.jsx'), false);
});

test('the page is called Analytic, and its old Test address still opens it', () => {
  const routes = readFileSync('src/utils/pageRoutes.js', 'utf8');
  assert.match(routes, /statmap: 'analytic'/);
  assert.match(routes, /statmap: 'Analytic'/);
  assert.match(routes, /ROUTE_PAGES\.test = 'statmap'/);
  const header = readFileSync('src/components/Header.jsx', 'utf8');
  assert.match(header, /id: 'statmap', label: 'Analytic'/);
});

test('the Analytic page follows the light theme (user, 4 Dec 2026)', () => {
  const page = readFileSync('src/components/StatisticMapPage.jsx', 'utf8');
  // No longer pinned dark: every colour has its light value beside the dark one.
  assert.doesNotMatch(page, /className="dark /);
  assert.match(page, /useBasemapTheme\(\{\s*isBasemapDark: isDark/);
  assert.match(page, /MAP_INK\[isDark \? 'dark' : 'light'\]/);
  const app = readFileSync('src/App.jsx', 'utf8');
  // Only the Live Map keeps dark chrome in the light theme.
  assert.match(app, /const keepsDarkChrome = currentPage === 'map';/);
  assert.match(app, /keepsDarkChrome \|\| theme === 'dark' \? 'dark theme-dark'/);
  for (const file of [
    'CommandPanel',
    'MetricTiles',
    'AreaBreakdown',
    'MetricMeters',
    'KeyFindings',
    'NightTimeline',
    'SiteIssuesMix',
    'RankedBoard',
  ]) {
    const source = readFileSync(`src/features/statmap/${file}.jsx`, 'utf8');
    assert.match(source, /dark:/, `${file} has dark-theme colours beside its light ones`);
  }
});

test('the Analytic map wears the modern design (user, 4 Dec 2026)', () => {
  const page = readFileSync('src/components/StatisticMapPage.jsx', 'utf8');
  // Dark theme: a dimmed satellite ground, just under the areas.
  assert.match(
    page,
    /isDark && areaShapes && \(\s*<Source\s+id="statmap-satellite-src"\s+type="raster"/,
  );
  assert.match(page, /id="statmap-satellite"\s+type="raster"\s+beforeId="statmap-area-hit"/);
  // Each area tinted by its share of the figure, a glowing edge round it.
  for (const id of [
    'statmap-area-hit',
    'statmap-area-tint',
    'statmap-area-glow',
    'statmap-area-edge',
  ])
    assert.match(page, new RegExp(`id="${id}"`), id);
  assert.match(page, /'fill-opacity': AREA_TINT/);
  // Names with the figure's count, as tags that pick the area.
  assert.match(page, /<AreaTag\b/);
  assert.match(page, /selectArea\(point\.name\)/);
  assert.doesNotMatch(page, /id="statmap-area-label"/);
  assert.doesNotMatch(page, /statmap-area-line/);
  // The lanterns view's dots glow.
  assert.match(page, /id="statmap-dots-glow"/);
});

test('a picked area shows no border line and no colour inside (user, 4 Dec 2026)', () => {
  const page = readFileSync('src/components/StatisticMapPage.jsx', 'utf8');
  // Tint, glow and edge all go with an area picked.
  for (const id of ['statmap-area-tint', 'statmap-area-glow', 'statmap-area-edge'])
    assert.match(
      page,
      new RegExp(
        `id="${id}"\\s+type="(fill|line)"\\s+layout=\\{\\{ visibility: selectedArea \\? 'none' : 'visible' \\}\\}`,
      ),
      id,
    );
  // And the street map's own boundary lines.
  assert.match(
    page,
    /isBasemapBoundary\(layer\)\) map\.setLayoutProperty\(layer\.id, 'visibility', visibility\)/,
  );
  assert.match(page, /const visibility = selectedArea \? 'none' : 'visible';/);
});

test('an area tag sits inside its area, even a bent one', () => {
  // A U: its centre of mass falls in the gap between the arms.
  const u = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { Parliament: 'Seputeh' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [3, 0],
              [3, 3],
              [2, 3],
              [2, 1],
              [1, 1],
              [1, 3],
              [0, 3],
              [0, 0],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { Parliament: 'Cheras' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [10, 0],
              [12, 0],
              [12, 2],
              [10, 2],
              [10, 0],
            ],
          ],
        },
      },
    ],
  };
  const points = areaLabelPoints(buildAreaIndex(u));
  assert.deepEqual(
    points.map((point) => point.name),
    ['SEPUTEH', 'CHERAS'],
  );
  const [bent, square] = points;
  assert.deepEqual([square.longitude, square.latitude], [11, 1]);
  // Inside the U's material, not in its gap (x between 1 and 2 above y = 1).
  const inGap = bent.longitude > 1 && bent.longitude < 2 && bent.latitude > 1;
  assert.equal(inGap, false);
  assert.ok(bent.longitude >= 0 && bent.longitude <= 3 && bent.latitude >= 0 && bent.latitude <= 3);
});

test('crowded area tags give way to the bigger count, the picked one always stays', async () => {
  const { declutterTags } = await import('../src/features/statmap/useTagDeclutter.js');
  const box = (id, priority, left, top, width = 80, height = 16) => ({
    id,
    priority,
    left,
    top,
    right: left + width,
    bottom: top + height,
    // The count bubble at the tag's right end.
    bubble: { left: left + width - 20, top, right: left + width, bottom: top + height },
  });
  const shown = declutterTags([
    box('KEPONG', 0, 100, 100),
    box('BATU', 0, 110, 104),
    box('SEPUTEH', 493, 300, 300),
    // Its name runs into Seputeh's tag, its bubble clears it.
    box('BANDAR TUN RAZAK', 61, 330, 318),
    box('CHERAS', 11, 400, 500),
  ]);
  assert.equal(shown.get('SEPUTEH'), 'full');
  assert.equal(shown.get('BANDAR TUN RAZAK'), 'bubble');
  assert.equal(shown.get('CHERAS'), 'full');
  assert.equal(shown.get('KEPONG'), 'full');
  assert.equal(shown.get('BATU'), 'hidden');
  // The picked area outranks any count.
  const picked = declutterTags([
    box('SEPUTEH', 493, 300, 300),
    box('LEMBAH PANTAI', Number.MAX_SAFE_INTEGER, 300, 296),
  ]);
  assert.equal(picked.get('LEMBAH PANTAI'), 'full');
  assert.equal(picked.get('SEPUTEH'), 'hidden');
});

test('a refresh in the light theme never flashes the dark basemap (user, 4 Dec 2026)', () => {
  const page = readFileSync('src/components/StatisticMapPage.jsx', 'utf8');
  // Out of sight until the theme's colours are on, then shown.
  assert.match(page, /opacity: basemapPainted \? 1 : 0/);
  assert.match(
    page,
    /applyBasemapStyleOverrides\(event\.target\);[\s\S]{0,260}setBasemapPainted\(true\)/,
  );
  // No area tags (each a tick for "none") before the night has loaded.
  assert.match(page, /\{!picking &&\s+!isLoading &&\s+labelPoints\.map/);
});

test('the page loads faster: positions beside the report, the saved night first (user, 7 Dec 2026)', async () => {
  const { isUsableNightCache, savedNightFor, NIGHT_CACHE_MAX_AGE_MS, packNight, unpackNight } =
    await import('../src/features/statmap/nightCache.js');
  const now = Date.parse('2026-12-07T02:00:00Z');
  const saved = {
    savedAt: now - 60_000,
    report: { operationDate: '2026-12-07', rows: [] },
    positionsDate: '2026-12-07',
    positions: new Map(),
  };
  assert.equal(isUsableNightCache(saved, now), true);
  assert.equal(
    isUsableNightCache({ ...saved, savedAt: now - NIGHT_CACHE_MAX_AGE_MS - 1 }, now),
    false,
  );
  assert.equal(isUsableNightCache({ savedAt: now, report: {} }, now), false);
  assert.equal(isUsableNightCache(null, now), false);
  // Only the latest stored night: an older one never stands in for it.
  assert.equal(savedNightFor(saved, '2026-12-07'), saved);
  assert.equal(savedNightFor(saved, '2026-12-08'), null);
  // Before the list answers, the clock: from 07:05 MYT the night is today's.
  const { expectedLatestNight } = await import('../src/features/statmap/nightCache.js');
  const at = (myt) => Date.parse(`${myt}+08:00`);
  assert.equal(expectedLatestNight(at('2026-12-07T09:30:00')), '2026-12-07');
  assert.equal(expectedLatestNight(at('2026-12-07T07:05:00')), '2026-12-07');
  assert.equal(expectedLatestNight(at('2026-12-07T07:04:00')), '2026-12-06');
  assert.equal(expectedLatestNight(at('2026-12-08T00:30:00')), '2026-12-07');
  assert.equal(savedNightFor(saved, null, at('2026-12-07T09:30:00')), saved);
  assert.equal(savedNightFor(saved, null, at('2026-12-08T09:30:00')), null);

  const page = readFileSync('src/components/StatisticMapPage.jsx', 'utf8');
  // Where the lanterns stood is asked with the latest night's date, not after the report.
  assert.match(
    page,
    /useNightPositions\(\s*operationDate \|\| latestNight \|\| usableSaved\?\.report\.operationDate,/,
  );
  assert.match(page, /getNightOperationDates\(\{ signal \}\)/);
  // The saved night is shown while the fresh one loads, and the fresh one is saved.
  assert.match(page, /placeholderData: saved\?\.report/);
  assert.match(page, /const usableSaved = savedNightFor\(savedNight, latestNight\);/);
  assert.match(page, /writeNightCache\(\{/);
});

test('the saved night comes back exactly as it was kept', async () => {
  const { packNight, unpackNight } = await import('../src/features/statmap/nightCache.js');
  const report = {
    operationDate: '2026-12-07',
    blackoutGroups: 7,
    groups: [{ id: 'g1', name: 'SP_SJKM' }],
    roads: { groupCount: 2, faultyTotal: 1, top: [] },
    dimensions: { operating: { ON: 1 } },
    rows: [
      {
        keys: ['4C26', '0X4C26'],
        id: '4C26',
        area: 'SEPUTEH',
        operating: 'ON',
        device: null,
        site: 'GROUP_POWER_LOSS',
        lifecycle: null,
        road: 'PHMP',
        fault: 'Lost power in a blackout group',
      },
      {
        keys: [],
        id: '',
        area: null,
        operating: null,
        device: 'LANTERN',
        site: null,
        lifecycle: 'PROJECT',
        road: 'Unknown',
        fault: null,
      },
    ],
  };
  const positions = new Map([
    ['4C26', [101.68, 3.11]],
    ['0X4C26', [101.68, 3.11]],
  ]);
  const packed = { ...packNight({ report, positionsDate: '2026-12-07', positions }), savedAt: 5 };
  // Stored as a few long columns, not one object per lantern.
  assert.equal(packed.report.rows, undefined);
  assert.ok(packed.positions.coords instanceof Float64Array);
  const back = unpackNight(packed);
  assert.deepEqual(back.report, report);
  assert.deepEqual([...back.positions], [...positions]);
  assert.equal(back.positionsDate, '2026-12-07');
  assert.equal(back.savedAt, 5);
});

test('the page asks for the slim map rows, not the full 48 MB night (user, 7 Dec 2026)', () => {
  const page = readFileSync('src/components/StatisticMapPage.jsx', 'utf8');
  assert.match(page, /getNightOperationSummary\(\{ lanterns: 'map', signal \}\)/);
});
