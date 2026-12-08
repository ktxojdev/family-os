import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import ICAL from 'ical.js';
import multer from 'multer';
import { expandEventsForRange, type CalendarAccount, type CalendarEvent, type Profile } from '@family-os/shared';
import { encryptSecret } from '../db/crypto.js';
import { getDb, getMediaUploadDir, newId, nowIso } from '../db/database.js';
import { getMimeByPath } from '../services/media.js';
import { detectScheduleConflicts } from '../services/ai.js';
import {
  completeGoogleOAuth,
  completeOutlookOAuth,
  deleteRemoteEventIfApplicable,
  discoverCalDavCalendars,
  getGoogleOAuthUrl,
  getOutlookOAuthUrl,
  pushLocalEventToRemoteIfApplicable,
  syncAccountById,
  syncAllEnabledAccounts,
} from '../services/calendar/providers.js';
import { broadcastInvalidate } from '../ws.js';

export const calendarAndProfilesRouter = Router();

const avatarStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = path.join(getMediaUploadDir(), 'avatars');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, `profile-${req.params.id}-${Date.now()}${ext}`);
  },
});
const avatarUpload = multer({ storage: avatarStorage, limits: { fileSize: 15 * 1024 * 1024 } });

function mapProfileRow(r: Record<string, unknown>): Profile {
  return {
    id: String(r.id),
    name: String(r.name),
    role: r.role as Profile['role'],
    color: String(r.color),
    avatar: String(r.avatar),
    starBalance: Number(r.star_balance),
    sortOrder: Number(r.sort_order),
    createdAt: String(r.created_at),
  };
}

// ---- PROFILES ----
calendarAndProfilesRouter.get('/profiles', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM profiles ORDER BY sort_order ASC, created_at ASC')
    .all() as Record<string, unknown>[];
  res.json(rows.map(mapProfileRow));
});

calendarAndProfilesRouter.post('/profiles', (req, res) => {
  const { name, role = 'member', color = '#38bdf8', avatar = '🙂' } = req.body ?? {};
  if (!name?.trim()) {
    res.status(400).json({ error: 'Name is required' });
    return;
  }
  const db = getDb();
  const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM profiles').get() as { m: number }).m;
  const id = newId();
  db.prepare(
    'INSERT INTO profiles (id, name, role, color, avatar, star_balance, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)'
  ).run(id, name.trim(), role, color, avatar, maxOrder + 1, nowIso());
  broadcastInvalidate(['profiles']);
  const created = db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Record<string, unknown>;
  res.json(mapProfileRow(created));
});

calendarAndProfilesRouter.put('/profiles/:id', (req, res) => {
  const { name, role, color, avatar } = req.body ?? {};
  const db = getDb();
  const existing = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  db.prepare('UPDATE profiles SET name = ?, role = ?, color = ?, avatar = ? WHERE id = ?').run(
    name?.trim() || existing.name,
    role || existing.role,
    color || existing.color,
    avatar || existing.avatar,
    req.params.id
  );
  broadcastInvalidate(['profiles']);
  const updated = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.params.id) as Record<string, unknown>;
  res.json(mapProfileRow(updated));
});

calendarAndProfilesRouter.post('/profiles/:id/stars', (req, res) => {
  const delta = Number(req.body?.delta ?? 0);
  const reason = String(req.body?.reason || 'Manual star adjustment');
  if (!Number.isFinite(delta) || delta === 0) {
    res.status(400).json({ error: 'Non-zero delta required' });
    return;
  }
  const db = getDb();
  db.prepare('UPDATE profiles SET star_balance = MAX(0, star_balance + ?) WHERE id = ?').run(delta, req.params.id);
  db.prepare(
    'INSERT INTO star_ledger (id, profile_id, delta, reason, source_type, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(newId(), req.params.id, delta, reason, 'manual', nowIso());
  broadcastInvalidate(['profiles', 'stars']);
  res.json({ ok: true });
});

calendarAndProfilesRouter.post(
  '/profiles/:id/avatar',
  avatarUpload.single('avatar'),
  (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Image file is required' });
      return;
    }
    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM profiles WHERE id = ?')
      .get(req.params.id) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    const avatarUrl = `img:/api/profiles/${req.params.id}/avatar/${encodeURIComponent(req.file.filename)}`;
    db.prepare('UPDATE profiles SET avatar = ? WHERE id = ?').run(avatarUrl, req.params.id);
    broadcastInvalidate(['profiles']);
    res.json({ avatar: avatarUrl });
  }
);

calendarAndProfilesRouter.get('/profiles/:id/avatar/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const fullPath = path.join(getMediaUploadDir(), 'avatars', safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).end();
    return;
  }
  res.type(getMimeByPath(fullPath)).sendFile(fullPath);
});

calendarAndProfilesRouter.delete('/profiles/:id', (req, res) => {
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) as c FROM profiles').get() as { c: number }).c;
  if (count <= 1) {
    res.status(400).json({ error: 'At least one household profile must exist' });
    return;
  }
  db.prepare('DELETE FROM profiles WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['profiles', 'routines', 'chores']);
  res.json({ ok: true });
});

// ---- CALENDAR ACCOUNTS ----
calendarAndProfilesRouter.get('/calendars/accounts', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM calendar_accounts ORDER BY created_at ASC')
    .all() as Record<string, unknown>[];
  const accounts: CalendarAccount[] = rows.map((r) => ({
    id: String(r.id),
    provider: r.provider as CalendarAccount['provider'],
    displayName: String(r.display_name),
    accountIdentifier: String(r.account_identifier),
    calendarUrl: (r.calendar_url as string) || null,
    color: String(r.color),
    defaultProfileId: (r.default_profile_id as string) || null,
    enabled: Boolean(r.enabled),
    readOnly: Boolean(r.read_only),
    lastSyncedAt: (r.last_synced_at as string) || null,
    lastError: (r.last_error as string) || null,
    createdAt: String(r.created_at),
  }));
  res.json(accounts);
});

calendarAndProfilesRouter.post('/calendars/accounts/ics', async (req, res) => {
  try {
    const { displayName, url, color = '#38bdf8', defaultProfileId = null } = req.body ?? {};
    if (!url?.trim()) {
      res.status(400).json({ error: 'Calendar ICS/WebCal URL is required' });
      return;
    }
    const id = newId();
    getDb()
      .prepare(
        `INSERT INTO calendar_accounts
         (id, provider, display_name, account_identifier, calendar_url, color, default_profile_id, enabled, read_only, created_at)
         VALUES (?, 'ics', ?, ?, ?, ?, ?, 1, 1, ?)`
      )
      .run(
        id,
        displayName?.trim() || 'ICS Calendar Feed',
        url.trim(),
        url.trim(),
        color,
        defaultProfileId || null,
        nowIso()
      );
    const syncRes = await syncAccountById(id);
    res.json({ id, syncedEvents: syncRes.count });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

calendarAndProfilesRouter.post('/calendars/accounts/caldav/discover', async (req, res) => {
  try {
    const { serverUrl, username, password } = req.body ?? {};
    if (!username || !password) {
      res.status(400).json({ error: 'Apple ID / Username and App-Specific Password are required' });
      return;
    }
    const calendars = await discoverCalDavCalendars({ serverUrl, username, password });
    res.json({ calendars });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

calendarAndProfilesRouter.post('/calendars/accounts/caldav', async (req, res) => {
  try {
    const {
      serverUrl = 'https://caldav.icloud.com',
      username,
      password,
      calendarUrl,
      displayName,
      color = '#f472b6',
      defaultProfileId = null,
    } = req.body ?? {};
    if (!username || !password || !calendarUrl) {
      res.status(400).json({ error: 'Username, password, and calendarUrl are required' });
      return;
    }
    const id = newId();
    const credsEnc = encryptSecret(
      JSON.stringify({ serverUrl: serverUrl.trim(), username: username.trim(), password: password.trim() })
    );
    getDb()
      .prepare(
        `INSERT INTO calendar_accounts
         (id, provider, display_name, account_identifier, calendar_url, credentials_enc, color, default_profile_id, enabled, read_only, created_at)
         VALUES (?, 'icloud', ?, ?, ?, ?, ?, ?, 1, 0, ?)`
      )
      .run(
        id,
        displayName?.trim() || 'iCloud Calendar',
        username.trim(),
        calendarUrl,
        credsEnc,
        color,
        defaultProfileId || null,
        nowIso()
      );
    const syncRes = await syncAccountById(id);
    res.json({ id, syncedEvents: syncRes.count });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

function buildRedirectUri(req: import('express').Request, provider: 'google' | 'outlook'): string {
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}/api/calendars/oauth/${provider}/callback`;
}

calendarAndProfilesRouter.get('/calendars/oauth/google/start', (req, res) => {
  try {
    const url = getGoogleOAuthUrl(buildRedirectUri(req, 'google'), 'family-os-google');
    res.redirect(url);
  } catch (err) {
    res.status(400).send(err instanceof Error ? err.message : String(err));
  }
});

calendarAndProfilesRouter.get('/calendars/oauth/google/callback', async (req, res) => {
  try {
    const code = String(req.query.code || '');
    if (!code) throw new Error('Missing authorization code from Google');
    const ids = await completeGoogleOAuth(code, buildRedirectUri(req, 'google'));
    for (const id of ids) {
      const row = getDb().prepare('SELECT enabled FROM calendar_accounts WHERE id = ?').get(id) as { enabled: number } | undefined;
      if (row?.enabled) {
        await syncAccountById(id).catch(() => undefined);
      }
    }
    broadcastInvalidate(['calendars', 'events']);
    res.redirect('/?tab=settings&connected=google');
  } catch (err) {
    res.status(400).send(`Google OAuth failed: ${err instanceof Error ? err.message : String(err)}`);
  }
});

calendarAndProfilesRouter.get('/calendars/oauth/outlook/start', (req, res) => {
  try {
    const url = getOutlookOAuthUrl(buildRedirectUri(req, 'outlook'), 'family-os-outlook');
    res.redirect(url);
  } catch (err) {
    res.status(400).send(err instanceof Error ? err.message : String(err));
  }
});

calendarAndProfilesRouter.get('/calendars/oauth/outlook/callback', async (req, res) => {
  try {
    const code = String(req.query.code || '');
    if (!code) throw new Error('Missing authorization code from Microsoft');
    const ids = await completeOutlookOAuth(code, buildRedirectUri(req, 'outlook'));
    for (const id of ids) {
      const row = getDb().prepare('SELECT enabled FROM calendar_accounts WHERE id = ?').get(id) as { enabled: number } | undefined;
      if (row?.enabled) {
        await syncAccountById(id).catch(() => undefined);
      }
    }
    broadcastInvalidate(['calendars', 'events']);
    res.redirect('/?tab=settings&connected=outlook');
  } catch (err) {
    res.status(400).send(`Outlook OAuth failed: ${err instanceof Error ? err.message : String(err)}`);
  }
});

calendarAndProfilesRouter.patch('/calendars/accounts/:id', (req, res) => {
  const { enabled, color, defaultProfileId, displayName } = req.body ?? {};
  const db = getDb();
  const row = db.prepare('SELECT * FROM calendar_accounts WHERE id = ?').get(req.params.id) as
    | { enabled: number; color: string; default_profile_id: string | null; display_name: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  db.prepare(
    'UPDATE calendar_accounts SET enabled = ?, color = ?, default_profile_id = ?, display_name = ? WHERE id = ?'
  ).run(
    enabled !== undefined ? (enabled ? 1 : 0) : row.enabled,
    String(color ?? row.color),
    defaultProfileId !== undefined ? (defaultProfileId ? String(defaultProfileId) : null) : row.default_profile_id,
    String(displayName?.trim() || row.display_name),
    req.params.id
  );
  broadcastInvalidate(['calendars', 'events']);
  res.json({ ok: true });
});

calendarAndProfilesRouter.post('/calendars/accounts/:id/sync', async (req, res) => {
  try {
    const result = await syncAccountById(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

calendarAndProfilesRouter.post('/calendars/sync-all', async (_req, res) => {
  await syncAllEnabledAccounts();
  res.json({ ok: true });
});

calendarAndProfilesRouter.delete('/calendars/accounts/:id', (req, res) => {
  getDb().prepare('DELETE FROM calendar_accounts WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['calendars', 'events']);
  res.json({ ok: true });
});

// Shared Master Calendar ICS feed (subscribe from all 4 Gmails / Google Calendar -> From URL)
calendarAndProfilesRouter.get('/calendars/master.ics', (req, res) => {
  const db = getDb();
  const profileFilter = typeof req.query.profile === 'string' ? req.query.profile.trim().toLowerCase() : '';

  const profiles = db.prepare('SELECT id, name FROM profiles').all() as { id: string; name: string }[];
  const profileNameById = new Map(profiles.map((p) => [p.id, p.name]));
  const profileIdByName = new Map(profiles.map((p) => [p.name.trim().toLowerCase(), p.id]));
  const filterProfileId = profileFilter ? profileIdByName.get(profileFilter) || profileFilter : '';

  const rows = db
    .prepare(
      `SELECT e.* FROM events e
       LEFT JOIN calendar_accounts ca ON ca.id = e.account_id
       WHERE e.account_id IS NULL OR ca.enabled = 1
       ORDER BY e.start_at ASC`
    )
    .all() as {
    id: string;
    uid: string;
    title: string;
    description: string;
    location: string;
    start_at: string;
    end_at: string;
    all_day: number;
    rrule: string | null;
    profile_ids_json: string;
  }[];

  const vcal = new ICAL.Component(['vcalendar', [], []]);
  vcal.updatePropertyWithValue('prodid', '-//FamilyOS//Master Calendar//EN');
  vcal.updatePropertyWithValue('version', '2.0');
  vcal.updatePropertyWithValue('x-wr-calname', 'Murad Family Master Calendar');

  for (const r of rows) {
    const profileIds: string[] = JSON.parse(r.profile_ids_json || '[]');
    if (filterProfileId && !profileIds.includes(filterProfileId)) continue;

    const memberNames = profileIds
      .map((id) => profileNameById.get(id))
      .filter((n): n is string => Boolean(n));
    const summaryPrefix = memberNames.length > 0 ? `[${memberNames.join(', ')}] ` : '';

    const vevent = new ICAL.Component('vevent');
    const ev = new ICAL.Event(vevent);
    ev.uid = r.uid || `${r.id}@family-os.local`;
    ev.summary = r.title.startsWith('[') ? r.title : `${summaryPrefix}${r.title}`;
    ev.description = r.description || '';
    ev.location = r.location || '';

    const startDate = new Date(r.start_at);
    const endDate = new Date(r.end_at);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) continue;

    if (r.all_day) {
      const sTime = ICAL.Time.fromDateString(startDate.toISOString().slice(0, 10));
      const eTime = ICAL.Time.fromDateString(endDate.toISOString().slice(0, 10));
      vevent.updatePropertyWithValue('dtstart', sTime);
      vevent.updatePropertyWithValue('dtend', eTime);
    } else {
      vevent.updatePropertyWithValue('dtstart', ICAL.Time.fromJSDate(startDate, true));
      vevent.updatePropertyWithValue('dtend', ICAL.Time.fromJSDate(endDate, true));
    }

    if (r.rrule) {
      try {
        vevent.updatePropertyWithValue('rrule', ICAL.Recur.fromString(r.rrule.replace(/^RRULE:/i, '')));
      } catch {
        // Ignore malformed recurrence rule
      }
    }

    vcal.addSubcomponent(vevent);
  }

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="familyos-master.ics"');
  res.send(vcal.toString());
});

// ---- EVENTS ----
calendarAndProfilesRouter.get('/events', (req, res) => {
  const now = new Date();
  const rangeStart = String(
    req.query.start || new Date(now.getTime() - 45 * 86400_000).toISOString()
  );
  const rangeEnd = String(
    req.query.end || new Date(now.getTime() + 90 * 86400_000).toISOString()
  );

  const rows = getDb()
    .prepare(
      `SELECT e.*, ca.provider as account_provider, ca.enabled as account_enabled, ca.read_only as account_read_only, ca.color as account_color
       FROM events e
       LEFT JOIN calendar_accounts ca ON ca.id = e.account_id
       WHERE e.account_id IS NULL OR ca.enabled = 1`
    )
    .all() as Record<string, unknown>[];

  const baseEvents: CalendarEvent[] = rows.map((r) => ({
    id: String(r.id),
    accountId: (r.account_id as string) || null,
    externalId: (r.external_id as string) || null,
    uid: (r.uid as string) || null,
    title: String(r.title),
    description: String(r.description || ''),
    location: String(r.location || ''),
    startAt: String(r.start_at),
    endAt: String(r.end_at),
    allDay: Boolean(r.all_day),
    rrule: (r.rrule as string) || null,
    color: (r.color as string) || (r.account_color as string) || null,
    profileIds: JSON.parse(String(r.profile_ids_json || '[]')),
    category: String(r.category || 'general'),
    provider: ((r.account_provider as string) || 'local') as CalendarEvent['provider'],
    readOnly: Boolean(r.account_read_only),
    updatedAt: String(r.updated_at),
  }));

  res.json(expandEventsForRange(baseEvents, rangeStart, rangeEnd));
});

calendarAndProfilesRouter.get('/events/conflicts', (_req, res) => {
  res.json(detectScheduleConflicts(14));
});

calendarAndProfilesRouter.post('/events', async (req, res) => {
  try {
    const {
      accountId = null,
      title,
      description = '',
      location = '',
      startAt,
      endAt,
      allDay = false,
      rrule = null,
      color = null,
      profileIds = [],
      category = 'general',
    } = req.body ?? {};
    if (!title?.trim() || !startAt || !endAt) {
      res.status(400).json({ error: 'title, startAt, and endAt are required' });
      return;
    }
    const id = newId();
    getDb()
      .prepare(
        `INSERT INTO events
         (id, account_id, uid, title, description, location, start_at, end_at, all_day, rrule, color, profile_ids_json, category, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        accountId || null,
        `${id}@family-os.local`,
        title.trim(),
        description,
        location,
        new Date(startAt).toISOString(),
        new Date(endAt).toISOString(),
        allDay ? 1 : 0,
        rrule || null,
        color || null,
        JSON.stringify(Array.isArray(profileIds) ? profileIds : []),
        category,
        nowIso()
      );

    if (accountId) {
      await pushLocalEventToRemoteIfApplicable(id).catch((err) => {
        console.warn('2-way push warning:', err);
      });
    }

    broadcastInvalidate(['events']);
    res.json({ id });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

calendarAndProfilesRouter.put('/events/:id', async (req, res) => {
  try {
    const rawId = req.params.id.split('::')[0];
    const db = getDb();
    const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(rawId) as
      | {
          account_id: string | null;
          title: string;
          description: string;
          location: string;
          start_at: string;
          end_at: string;
          all_day: number;
          rrule: string | null;
          color: string | null;
          profile_ids_json: string;
          category: string;
        }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }

    const {
      title,
      description,
      location,
      startAt,
      endAt,
      allDay,
      rrule,
      color,
      profileIds,
      category,
    } = req.body ?? {};

    db.prepare(
      `UPDATE events
       SET title = ?, description = ?, location = ?, start_at = ?, end_at = ?,
           all_day = ?, rrule = ?, color = ?, profile_ids_json = ?, category = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      String(title?.trim() || existing.title),
      description !== undefined ? String(description) : existing.description,
      location !== undefined ? String(location) : existing.location,
      startAt ? new Date(startAt).toISOString() : existing.start_at,
      endAt ? new Date(endAt).toISOString() : existing.end_at,
      allDay !== undefined ? (allDay ? 1 : 0) : existing.all_day,
      rrule !== undefined ? (rrule ? String(rrule) : null) : existing.rrule,
      color !== undefined ? (color ? String(color) : null) : existing.color,
      profileIds !== undefined ? JSON.stringify(profileIds) : existing.profile_ids_json,
      String(category || existing.category),
      nowIso(),
      rawId
    );

    if (existing.account_id) {
      await pushLocalEventToRemoteIfApplicable(rawId).catch((err) => {
        console.warn('2-way update push warning:', err);
      });
    }

    broadcastInvalidate(['events']);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

calendarAndProfilesRouter.delete('/events/:id', async (req, res) => {
  const rawId = req.params.id.split('::')[0];
  const db = getDb();
  const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(rawId) as
    | { account_id: string | null; external_id: string | null; remote_url: string | null; etag: string | null }
    | undefined;
  if (existing) {
    await deleteRemoteEventIfApplicable(existing).catch(() => undefined);
    db.prepare('DELETE FROM events WHERE id = ?').run(rawId);
    broadcastInvalidate(['events']);
  }
  res.json({ ok: true });
});
