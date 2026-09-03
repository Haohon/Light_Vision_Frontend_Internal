import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getHistoricalIssueTrend } from '../../../api/analytics.js';
import {
  HISTORICAL_HOURS,
  HISTORICAL_ISSUE_CACHE_VERSION,
  getHistoricalPointFaultCount,
} from '../historicalNight.js';

const shiftIsoDate = (isoDate, days) => {
  const [year, month, day] = String(isoDate || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
};

export const getPointFaultCount = getHistoricalPointFaultCount;

export const normalize24HourTrendData = (rawTrend, isLoading = false, historicalDate = null) => {
  const rawMap = new Map();
  if (Array.isArray(rawTrend)) {
    rawTrend.forEach((item) => {
      if (item && Number.isFinite(Number(item.hour))) {
        rawMap.set(Number(item.hour), item);
      }
    });
  }

  const now = new Date();

  return HISTORICAL_HOURS.map((hour) => {
    const hourDate = historicalDate
      ? (hour >= 7 ? historicalDate : shiftIsoDate(historicalDate, 1))
      : null;
    const hourStart = hourDate
      ? new Date(`${hourDate}T${String(hour).padStart(2, '0')}:00:00.000+08:00`)
      : null;
    const isFuture = hourStart ? hourStart.getTime() > now.getTime() : false;

    if (isFuture) {
      return {
        hour,
        time: `${String(hour).padStart(2, '0')}:00`,
        critical: null,
        blackout: null,
        supply_fault: null,
        lantern_fault: null,
        day_burner: null,
        sensor_fault: null,
        node_fault: null,
        asset_fault: null,
        all_faults: null,
        total: null,
      };
    }

    const existing = rawMap.get(hour);
    if (existing) {
      const all_faults = existing.all_faults === null ? null : Number(existing.all_faults ?? existing.total ?? 0);
      return {
        hour,
        time: `${String(hour).padStart(2, '0')}:00`,
        critical: existing.critical === null ? null : Number(existing.critical ?? 0),
        blackout: existing.blackout === null ? null : Number(existing.blackout ?? 0),
        supply_fault: existing.supply_fault === null ? null : Number(existing.supply_fault ?? 0),
        lantern_fault: existing.lantern_fault === null ? null : Number(existing.lantern_fault ?? 0),
        day_burner: existing.day_burner === null ? null : Number(existing.day_burner ?? 0),
        sensor_fault: existing.sensor_fault === null ? null : Number(existing.sensor_fault ?? 0),
        node_fault: existing.node_fault === null ? null : Number(existing.node_fault ?? 0),
        asset_fault: existing.asset_fault === null ? null : Number(existing.asset_fault ?? 0),
        all_faults,
        total: existing.total === null ? all_faults : Number(existing.total ?? all_faults ?? 0),
      };
    }
    return {
      hour,
      time: `${String(hour).padStart(2, '0')}:00`,
      critical: isLoading ? null : 0,
      blackout: 0,
      supply_fault: 0,
      lantern_fault: 0,
      day_burner: 0,
      sensor_fault: 0,
      node_fault: 0,
      asset_fault: 0,
      all_faults: 0,
      total: 0,
    };
  });
};

export function useHistoricalTrend(historicalDate, baseParams, selectedParliamentName = null, selectedFaultType = null) {
  const params = useMemo(() => {
    if (!historicalDate) return null;
    const p = { date: historicalDate };
    if (baseParams?.snapshot) p.snapshot = baseParams.snapshot;
    if (selectedParliamentName) {
      p.parlimen = selectedParliamentName;
    }
    return p;
  }, [baseParams?.snapshot, historicalDate, selectedParliamentName]);

  const previousParams = useMemo(() => {
    const previousDate = shiftIsoDate(historicalDate, -1);
    if (!previousDate) return null;
    const p = { date: previousDate };
    if (baseParams?.snapshot) p.snapshot = baseParams.snapshot;
    if (selectedParliamentName) {
      p.parlimen = selectedParliamentName;
    }
    return p;
  }, [baseParams?.snapshot, historicalDate, selectedParliamentName]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['analytics', 'historical-issue-trend', HISTORICAL_ISSUE_CACHE_VERSION, params],
    queryFn: ({ signal }) => getHistoricalIssueTrend({ ...params, signal }),
    enabled: Boolean(params),
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const {
    data: previousData,
    isFetching: isPreviousFetching,
  } = useQuery({
    queryKey: ['analytics', 'historical-issue-trend', HISTORICAL_ISSUE_CACHE_VERSION, previousParams],
    queryFn: ({ signal }) => getHistoricalIssueTrend({ ...previousParams, signal }),
    enabled: Boolean(previousParams),
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const trendData = useMemo(() => {
    return normalize24HourTrendData(data?.trendData || data?.trend, isLoading && !data, historicalDate);
  }, [data, isLoading, historicalDate]);

  const previousTrendData = useMemo(() => {
    if (!previousData?.trendData && !previousData?.trend && !previousData?.summary) return null;
    return normalize24HourTrendData(previousData?.trendData || previousData?.trend, isPreviousFetching && !previousData, previousParams?.date);
  }, [previousData, isPreviousFetching, previousParams?.date]);

  const maxFaultHour = useMemo(() => {
    if (!trendData || trendData.length === 0) return null;
    return trendData.reduce((max, current) => {
      const currentVal = getPointFaultCount(current, selectedFaultType);
      if (currentVal === null || currentVal === undefined || !Number.isFinite(currentVal)) {
        return max;
      }
      const maxVal = max ? getPointFaultCount(max, selectedFaultType) : -1;
      return currentVal > maxVal ? current : max;
    }, null);
  }, [trendData, selectedFaultType]);

  return {
    trendData,
    previousTrendData,
    summary: data?.summary || null,
    previousSummary: previousData?.summary || null,
    authority: data?.classification_authority || null,
    countSemantics: data?.count_semantics || null,
    window: data?.window || null,
    isLoading,
    isFetching: isFetching || isPreviousFetching,
    maxCriticalHour: maxFaultHour,
    maxFaultHour,
  };
}
