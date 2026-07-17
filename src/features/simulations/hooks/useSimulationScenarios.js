import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { asArray } from '../../../api/client';
import {
  createSimulation,
  deleteSimulation,
  listSimulationLanterns,
  listSimulationScenarios,
  previewSimulation,
  updateSimulationLantern,
} from '../../../api/simulations';
import { queryKeys } from '../../../query/queryKeys';
import { useUiStore } from '../../../store';
import { INITIAL_COUNTS } from '../simulationConstants';
import {
  buildSimulationPayload,
  fetchJsonAsset,
  getErrorMessage,
  getStatusTotal,
  normalizeLanternsPerGroup,
} from '../simulationUtils';

export default function useSimulationScenarios() {
  const addToast = useUiStore((state) => state.addToast);
  const queryClient = useQueryClient();
  const [selectedParliament, setSelectedParliament] = useState('');
  const [name, setName] = useState('Performance test');
  const [historyDays, setHistoryDays] = useState(7);
  const [spacingMeters, setSpacingMeters] = useState(28);
  const [lanternsPerGroup, setLanternsPerGroup] = useState(5);
  const [counts, setCounts] = useState(INITIAL_COUNTS);
  const [preview, setPreview] = useState(null);
  const [expandedId, setExpandedId] = useState(null);

  const boundariesQuery = useQuery({
    queryKey: queryKeys.staticAssets.parliamentBoundaries,
    queryFn: () => fetchJsonAsset('/data/kuala-lumpur-parlimen.geojson'),
    staleTime: Infinity,
  });

  const scenariosQuery = useQuery({
    queryKey: queryKeys.simulations.scenarios,
    queryFn: listSimulationScenarios,
    select: asArray,
  });

  const lanternsQuery = useQuery({
    queryKey: queryKeys.simulations.lanterns(expandedId),
    queryFn: () => listSimulationLanterns(expandedId),
    enabled: Boolean(expandedId),
    select: asArray,
  });

  const parliaments = useMemo(
    () => boundariesQuery.data?.features || [],
    [boundariesQuery.data]
  );
  const scenarios = scenariosQuery.data || [];
  const lanterns = expandedId ? { [expandedId]: lanternsQuery.data || [] } : {};

  useEffect(() => {
    if (!selectedParliament && parliaments.length) {
      setSelectedParliament(parliaments[0]?.properties?.Parliament || '');
    }
  }, [parliaments, selectedParliament]);

  useEffect(() => {
    const error = boundariesQuery.error || scenariosQuery.error;
    if (error) addToast(getErrorMessage(error), 'error');
  }, [addToast, boundariesQuery.error, scenariosQuery.error]);

  const selectedFeature = useMemo(
    () => parliaments.find((feature) => feature.properties?.Parliament === selectedParliament),
    [parliaments, selectedParliament]
  );
  const total = useMemo(() => getStatusTotal(counts), [counts]);

  const payload = useMemo(() => buildSimulationPayload({
    counts,
    historyDays,
    lanternsPerGroup,
    name,
    selectedFeature,
    selectedParliament,
    spacingMeters,
  }), [counts, historyDays, lanternsPerGroup, name, selectedFeature, selectedParliament, spacingMeters]);

  const previewMutation = useMutation({
    mutationFn: previewSimulation,
    onSuccess: (result) => {
      setPreview(result);
      addToast(`${result.available_positions} valid road positions found`, 'success');
    },
    onError: (error) => addToast(getErrorMessage(error), 'error'),
  });

  const createMutation = useMutation({
    mutationFn: createSimulation,
    onSuccess: async (result) => {
      setPreview(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.simulations.scenarios });
      addToast(`${result.generated.devices} synthetic lanterns created`, 'success');
    },
    onError: (error) => addToast(getErrorMessage(error), 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteSimulation,
    onSuccess: async (_, scenarioId) => {
      setExpandedId(null);
      queryClient.removeQueries({ queryKey: queryKeys.simulations.lanterns(scenarioId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.simulations.scenarios });
      addToast('Synthetic scenario deleted', 'success');
    },
    onError: (error) => addToast(getErrorMessage(error), 'error'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ lantern, status }) => updateSimulationLantern(lantern.id, status),
    onSuccess: async (updated, { scenarioId, lantern, status }) => {
      queryClient.setQueryData(queryKeys.simulations.lanterns(scenarioId), (current) => {
        const rows = asArray(current);
        return rows.map((row) => row.id === lantern.id ? updated : row);
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.simulations.scenarios });
      addToast(`${lantern.lantern_id} changed to ${status.replace('_', ' ')}`, 'success');
    },
    onError: (error) => addToast(getErrorMessage(error), 'error'),
  });

  const handlePreview = () => {
    if (!selectedFeature || total < 1) return;
    previewMutation.mutate(payload);
  };

  const handleCreate = () => {
    if (!selectedFeature || !name.trim() || total < 1) return;
    createMutation.mutate(payload);
  };

  const handleDelete = (scenario) => {
    const confirmed = window.confirm(
      `Delete "${scenario.name}" and its ${scenario.lantern_count} synthetic lanterns?\n\nReal lantern records are not part of this operation.`
    );
    if (confirmed) deleteMutation.mutate(scenario.id);
  };

  const toggleLanterns = (scenarioId) => {
    setExpandedId((current) => current === scenarioId ? null : scenarioId);
  };

  const changeLanternStatus = (scenarioId, lantern, status) => {
    statusMutation.mutate({ scenarioId, lantern, status });
  };

  const updateSelectedParliament = (value) => {
    setSelectedParliament(value);
    setPreview(null);
  };

  const updateSpacingMeters = (value) => {
    setSpacingMeters(value);
    setPreview(null);
  };

  const updateLanternsPerGroup = (value) => {
    setLanternsPerGroup(value);
    setPreview(null);
  };

  const updateCount = (status, value) => {
    setCounts((current) => ({ ...current, [status]: value }));
    setPreview(null);
  };

  const handleRefresh = () => scenariosQuery.refetch();

  let working = '';
  if (previewMutation.isPending) working = 'preview';
  else if (createMutation.isPending) working = 'create';
  else if (deleteMutation.isPending) working = `delete:${deleteMutation.variables}`;
  else if (statusMutation.isPending) working = `lantern:${statusMutation.variables?.lantern?.id}`;
  else if (expandedId && lanternsQuery.isFetching) working = `load:${expandedId}`;

  return {
    changeLanternStatus,
    counts,
    expandedId,
    handleCreate,
    handleDelete,
    handlePreview,
    handleRefresh,
    historyDays,
    lanternsPerGroup,
    lanterns,
    loading: boundariesQuery.isPending || scenariosQuery.isPending,
    name,
    parliaments,
    preview,
    scenarios,
    selectedParliament,
    setHistoryDays,
    setName,
    spacingMeters,
    toggleLanterns,
    total,
    updateCount,
    updateLanternsPerGroup,
    updateSelectedParliament,
    updateSpacingMeters,
    normalizedLanternsPerGroup: normalizeLanternsPerGroup(lanternsPerGroup),
    working,
  };
}
