import { QueryClient } from '@tanstack/react-query';

const shouldRetry = (failureCount, error) => {
  if (failureCount >= 2) return false;
  const status = Number(error?.status || 0);
  return !status || status >= 500;
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 10 * 60 * 1000,
      refetchOnReconnect: true,
      refetchOnWindowFocus: true,
      retry: shouldRetry,
      staleTime: 30 * 1000,
    },
    mutations: {
      retry: false,
    },
  },
});

