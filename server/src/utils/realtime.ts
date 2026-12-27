import { Response } from 'express';
import crypto from 'crypto';

export interface RealtimeEvent {
  type:
    | 'trip:changed'
    | 'receipt:changed'
    | 'fastag:changed'
    | 'fuel:changed'
    | 'expense:changed'
    | 'salary:changed'
    | 'customer:changed'
    | 'document:changed'
    | 'notification:changed'
    | 'system:mode';
  entityId?: number;
  driverId?: number | null;
  vehicleId?: number | null;
  summary?: string;
  timestamp?: string;
}

interface SseClient {
  id: string;
  userId: number;
  role: 'owner' | 'driver';
  driverId: number | null;
  res: Response;
}

const clients = new Map<string, SseClient>();
let clientCounter = 0;

interface SseTicket {
  userId: number;
  role: 'owner' | 'driver';
  driverId: number | null;
  expiresAt: number;
}
const tickets = new Map<string, SseTicket>();

export function issueSseTicket(userId: number, role: 'owner' | 'driver', driverId: number | null): string {
  // Purge expired tickets lazily
  const now = Date.now();
  for (const [k, v] of tickets.entries()) {
    if (v.expiresAt < now) tickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  tickets.set(ticket, { userId, role, driverId, expiresAt: now + 60_000 });
  return ticket;
}

export function consumeSseTicket(ticket: string): SseTicket | null {
  const entry = tickets.get(ticket);
  if (!entry) return null;
  tickets.delete(ticket); // single-use
  if (entry.expiresAt < Date.now()) return null;
  return entry;
}

export function registerSseClient(
  userId: number,
  role: 'owner' | 'driver',
  driverId: number | null,
  res: Response
): string {
  const id = `sse_${++clientCounter}_${Date.now()}`;
  clients.set(id, { id, userId, role, driverId, res });

  // Send initial connected frame
  res.write(
    `event: connected\ndata: ${JSON.stringify({ id, timestamp: new Date().toISOString() })}\n\n`
  );

  // Heartbeat every 25 seconds to keep proxies/browsers alive
  const timer = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(timer);
      clients.delete(id);
    }
  }, 25_000);

  res.on('close', () => {
    clearInterval(timer);
    clients.delete(id);
  });

  return id;
}

export function getActiveClientCount(): number {
  return clients.size;
}

/**
 * Broadcasts a real-time event strictly respecting RBAC:
 * - Owners receive all operational & financial events.
 * - Drivers ONLY receive events scoped to their own driverId (never company-wide or other driver events).
 */
export function emitRealtimeEvent(event: RealtimeEvent): void {
  const payload = JSON.stringify({
    ...event,
    timestamp: event.timestamp || new Date().toISOString(),
  });

  for (const [id, client] of clients.entries()) {
    const allowed =
      client.role === 'owner' ||
      (event.type !== 'customer:changed' &&
        event.driverId != null &&
        client.driverId === event.driverId);

    if (!allowed) continue;

    try {
      client.res.write(`event: update\ndata: ${payload}\n\n`);
    } catch {
      clients.delete(id);
    }
  }
}
