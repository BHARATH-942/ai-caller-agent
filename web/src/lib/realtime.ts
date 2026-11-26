import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { apiBase } from './api';
import { getAccessToken } from './auth';

/** One socket per session; any call/campaign event refreshes the relevant cached queries. */
export function useRealtime(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const socket = io(apiBase || undefined, { auth: (cb) => { getAccessToken().then((token) => cb({ token })); }, transports: ['websocket', 'polling'] });
    let t: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => { // coalesce bursts of events into one refetch
      clearTimeout(t);
      t = setTimeout(() => { for (const k of ['campaign', 'campaigns', 'recipients', 'calls', 'analytics']) qc.invalidateQueries({ queryKey: [k] }); }, 250);
    };
    socket.on('call:update', refresh);
    socket.on('campaign:update', refresh);
    return () => { clearTimeout(t); socket.disconnect(); };
  }, [enabled, qc]);
}
