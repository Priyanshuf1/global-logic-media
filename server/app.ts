import 'dotenv/config';
import express from 'express';
import { db, ensureDbReady, getDatabaseStatus } from './db';
import { createApiRouter, registerOAuthCallbackRoutes } from './routes';

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }
    if (req.path.startsWith('/api') || req.path.startsWith('/auth')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', createApiRouter());
  registerOAuthCallbackRoutes(app);

  app.get(['/health', '/api/health'], async (_req, res) => {
    try {
      await ensureDbReady();
      await db.prepare('SELECT 1 as ok').get();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        service: 'leadpilot-ai',
        database: getDatabaseStatus(),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        service: 'leadpilot-ai',
        database: getDatabaseStatus(),
        error: err instanceof Error ? err.message : 'Database initialization failed',
      });
    }
  });

  return app;
}
