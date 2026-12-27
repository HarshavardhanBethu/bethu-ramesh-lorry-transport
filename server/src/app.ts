import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { errorHandler } from './middleware/errorHandler.js';
import { getDbMode } from './db/index.js';

import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import vehicleRoutes from './routes/vehicles.js';
import tripRoutes from './routes/trips.js';
import receiptRoutes from './routes/receipts.js';
import fastagRoutes from './routes/fastag.js';
import fuelRoutes from './routes/fuel.js';
import salaryRoutes from './routes/salaries.js';
import expenseRoutes from './routes/expenses.js';
import customerRoutes from './routes/customers.js';
import documentRoutes from './routes/documents.js';
import pnlRoutes from './routes/pnl.js';
import reportRoutes from './routes/reports.js';
import notificationRoutes from './routes/notifications.js';
import auditRoutes from './routes/audit.js';
import realtimeRoutes from './routes/realtime.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || config.corsOrigins.includes(origin) || !config.isProd) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Rate limit auth endpoints to prevent brute-force
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please try again later.' },
  });
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/signup', authLimiter);
  app.use('/api/auth/forgot-password', authLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Bethu Ramesh Lorry Transport API',
      dbMode: getDbMode(),
      storageDriver: config.storageDriver,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/vehicles', vehicleRoutes);
  app.use('/api/trips', tripRoutes);
  app.use('/api/receipts', receiptRoutes);
  app.use('/api/fastag', fastagRoutes);
  app.use('/api/fuel', fuelRoutes);
  app.use('/api/salaries', salaryRoutes);
  app.use('/api/expenses', expenseRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/pnl', pnlRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/audit', auditRoutes);
  app.use('/api/realtime', realtimeRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}
