import { useEffect } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useModeTransitions({
  historicalDate,
  historicalHour,
  isHistoricalMode,
  mapRef,
  mapTimelineMode,
  setIsLanternDetailExpanded,
  setMapType,
  setSelectedHistoricalLantern,
  setSelectedNode,
  syncHistoricalViewport,
  usesHistoricalSnapshot,
}) {
  useEffect(() => {
    const resizeMap = () => mapRef.current?.resize?.();
    resizeMap();
    const animationFrame = requestAnimationFrame(resizeMap);
    const shortTimer = window.setTimeout(resizeMap, 120);
    const longTimer = window.setTimeout(resizeMap, 320);
    window.addEventListener('resize', resizeMap);
    return () => {
      cancelAnimationFrame(animationFrame);
      window.clearTimeout(shortTimer);
      window.clearTimeout(longTimer);
      window.removeEventListener('resize', resizeMap);
    };
  }, [mapRef]);

  useEffect(() => {
    if (usesHistoricalSnapshot) syncHistoricalViewport();
  }, [syncHistoricalViewport, usesHistoricalSnapshot]);

  useEffect(() => {
    // The historical view removes both map overlays. Refresh Mapbox after the
    // layout transition so its canvas always fills the newly unobstructed view.
    const resizeMap = () => mapRef.current?.resize?.();
    const animationFrame = window.requestAnimationFrame(resizeMap);
    const transitionTimer = window.setTimeout(resizeMap, 520);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.clearTimeout(transitionTimer);
    };
  }, [isHistoricalMode, mapRef]);

  useEffect(() => {
    if (!isHistoricalMode) {
      return;
    }
    setMapType('3d');
  }, [isHistoricalMode, setMapType]);

  useEffect(() => {
    // Live and historical selections drive the same drawer, so leaving a mode
    // has to drop that mode's selection instead of leaving a stale record open.
    if (mapTimelineMode !== 'live') setSelectedNode(null);
    if (mapTimelineMode !== 'history') setSelectedHistoricalLantern(null);
    setIsLanternDetailExpanded(false);
  }, [mapTimelineMode, setIsLanternDetailExpanded, setSelectedHistoricalLantern, setSelectedNode]);

  // A historical selection describes one hour, so it cannot outlive a change
  // of hour, date, or map mode.
  useEffect(() => {
    setSelectedHistoricalLantern(null);
  }, [historicalDate, historicalHour, isHistoricalMode, setSelectedHistoricalLantern]);

  return {

  };
}
