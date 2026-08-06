import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getHistoricalIssueTrend } from '../../../api/analytics';

const shiftIsoDate = (isoDate, days) => {
  const [year, month, day] = String(isoDate || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
};

export function useHistoricalTrend(historicalDate, baseParams, selectedParliamentName = null) {
  const params = useMemo(() => {
    if (!historicalDate) return null;
    const p = { date: historicalDate };
    if (selectedParliamentName) {
      p.parlimen = selectedParliamentName;
    }
    return p;
  }, [historicalDate, selectedParliamentName]);

  const previousParams = useMemo(() => {
    const previousDate = shiftIsoDate(historicalDate, -1);
    if (!previousDate) return null;
    const p = { date: previousDate };
    if (selectedParliamentName) {
      p.parlimen = selectedParliamentName;
    }
    return p;
  }, [historicalDate, selectedParliamentName]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['analytics', 'historical-issue-trend', params],
    queryFn: ({ signal }) => getHistoricalIssueTrend({ ...params, signal }),
    enabled: Boolean(params),
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000,
  });

  const {
    data: previousData,
    isFetching: isPreviousFetching,
  } = useQuery({
    queryKey: ['analytics', 'historical-issue-trend', previousParams],
    queryFn: ({ signal }) => getHistoricalIssueTrend({ ...previousParams, signal }),
    enabled: Boolean(previousParams),
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });

  const trendData = useMemo(() => {
    if (data && Array.isArray(data.trendData)) {
      return data.trendData;
    }
    return Array.from({ length: 24 }, (_, i) => ({
      hour: i,
      time: `${i.toString().padStart(2, '0')}:00`,
      critical: isLoading ? null : 0,
    }));
  }, [data, isLoading]);

  const maxCriticalHour = useMemo(() => {
    if (data && data.maxCriticalHour) return data.maxCriticalHour;
    if (!trendData || trendData.length === 0) return null;
    return trendData.reduce((max, current) => {
      if (current.critical === null) return max;
      return current.critical > (max ? max.critical : -1) ? current : max;
    }, null);
  }, [data, trendData]);

  return {
    trendData,
    previousTrendData: Array.isArray(previousData?.trendData) ? previousData.trendData : null,
    isLoading,
    isFetching: isFetching || isPreviousFetching,
    maxCriticalHour,
  };
}
