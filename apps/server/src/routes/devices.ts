import crypto from 'node:crypto';
import { Router } from 'express';
import QRCode from 'qrcode';
import type {
  ConnectedDevice,
  DevicePairingSession,
  DeviceRemoteCommand,
  DeviceRole,
} from '@family-os/shared';
import { getDb } from '../db/database.js';
import { getLanUrls } from '../services/system.js';
import { broadcast, broadcastInvalidate } from '../ws.js';

export const devicesRouter = Router();

interface DeviceRow {
  id: string;
  name: string;
  device_type: string;
  room: string;
  user_agent: string;
  online: number;
  last_seen_at: string;
  created_at: string;
}

function rowToDevice(row: DeviceRow): ConnectedDevice {
  const ageMs = Date.now() - new Date(row.last_seen_at).getTime();
  return {
    id: row.id,
    name: row.name,
    deviceType: (row.device_type as DeviceRole) || 'wall_display',
    room: row.room,
    userAgent: row.user_agent,
    online: Boolean(row.online) && ageMs < 95_000,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  };
}

devicesRouter.get('/devices', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM devices ORDER BY last_seen_at DESC')
    .all() as unknown as DeviceRow[];
  res.json(rows.map(rowToDevice));
});

devicesRouter.post('/devices/register', (req, res) => {
  const db = getDb();
  const now = new Date().toISOString();
  const id = typeof req.body?.id === 'string' && req.body.id.trim() ? req.body.id.trim() : crypto.randomUUID();
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : 'Family Display';
  const deviceType: DeviceRole = ['wall_display', 'tablet', 'phone', 'desktop'].includes(req.body?.deviceType)
    ? req.body.deviceType
    : 'wall_display';
  const room = typeof req.body?.room === 'string' && req.body.room.trim() ? req.body.room.trim() : 'Household';
  const userAgent =
    typeof req.body?.userAgent === 'string'
      ? req.body.userAgent.slice(0, 200)
      : String(req.headers['user-agent'] || '').slice(0, 200);

  const existing = db.prepare('SELECT id FROM devices WHERE id = ?').get(id) as { id: string } | undefined;
  if (existing) {
    db.prepare(
      `UPDATE devices SET name = ?, device_type = ?, room = ?, user_agent = ?, online = 1, last_seen_at = ? WHERE id = ?`
    ).run(name, deviceType, room, userAgent, now, id);
  } else {
    db.prepare(
      `INSERT INTO devices (id, name, device_type, room, user_agent, online, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(id, name, deviceType, room, userAgent, now, now);
    broadcastInvalidate(['devices'], 'device_registered');
  }

  const row = db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as unknown as DeviceRow;
  res.json(rowToDevice(row));
});

devicesRouter.post('/devices/pair-code', async (_req, res) => {
  const db = getDb();
  const now = Date.now();
  const code = String(Math.floor(100000 + crypto.randomInt(900000)));
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + 15 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO pairing_codes (code, created_at, expires_at, used_at) VALUES (?, ?, ?, NULL)`
  ).run(code, createdAt, expiresAt);

  const lanUrl = getLanUrls(Number(process.env.PORT || 3000))[0] || 'http://localhost:3000';
  const pairUrl = `${lanUrl}/?pair=${code}`;
  const qrDataUrl = await QRCode.toDataURL(pairUrl, {
    width: 240,
    margin: 1,
    color: { dark: '#0B1220', light: '#FFFFFF' },
  });

  const payload: DevicePairingSession = { code, expiresAt, pairUrl, qrDataUrl };
  res.json(payload);
});

devicesRouter.post('/devices/pair-with-code', (req, res) => {
  const db = getDb();
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Please enter a valid 6-digit pairing code.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM pairing_codes WHERE code = ?')
    .get(code) as { code: string; expires_at: string; used_at: string | null } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Pairing code not found.' });
    return;
  }
  if (row.used_at) {
    res.status(409).json({ error: 'Pairing code has already been used.' });
    return;
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    res.status(410).json({ error: 'Pairing code expired. Generate a fresh one on the Hub.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE pairing_codes SET used_at = ? WHERE code = ?').run(now, code);

  const deviceId =
    typeof req.body?.deviceId === 'string' && req.body.deviceId.trim()
      ? req.body.deviceId.trim()
      : crypto.randomUUID();
  const name =
    typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim()
      : 'Family Phone';
  const deviceType: DeviceRole = ['wall_display', 'tablet', 'phone', 'desktop'].includes(req.body?.deviceType)
    ? req.body.deviceType
    : 'phone';
  const room =
    typeof req.body?.room === 'string' && req.body.room.trim()
      ? req.body.room.trim()
      : 'Mobile';
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);

  db.prepare(
    `INSERT OR REPLACE INTO devices (id, name, device_type, room, user_agent, online, last_seen_at, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(deviceId, name, deviceType, room, userAgent, now, now);

  broadcastInvalidate(['devices'], 'device_paired');
  broadcast({
    type: 'toast',
    title: 'Device Paired',
    message: `${name} (${room}) joined the household mesh`,
  });

  const saved = db.prepare('SELECT * FROM devices WHERE id = ?').get(deviceId) as unknown as DeviceRow;
  res.json({ device: rowToDevice(saved) });
});

devicesRouter.post('/devices/announce', (req, res) => {
  const message = String(req.body?.message || '').trim();
  const sender = String(req.body?.sender || 'Household Hub').trim() || 'Household Hub';
  if (!message) {
    res.status(400).json({ error: 'Announcement message is required.' });
    return;
  }
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  broadcast({
    type: 'announcement',
    id,
    message,
    sender,
    createdAt,
  });
  res.json({ ok: true, id, message, sender, createdAt });
});

devicesRouter.post('/devices/:id/command', (req, res) => {
  const targetDeviceId = req.params.id;
  const command = req.body?.command as DeviceRemoteCommand | undefined;
  if (!command || typeof command.kind !== 'string') {
    res.status(400).json({ error: 'Invalid command payload.' });
    return;
  }
  broadcast({
    type: 'device_command',
    targetDeviceId,
    command,
  });
  res.json({ ok: true, targetDeviceId, command });
});

devicesRouter.delete('/devices/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM devices WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['devices']);
  res.json({ ok: true });
});
