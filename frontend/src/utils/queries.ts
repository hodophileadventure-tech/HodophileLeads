import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { followUpsAPI, notificationsAPI } from './api-service';
import { userQueryKey } from './query-client';

export const useFollowUpsQuery = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: userQueryKey(['follow-ups', 'all']),
    queryFn: () => followUpsAPI.fetchAll(),
    enabled: Boolean(user),
    staleTime: 60_000,
    refetchInterval: () => document.visibilityState === 'visible' ? 60_000 : false,
    refetchOnWindowFocus: true
  });
};

export const useNotificationsQuery = () => {
  const { user } = useAuth();
  return useQuery({
    queryKey: userQueryKey(['notifications']),
    queryFn: () => notificationsAPI.fetchAll(),
    enabled: Boolean(user),
    staleTime: 60_000,
    refetchInterval: () => document.visibilityState === 'visible' ? 60_000 : false,
    refetchOnWindowFocus: true
  });
};
