import { QueryClient, type QueryKey } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
      refetchIntervalInBackground: false
    }
  }
});

export const queryUserId = () => {
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    return String(user?.id || 'anonymous');
  } catch {
    return 'anonymous';
  }
};

export const userQueryKey = (key: QueryKey): QueryKey => [...key, queryUserId()];
