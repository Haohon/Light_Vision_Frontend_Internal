import { useCallback, useEffect, useRef } from 'react';
import { normalizeName } from '../lanternAreas';

/*
 * A group or lantern picked from Historical's search box (user, 10 Nov 2026).
 *
 * Both live in an area, so the area is opened first; its own camera flight
 * runs, then this one takes over:
 *   group    -- its drill-down when it had a fault in the reviewed hour,
 *               otherwise the camera framed on its lanterns;
 *   lantern  -- the area's lantern view is switched on so the hour's records
 *               load, and once this lantern's record is in, its card opens
 *               and the camera flies to it.
 */
const SETTLE_POLL_MS = 150;
const GIVE_UP_MS = 20_000;

export default function useHistoricalSearchPick({
  isHistoricalMode,
  mapRef,
  parliaments,
  selectedParliament,
  selectParliament,
  historicalGroupHierarchy,
  selectHistoricalGroup,
  setHistoricalLanternView,
  historicalArea,
  openHistoricalAreaLantern,
}) {
  const pendingRef = useRef(null);
  const timerRef = useRef(0);

  const parliamentFor = useCallback(
    (name) => {
      const key = normalizeName(name || '');
      return (parliaments || []).find((p) => p.key === key || normalizeName(p.name) === key);
    },
    [parliaments],
  );

  // Wait for the area's camera to settle, then move it.
  const whenSettled = useCallback(
    (move) => {
      window.clearTimeout(timerRef.current);
      const startedAt = Date.now();
      const tick = () => {
        const map = mapRef.current?.getMap?.() || mapRef.current;
        if (!map) return;
        if (map.isMoving?.() && Date.now() - startedAt < 4000) {
          timerRef.current = window.setTimeout(tick, SETTLE_POLL_MS);
          return;
        }
        move(map);
      };
      timerRef.current = window.setTimeout(tick, SETTLE_POLL_MS);
    },
    [mapRef],
  );

  const openArea = useCallback(
    (name) => {
      const parliament = parliamentFor(name);
      if (parliament && selectedParliament !== parliament.key) selectParliament(parliament);
      return parliament;
    },
    [parliamentFor, selectParliament, selectedParliament],
  );

  const pickGroup = useCallback(
    (group) => {
      if (!group) return;
      pendingRef.current = { kind: 'group', group, at: Date.now() };
      openArea(group.parlimen);
    },
    [openArea],
  );

  const pickLantern = useCallback(
    (lantern) => {
      if (!lantern) return;
      pendingRef.current = { kind: 'lantern', lantern, at: Date.now() };
      setHistoricalLanternView?.(true);
      openArea(lantern.parlimen);
    },
    [openArea, setHistoricalLanternView],
  );

  // Carry out the pick once its area is open (and, for a lantern, its record
  // for the hour has arrived).
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending || !isHistoricalMode) return;
    if (Date.now() - pending.at > GIVE_UP_MS) {
      pendingRef.current = null;
      return;
    }
    const target = pending.kind === 'group' ? pending.group : pending.lantern;
    const parliament = parliamentFor(target.parlimen);
    if (!parliament || selectedParliament !== parliament.key) return;

    if (pending.kind === 'group') {
      pendingRef.current = null;
      const faulty = (historicalGroupHierarchy?.groups || []).some(
        (entry) => entry.groupId === pending.group.group_id,
      );
      if (faulty) {
        selectHistoricalGroup?.(pending.group.group_id);
        return;
      }
      const [west, south, east, north] = pending.group.bounds || [];
      if (![west, south, east, north].every(Number.isFinite)) return;
      whenSettled((map) =>
        map.fitBounds(
          [
            [west, south],
            [east, north],
          ],
          { padding: 120, maxZoom: 18, duration: 900, essential: true },
        ),
      );
      return;
    }

    const lantern = pending.lantern;
    const record =
      historicalArea?.recordByIdentity?.get(String(lantern.identity_key || '')) ||
      historicalArea?.recordByIdentity?.get(String(lantern.lantern_id || '')) ||
      historicalArea?.recordByIdentity?.get(String(lantern.node_id || ''));
    if (!record) return;
    pendingRef.current = null;
    openHistoricalAreaLantern?.(record);
    const lng = Number(record.lng ?? lantern.lng);
    const lat = Number(record.lat ?? lantern.lat);
    if (Number.isFinite(lng) && Number.isFinite(lat))
      whenSettled((map) =>
        map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 18), duration: 900 }),
      );
  }, [
    historicalArea?.recordByIdentity,
    historicalGroupHierarchy,
    isHistoricalMode,
    openHistoricalAreaLantern,
    parliamentFor,
    selectHistoricalGroup,
    selectedParliament,
    whenSettled,
  ]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  useEffect(() => {
    if (!isHistoricalMode) pendingRef.current = null;
  }, [isHistoricalMode]);

  return { pickSearchGroup: pickGroup, pickSearchLantern: pickLantern };
}
