import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { apiRequest } from '../lib/api';

export interface RealtimePayload {
  type: string;
  entityId?: number;
  summary?: string;
  timestamp?: string;
}

interface RealtimeContextValue {
  connected: boolean;
  lastEvent: RealtimePayload | null;
  subscribe: (types: string[], handler: (ev: RealtimePayload) => void) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  connected: false,
  lastEvent: null,
  subscribe: () => () => {},
});

const API_BASE = import.meta.env.VITE_API_URL || '';

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<RealtimePayload | null>(null);
  const listenersRef = useRef<Set<{ types: string[]; handler: (ev: RealtimePayload) => void }>>(
    new Set()
  );

  const subscribe = useCallback((types: string[], handler: (ev: RealtimePayload) => void) => {
    const entry = { types, handler };
    listenersRef.current.add(entry);
    return () => {
      listenersRef.current.delete(entry);
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setConnected(false);
      return;
    }

    let es: EventSource | null = null;
    let cancelled = false;
    let retryTimer: number | undefined;

    const connect = async () => {
      try {
        const { ticket } = await apiRequest<{ ticket: string }>('/api/realtime/ticket', {
          method: 'POST',
        });
        if (cancelled) return;
        es = new EventSource(
          `${API_BASE}/api/realtime/stream?ticket=${encodeURIComponent(ticket)}`,
          { withCredentials: true }
        );

        es.addEventListener('connected', () => {
          setConnected(true);
        });

        es.addEventListener('update', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data) as RealtimePayload;
            setLastEvent(data);
            for (const entry of listenersRef.current) {
              if (entry.types.includes('*') || entry.types.includes(data.type)) {
                entry.handler(data);
              }
            }
          } catch {
            // ignore malformed frames
          }
        });

        es.onerror = () => {
          setConnected(false);
          es?.close();
          if (!cancelled) {
            retryTimer = window.setTimeout(connect, 5000);
          }
        };
      } catch {
        setConnected(false);
        if (!cancelled) {
          retryTimer = window.setTimeout(connect, 8000);
        }
      }
    };

    connect();

    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      es?.close();
      setConnected(false);
    };
  }, [user]);

  return (
    <RealtimeContext.Provider value={{ connected, lastEvent, subscribe }}>
      {children}
    </RealtimeContext.Provider>
  );
};

export function useRealtime() {
  return useContext(RealtimeContext);
}

export function useRealtimeRefresh(types: string[], onRefresh: () => void) {
  const { subscribe } = useRealtime();
  const fnRef = useRef(onRefresh);
  fnRef.current = onRefresh;
  const key = types.join('|');

  useEffect(() => {
    const list = key.split('|').filter(Boolean);
    return subscribe(list, () => fnRef.current());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe, key]);
}
