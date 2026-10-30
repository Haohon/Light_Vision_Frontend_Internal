import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getAccountSession } from '../../../api/account';
import { useUiStore } from '../../../store';
import { ACCOUNT_OWNER_KEY } from '../accountSessionCache.js';

export default function useAccountSession() {
  const setAccountSession = useUiStore((state) => state.setAccountSession);
  const query = useQuery({
    queryKey: ['account', 'session'],
    queryFn: ({ signal }) => getAccountSession({ signal }),
    staleTime: 60_000,
    refetchInterval: (currentQuery) =>
      currentQuery.state.data?.user?.role === 'control_room' ? 6 * 60 * 60 * 1_000 : false,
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

  // Another tab signed in as someone else, or signed out: the browser's one
  // session cookie has already changed under this tab, so ask the server now
  // rather than keep showing the previous account until the next check.
  const { refetch } = query;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onStorage = (event) => {
      if (event.key !== ACCOUNT_OWNER_KEY) return;
      let owner = null;
      try {
        owner = event.newValue ? JSON.parse(event.newValue) : null;
      } catch {
        owner = null;
      }
      const current = useUiStore.getState().accountUser;
      const ownerId = owner?.id ?? null;
      if (ownerId === (current ? String(current.id) : null)) return;
      // Named only when one account replaced another, not on a sign-in after
      // this tab had already lost its session.
      if (current && ownerId && owner?.name) {
        useUiStore
          .getState()
          .addToast?.(
            `You signed in as ${owner.name} in another tab. This tab now uses that account.`,
            'info',
          );
      }
      void refetch();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refetch]);

  return query;
}
