import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  consumeSseTicket,
  getActiveClientCount,
  issueSseTicket,
  registerSseClient,
} from '../utils/realtime.js';

const router = Router();

// Issue a single-use 60s ticket so cross-origin EventSource (Netlify -> Render) works on mobile browsers
router.post('/ticket', requireAuth, (req, res) => {
  const ticket = issueSseTicket(req.user!.id, req.user!.role, req.user!.driverId);
  res.json({ ticket });
});

router.get('/stream', (req, res, next) => {
  const ticketParam = typeof req.query.ticket === 'string' ? req.query.ticket : '';
  if (ticketParam) {
    const claimed = consumeSseTicket(ticketParam);
    if (!claimed) {
      res.status(401).json({ error: 'Invalid or expired live stream ticket' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    registerSseClient(claimed.userId, claimed.role, claimed.driverId, res);
    return;
  }

  // Fallback to standard cookie/Bearer auth for same-origin sessions
  requireAuth(req, res, () => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    registerSseClient(req.user!.id, req.user!.role, req.user!.driverId, res);
  });
});

router.get('/status', requireAuth, (_req, res) => {
  res.json({ live: true, connections: getActiveClientCount() });
});

export default router;
