import { LANTERN_ORIENTATION_EVENT, loadLanternBearings } from '../../../utils/lanternOrientation';
import { useEffect } from 'react';

// Moved verbatim out of MapView.jsx. Every argument is the MapView value of
// the same name; everything returned is used by MapView under that name.
export default function useMapWindowEvents({
  clearIncidentMapHover,
  clearIncidentNightSelection,
  clearIssueAreaHover,
  isIncidentMode,
  selectedNode,
  setHoveredNode,
  setIsLanternDetailExpanded,
  setManualLanternBearings,
  setSelectedNode,
}) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setHoveredNode(null);
      clearIssueAreaHover();
      if (selectedNode) {
        setSelectedNode(null);
        setIsLanternDetailExpanded(false);
      }
      if (isIncidentMode) {
        clearIncidentNightSelection(null);
        clearIncidentMapHover();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    clearIncidentMapHover,
    clearIncidentNightSelection,
    clearIssueAreaHover,
    isIncidentMode,
    selectedNode,
    setHoveredNode,
    setIsLanternDetailExpanded,
    setSelectedNode,
  ]);

  useEffect(() => {
    const syncBearings = (event) => {
      setManualLanternBearings(event?.detail?.bearings || loadLanternBearings());
    };
    const syncStoredBearings = (event) => {
      if (event.key && event.key !== 'lantern-visual-rotation-v1') return;
      setManualLanternBearings(loadLanternBearings());
    };
    window.addEventListener(LANTERN_ORIENTATION_EVENT, syncBearings);
    window.addEventListener('storage', syncStoredBearings);
    return () => {
      window.removeEventListener(LANTERN_ORIENTATION_EVENT, syncBearings);
      window.removeEventListener('storage', syncStoredBearings);
    };
  }, [setManualLanternBearings]);

  return {};
}
