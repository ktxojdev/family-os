import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { getDb } from './db/database.js';
import { calendarAndProfilesRouter } from './routes/calendarAndProfiles.js';
import { mealsListsBoardRouter } from './routes/mealsListsBoard.js';
import { routinesChoresRewardsRouter } from './routes/routinesChoresRewards.js';
import { systemAiMediaRouter } from './routes/systemAiMedia.js';
import { devicesRouter } from './routes/devices.js';
import { pollImapMagicInboxOnce } from './services/ai.js';
import { startCalendarSyncScheduler } from './services/calendar/providers.js';
import { scanLocalMediaFolder } from './services/media.js';
import { getLanUrls } from './services/system.js';
import { initWebSocketHub } from './ws.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDistPath = path.resolve(__dirname, '../../web/dist');
const hasBuiltWeb = fs.existsSync(path.join(webDistPath, 'index.html'));

const isProd = process.env.NODE_ENV === 'production' || process.env.SERVE_STATIC === 'true';
const PORT = Number(process.env.PORT || (isProd && hasBuiltWeb ? 3000 : 3001));

// Initialize SQLite WAL & apply migrations before accepting connections
getDb();

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Cross-Origin Isolation headers (friendly to OAuth popups & external images)
app.use((_req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api', calendarAndProfilesRouter);
app.use('/api', routinesChoresRewardsRouter);
app.use('/api', mealsListsBoardRouter);
app.use('/api', systemAiMediaRouter);
app.use('/api', devicesRouter);

if (hasBuiltWeb) {
  app.use(
    express.static(webDistPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(webDistPath, 'index.html'));
  });
}

const server = http.createServer(app);
initWebSocketHub(server);

server.listen(PORT, '0.0.0.0', () => {
  const lan = getLanUrls(3000)[0];
  console.log(`\n========================================================`);
  console.log(`  FamilyOS Backend Engine Online`);
  console.log(`  API / WS Listening : http://0.0.0.0:${PORT}`);
  console.log(`  Household UI URL   : http://localhost:3000`);
  console.log(`  Phone Companion LAN: ${lan}`);
  console.log(`========================================================\n`);

  startCalendarSyncScheduler();
  scanLocalMediaFolder();

  // Optional background IMAP poller every 5 minutes when enabled
  setInterval(() => {
    void pollImapMagicInboxOnce().catch(() => undefined);
  }, 5 * 60 * 1000);
});
