import { useCallback, useEffect, useRef } from 'react';
import {
  findCarriedLanternRecord,
  findCarriedLiveLantern,
  resolveLiveHistoricalCarry,
} from '../liveHistoricalCarry';

// A lantern whose hour has not landed by then is left closed: a card popping
// open a minute after the switch would be a surprise, not a carry.
const GIVE_UP_MS = 30_000;

/*
 * Live -> Historical keeps the place, the area, its lanterns and the open
 * lantern (liveHistoricalCarry.js, user 27 Nov 2026).
 *
 * `carryLiveIntoHistorical` runs inside the mode button's click, before the
 * mode changes, and says whether the camera stays. The rest happens once
 * Historical is showing:
 *   - the lantern view is switched on after the mode switch's own reset of it
 *     (useParliamentData), which is why this hook is called after that one;
 *   - the lantern's card opens once the area's records for the hour are in.
 *
 * `carryHistoricalIntoLive` is the way back (user, 30 Nov 2026): the camera
 * stays, the area stays open, and Historical's open lantern is opened in Live
 * -- its card and green ring, camera untouched -- once Live has it on hand.
 *
 * Through Incidents (user, 3 Dec 2026): `parkForIncidents` remembers Live's or
 * Historical's place -- lantern, area and camera -- as Incidents opens, and
 * `restoreFromIncidents` brings it back in whichever of the two is opened
 * next, by the same pending paths as a direct switch.
 */
export default function useLiveHistoricalCarry({
  cancelPendingLanternNavigation,
  historicalArea,
  historicalLanternView,
  isHistoricalMode,
  isLiveMode = false,
  lanterns = null,
  mapRef,
  openHistoricalAreaLantern,
  openLanternDetails = null,
  parliamentVisualTarget,
  parliaments,
  selectedHistoricalLantern = null,
  selectedNode,
  selectedParliament,
  setHistoricalLanternView,
  setSelectedParliament,
}) {
  const pendingRef = useRef(null);
  const livePendingRef = useRef(null);
  const parkedRef = useRef(null);

  const readCamera = useCallback(() => {
    const map = mapRef.current?.getMap?.() || mapRef.current;
    const center = map?.getCenter?.();
    return {
      center: center ? [Number(center.lng), Number(center.lat)] : null,
      zoom: Number(map?.getZoom?.()),
    };
  }, [mapRef]);

  const carryLiveIntoHistorical = useCallback(() => {
    const carry = resolveLiveHistoricalCarry({
      selectedNode,
      // The area being flown to wins, as it does for the live map's own data.
      selectedArea: parliamentVisualTarget || selectedParliament,
      ...readCamera(),
      parliaments,
    });
    livePendingRef.current = null;
    if (!carry) {
      pendingRef.current = null;
      return false;
    }
    // A lantern still on its way in Live must not commit into Historical.
    cancelPendingLanternNavigation?.();
    pendingRef.current = { ...carry, at: Date.now(), lanternViewOn: false };
    setSelectedParliament(carry.parliamentKey);
    return true;
  }, [
    cancelPendingLanternNavigation,
    parliamentVisualTarget,
    parliaments,
    readCamera,
    selectedNode,
    selectedParliament,
    setSelectedParliament,
  ]);

  // Historical -> Live, by the same rule: Historical's open lantern, else its
  // open area, else the area under a camera zoomed in to the poles.
  const carryHistoricalIntoLive = useCallback(() => {
    const carry = resolveLiveHistoricalCarry({
      selectedNode: selectedHistoricalLantern,
      selectedArea: selectedParliament,
      ...readCamera(),
      parliaments,
    });
    pendingRef.current = null;
    if (!carry) {
      livePendingRef.current = null;
      return false;
    }
    livePendingRef.current = carry.lantern ? { lantern: carry.lantern, at: Date.now() } : null;
    setSelectedParliament(carry.parliamentKey);
    return true;
  }, [
    parliaments,
    readCamera,
    selectedHistoricalLantern,
    selectedParliament,
    setSelectedParliament,
  ]);

  // Live or Historical -> Incidents: remember the place to come back to.
  const parkForIncidents = useCallback(() => {
    const camera = readCamera();
    const carry = resolveLiveHistoricalCarry({
      selectedNode: isHistoricalMode ? selectedHistoricalLantern : selectedNode,
      selectedArea: isHistoricalMode
        ? selectedParliament
        : parliamentVisualTarget || selectedParliament,
      ...camera,
      parliaments,
    });
    if (!isHistoricalMode) cancelPendingLanternNavigation?.();
    pendingRef.current = null;
    livePendingRef.current = null;
    parkedRef.current = carry ? { carry, camera } : null;
  }, [
    cancelPendingLanternNavigation,
    isHistoricalMode,
    parliamentVisualTarget,
    parliaments,
    readCamera,
    selectedHistoricalLantern,
    selectedNode,
    selectedParliament,
  ]);

  // Incidents -> Live or Historical: bring the parked place back. Says, as
  // the carries do, whether the caller should leave the camera alone.
  const restoreFromIncidents = useCallback(
    (targetMode) => {
      const parked = parkedRef.current;
      parkedRef.current = null;
      if (!parked) return false;
      const { carry, camera } = parked;
      if (targetMode === 'history') {
        pendingRef.current = { ...carry, at: Date.now(), lanternViewOn: false };
      } else {
        livePendingRef.current = carry.lantern ? { lantern: carry.lantern, at: Date.now() } : null;
      }
      setSelectedParliament(carry.parliamentKey);
      // Incidents moved the camera to the city; put it back where it was.
      const map = mapRef.current?.getMap?.() || mapRef.current;
      if (camera.center && Number.isFinite(camera.zoom))
        map?.jumpTo?.({ center: camera.center, zoom: camera.zoom });
      return true;
    },
    [mapRef, setSelectedParliament],
  );

  // Live's card and ring for that lantern, once Live has it on hand: the
  // area's lanterns may still be loading when Live comes back.
  useEffect(() => {
    const pending = livePendingRef.current;
    if (!pending) return;
    if (Date.now() - pending.at > GIVE_UP_MS) {
      livePendingRef.current = null;
      return;
    }
    if (!isLiveMode || !openLanternDetails) return;
    // The operator picked a lantern of their own meanwhile: theirs stands.
    if (selectedNode) {
      livePendingRef.current = null;
      return;
    }
    const node = findCarriedLiveLantern(lanterns, pending.lantern);
    if (!node) return;
    livePendingRef.current = null;
    openLanternDetails(node, { keepCamera: true });
  }, [isLiveMode, lanterns, openLanternDetails, selectedNode]);

  // The area's lanterns, once Historical is showing that area.
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    if (!isHistoricalMode) {
      // Still Live (the click has not committed yet) is fine; a pending carry
      // that outlived its own switch is not.
      if (Date.now() - pending.at > GIVE_UP_MS) pendingRef.current = null;
      return;
    }
    if (!pending.parliamentKey || selectedParliament !== pending.parliamentKey) {
      // No area to show lanterns in, or the operator has moved on.
      pendingRef.current = null;
      return;
    }
    if (!pending.lanternViewOn) {
      pending.lanternViewOn = true;
      setHistoricalLanternView(true);
    }
    if (!pending.lantern) pendingRef.current = null;
  }, [isHistoricalMode, selectedParliament, setHistoricalLanternView]);

  // The lantern's card, once the hour's records for the area are in.
  const records = historicalArea?.records;
  const lanternsPending = Boolean(historicalArea?.lanternsPending);
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending?.lantern || !pending.lanternViewOn) return;
    if (!isHistoricalMode || !historicalLanternView) return;
    if (Date.now() - pending.at > GIVE_UP_MS) {
      pendingRef.current = null;
      return;
    }
    if (lanternsPending || !records?.length) return;
    pendingRef.current = null;
    const record = findCarriedLanternRecord(records, pending.lantern);
    if (record) openHistoricalAreaLantern(record);
  }, [
    historicalLanternView,
    isHistoricalMode,
    lanternsPending,
    openHistoricalAreaLantern,
    records,
  ]);

  // Leaving Historical drops anything not yet carried out.
  useEffect(() => {
    if (!isHistoricalMode && pendingRef.current?.lanternViewOn) pendingRef.current = null;
  }, [isHistoricalMode]);

  return {
    carryHistoricalIntoLive,
    carryLiveIntoHistorical,
    parkForIncidents,
    restoreFromIncidents,
  };
}
