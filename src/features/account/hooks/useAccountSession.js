import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getAccountSession } from '../../../api/account';
import { useUiStore } from '../../../store';

export default function useAccountSession() {
  const setAccountSession = useUiStore((state) => state.setAccountSession);
  const query = useQuery({
    queryKey: ['account', 'session'],
    queryFn: ({ signal }) => getAccountSession({ signal }),
    staleTime: 60_000,
    refetchInterval: (currentQuery) => (
      currentQuery.state.data?.user?.role === 'control_room'
        ? 6 * 60 * 60 * 1_000
        : false
    ),
    refetchIntervalInBackground: true,
    retry: (failureCount, error) => error?.status !== 401 && failureCount < 1,
  });

  useEffect(() => {
    if (query.isSuccess) {
      setAccountSession(query.data);
    } else if (query.isError) {
      setAccountSession(null);
    }
  }, [query.data, query.isError, query.isSuccess, setAccountSession]);

  return query;
}
