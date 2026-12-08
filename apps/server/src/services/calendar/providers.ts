import { createDAVClient } from 'tsdav';
import { decryptSecret, encryptSecret } from '../../db/crypto.js';
import { getDb, getDecryptedSetting, getRawSetting, newId, nowIso } from '../../db/database.js';
import { broadcastInvalidate } from '../../ws.js';
import { buildIcsEventPayload, parseIcsString } from './icsParser.js';
import { upsertMergedEvent } from './dedup.js';

interface StoredCredentials {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  username?: string;
  password?: string;
  serverUrl?: string;
  remoteCalendarId?: string;
}

interface AccountRow {
  id: string;
  provider: string;
  display_name: string;
  account_identifier: string;
  calendar_url: string | null;
  credentials_enc: string | null;
  sync_token: string | null;
  color: string;
  default_profile_id: string | null;
  enabled: number;
  read_only: number;
}

function readCredentials(row: AccountRow): StoredCredentials {
  const raw = decryptSecret(row.credentials_enc);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as StoredCredentials;
  } catch {
    return {};
  }
}

function saveCredentials(accountId: string, creds: StoredCredentials): void {
  const db = getDb();
  db.prepare('UPDATE calendar_accounts SET credentials_enc = ? WHERE id = ?').run(
    encryptSecret(JSON.stringify(creds)),
    accountId
  );
}

// ============================================================================
// 1. PUBLIC / PRIVATE ICS & WEBCAL PROVIDER
// ============================================================================
async function syncIcsAccount(row: AccountRow): Promise<number> {
  if (!row.calendar_url) throw new Error('Missing ICS calendar URL');
  const fetchUrl = row.calendar_url.replace(/^webcal:\/\//i, 'https://');
  const res = await fetch(fetchUrl, {
    headers: { 'User-Agent': 'FamilyOS-CalendarSync/1.0' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`ICS fetch failed (${res.status} ${res.statusText})`);
  }
  const text = await res.text();
  const parsed = parseIcsString(text);
  return reconcileRemoteEvents(row, parsed.map((ev) => ({
    externalId: ev.uid,
    uid: ev.uid,
    etag: null,
    remoteUrl: null,
    title: ev.title,
    description: ev.description,
    location: ev.location,
    startAt: ev.startAt,
    endAt: ev.endAt,
    allDay: ev.allDay,
    rrule: ev.rrule,
  })));
}

// ============================================================================
// 2. APPLE ICLOUD & GENERIC CALDAV PROVIDER (2-WAY)
// ============================================================================
export async function discoverCalDavCalendars(params: {
  serverUrl?: string;
  username: string;
  password: string;
}): Promise<{ displayName: string; url: string; color?: string }[]> {
  const client = await createDAVClient({
    serverUrl: params.serverUrl?.trim() || 'https://caldav.icloud.com',
    credentials: {
      username: params.username.trim(),
      password: params.password.trim(),
    },
    authMethod: 'Basic',
    defaultAccountType: 'caldav',
  });

  const calendars = await client.fetchCalendars();
  return calendars
    .filter((c) => !c.components || c.components.includes('VEVENT'))
    .map((c) => ({
      displayName: typeof c.displayName === 'string' ? c.displayName : 'CalDAV Calendar',
      url: c.url,
      color: typeof (c as Record<string, unknown>).calendarColor === 'string'
        ? ((c as Record<string, unknown>).calendarColor as string).slice(0, 7)
        : undefined,
    }));
}

async function syncCalDavAccount(row: AccountRow): Promise<number> {
  const creds = readCredentials(row);
  if (!creds.username || !creds.password || !row.calendar_url) {
    throw new Error('Incomplete CalDAV credentials or calendar URL');
  }

  const client = await createDAVClient({
    serverUrl: creds.serverUrl || 'https://caldav.icloud.com',
    credentials: { username: creds.username, password: creds.password },
    authMethod: 'Basic',
    defaultAccountType: 'caldav',
  });

  const now = new Date();
  const timeRangeStart = new Date(now.getTime() - 90 * 86400_000).toISOString();
  const timeRangeEnd = new Date(now.getTime() + 365 * 86400_000).toISOString();

  const objects = await client.fetchCalendarObjects({
    calendar: { url: row.calendar_url },
    timeRange: { start: timeRangeStart, end: timeRangeEnd },
  });

  const remoteItems: RemoteNormalizedEvent[] = [];
  for (const obj of objects) {
    if (!obj.data) continue;
    const events = parseIcsString(obj.data);
    for (const ev of events) {
      remoteItems.push({
        externalId: ev.uid,
        uid: ev.uid,
        etag: obj.etag ?? null,
        remoteUrl: obj.url ?? null,
        title: ev.title,
        description: ev.description,
        location: ev.location,
        startAt: ev.startAt,
        endAt: ev.endAt,
        allDay: ev.allDay,
        rrule: ev.rrule,
      });
    }
  }

  return reconcileRemoteEvents(row, remoteItems);
}

async function pushCalDavEvent(
  row: AccountRow,
  ev: {
    uid: string;
    remoteUrl?: string | null;
    etag?: string | null;
    title: string;
    description: string;
    location: string;
    startAt: string;
    endAt: string;
    allDay: boolean;
    rrule?: string | null;
  }
): Promise<{ externalId: string; remoteUrl: string; etag: string | null }> {
  const creds = readCredentials(row);
  if (!creds.username || !creds.password || !row.calendar_url) {
    throw new Error('CalDAV credentials missing');
  }
  const client = await createDAVClient({
    serverUrl: creds.serverUrl || 'https://caldav.icloud.com',
    credentials: { username: creds.username, password: creds.password },
    authMethod: 'Basic',
    defaultAccountType: 'caldav',
  });

  const icsString = buildIcsEventPayload(ev);
  const filename = `${ev.uid.replace(/[^a-zA-Z0-9_-]/g, '')}.ics`;
  const targetUrl = ev.remoteUrl || `${row.calendar_url.replace(/\/$/, '')}/${filename}`;

  if (ev.remoteUrl) {
    await client.updateCalendarObject({
      calendarObject: {
        url: ev.remoteUrl,
        data: icsString,
        etag: ev.etag ?? undefined,
      },
    });
  } else {
    await client.createCalendarObject({
      calendar: { url: row.calendar_url },
      filename,
      iCalString: icsString,
    });
  }

  return { externalId: ev.uid, remoteUrl: targetUrl, etag: null };
}

async function removeCalDavEvent(row: AccountRow, remoteUrl: string | null, etag: string | null): Promise<void> {
  if (!remoteUrl) return;
  const creds = readCredentials(row);
  if (!creds.username || !creds.password) return;
  const client = await createDAVClient({
    serverUrl: creds.serverUrl || 'https://caldav.icloud.com',
    credentials: { username: creds.username, password: creds.password },
    authMethod: 'Basic',
    defaultAccountType: 'caldav',
  });
  await client.deleteCalendarObject({
    calendarObject: { url: remoteUrl, etag: etag ?? undefined },
  });
}

// ============================================================================
// 3. GOOGLE CALENDAR OAUTH2 PROVIDER (2-WAY REST v3)
// ============================================================================
export function getGoogleOAuthUrl(redirectUri: string, state: string): string {
  const clientId = getRawSetting('google_client_id');
  if (!clientId) throw new Error('Google Client ID is not configured in Settings');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/userinfo.email',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function completeGoogleOAuth(code: string, redirectUri: string): Promise<string[]> {
  const clientId = getRawSetting('google_client_id') ?? '';
  const clientSecret = getDecryptedSetting('google_client_secret');
  if (!clientId || !clientSecret) throw new Error('Google OAuth credentials missing');

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Google token exchange failed: ${await tokenRes.text()}`);
  }
  const tokens = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const userInfo = userRes.ok ? ((await userRes.json()) as { email?: string }) : {};
  const email = userInfo.email || 'Google Account';

  const calListRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!calListRes.ok) {
    throw new Error(`Failed listing Google calendars: ${await calListRes.text()}`);
  }
  const calList = (await calListRes.json()) as {
    items?: { id: string; summary: string; backgroundColor?: string; accessRole?: string; primary?: boolean }[];
  };

  const db = getDb();
  const createdIds: string[] = [];
  for (const cal of calList.items ?? []) {
    const existing = db
      .prepare('SELECT id FROM calendar_accounts WHERE provider = ? AND calendar_url = ?')
      .get('google', cal.id) as { id: string } | undefined;

    const creds: StoredCredentials = {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: Date.now() + tokens.expires_in * 1000,
      remoteCalendarId: cal.id,
    };

    const readOnly = cal.accessRole === 'reader' || cal.accessRole === 'freeBusyReader' ? 1 : 0;
    if (existing) {
      saveCredentials(existing.id, creds);
      createdIds.push(existing.id);
    } else {
      const id = newId();
      db.prepare(
        `INSERT INTO calendar_accounts
         (id, provider, display_name, account_identifier, calendar_url, credentials_enc, color, enabled, read_only, created_at)
         VALUES (?, 'google', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        cal.summary || email,
        email,
        cal.id,
        encryptSecret(JSON.stringify(creds)),
        cal.backgroundColor || '#38bdf8',
        cal.primary ? 1 : 0,
        readOnly,
        nowIso()
      );
      createdIds.push(id);
    }
  }
  return createdIds;
}

async function getValidGoogleToken(row: AccountRow): Promise<string> {
  const creds = readCredentials(row);
  if (creds.accessToken && creds.expiresAt && creds.expiresAt > Date.now() + 60_000) {
    return creds.accessToken;
  }
  if (!creds.refreshToken) {
    throw new Error('Google refresh token missing — please reconnect account');
  }
  const clientId = getRawSetting('google_client_id') ?? '';
  const clientSecret = getDecryptedSetting('google_client_secret');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: creds.refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) throw new Error(`Google token refresh failed (${res.status})`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  creds.accessToken = data.access_token;
  creds.expiresAt = Date.now() + data.expires_in * 1000;
  saveCredentials(row.id, creds);
  return data.access_token;
}

async function syncGoogleAccount(row: AccountRow): Promise<number> {
  const token = await getValidGoogleToken(row);
  const calId = encodeURIComponent(row.calendar_url || 'primary');
  const now = new Date();
  const timeMin = new Date(now.getTime() - 90 * 86400_000).toISOString();
  const timeMax = new Date(now.getTime() + 365 * 86400_000).toISOString();

  const url = `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?singleEvents=false&maxResults=2500&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Google events fetch failed (${res.status})`);

  const body = (await res.json()) as {
    items?: {
      id: string;
      iCalUID?: string;
      etag?: string;
      status?: string;
      summary?: string;
      description?: string;
      location?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      recurrence?: string[];
    }[];
  };

  const remoteItems: RemoteNormalizedEvent[] = [];
  for (const item of body.items ?? []) {
    if (item.status === 'cancelled') continue;
    const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
    const startAt = item.start?.dateTime
      ? new Date(item.start.dateTime).toISOString()
      : item.start?.date
      ? new Date(`${item.start.date}T00:00:00`).toISOString()
      : null;
    if (!startAt) continue;

    const endAt = item.end?.dateTime
      ? new Date(item.end.dateTime).toISOString()
      : item.end?.date
      ? new Date(`${item.end.date}T00:00:00`).toISOString()
      : new Date(new Date(startAt).getTime() + 3600_000).toISOString();

    const rruleLine = item.recurrence?.find((r) => r.toUpperCase().startsWith('RRULE:')) ?? null;

    remoteItems.push({
      externalId: item.id,
      uid: item.iCalUID || item.id,
      etag: item.etag ?? null,
      remoteUrl: null,
      title: item.summary || 'Untitled Event',
      description: item.description || '',
      location: item.location || '',
      startAt,
      endAt,
      allDay: isAllDay,
      rrule: rruleLine ? rruleLine.replace(/^RRULE:/i, '') : null,
    });
  }

  return reconcileRemoteEvents(row, remoteItems);
}

async function pushGoogleEvent(
  row: AccountRow,
  ev: {
    externalId?: string | null;
    title: string;
    description: string;
    location: string;
    startAt: string;
    endAt: string;
    allDay: boolean;
    rrule?: string | null;
  }
): Promise<{ externalId: string }> {
  const token = await getValidGoogleToken(row);
  const calId = encodeURIComponent(row.calendar_url || 'primary');
  const payload: Record<string, unknown> = {
    summary: ev.title,
    description: ev.description,
    location: ev.location,
    start: ev.allDay ? { date: ev.startAt.slice(0, 10) } : { dateTime: ev.startAt },
    end: ev.allDay ? { date: ev.endAt.slice(0, 10) } : { dateTime: ev.endAt },
  };
  if (ev.rrule) {
    payload.recurrence = [`RRULE:${ev.rrule.replace(/^RRULE:/i, '')}`];
  }

  const endpoint = ev.externalId
    ? `https://www.googleapis.com/calendar/v3/calendars/${calId}/events/${encodeURIComponent(ev.externalId)}`
    : `https://www.googleapis.com/calendar/v3/calendars/${calId}/events`;

  const res = await fetch(endpoint, {
    method: ev.externalId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Google event write failed (${res.status})`);
  const data = (await res.json()) as { id: string };
  return { externalId: data.id };
}

async function removeGoogleEvent(row: AccountRow, externalId: string | null): Promise<void> {
  if (!externalId) return;
  const token = await getValidGoogleToken(row);
  const calId = encodeURIComponent(row.calendar_url || 'primary');
  await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${calId}/events/${encodeURIComponent(externalId)}`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
  );
}

// ============================================================================
// 4. MICROSOFT OUTLOOK / 365 GRAPH OAUTH2 PROVIDER (2-WAY)
// ============================================================================
export function getOutlookOAuthUrl(redirectUri: string, state: string): string {
  const clientId = getRawSetting('outlook_client_id');
  const tenant = getRawSetting('outlook_tenant_id') || 'common';
  if (!clientId) throw new Error('Outlook Client ID is not configured in Settings');
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: 'offline_access User.Read Calendars.ReadWrite Mail.Read',
    state,
  });
  return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?${params.toString()}`;
}

export async function completeOutlookOAuth(code: string, redirectUri: string): Promise<string[]> {
  const clientId = getRawSetting('outlook_client_id') ?? '';
  const tenant = getRawSetting('outlook_tenant_id') || 'common';
  const clientSecret = getDecryptedSetting('outlook_client_secret');
  if (!clientId || !clientSecret) throw new Error('Outlook OAuth credentials missing');

  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        scope: 'offline_access User.Read Calendars.ReadWrite Mail.Read',
      }),
    }
  );
  if (!tokenRes.ok) throw new Error(`Outlook token exchange failed: ${await tokenRes.text()}`);
  const tokens = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  const meRes = await fetch('https://graph.microsoft.com/v1.0/me', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const me = meRes.ok ? ((await meRes.json()) as { mail?: string; userPrincipalName?: string }) : {};
  const email = me.mail || me.userPrincipalName || 'Outlook Account';

  const calRes = await fetch('https://graph.microsoft.com/v1.0/me/calendars', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!calRes.ok) throw new Error(`Outlook calendars list failed: ${await calRes.text()}`);
  const calData = (await calRes.json()) as {
    value?: { id: string; name: string; hexColor?: string; canEdit?: boolean; isDefaultCalendar?: boolean }[];
  };

  const db = getDb();
  const createdIds: string[] = [];
  for (const cal of calData.value ?? []) {
    const existing = db
      .prepare('SELECT id FROM calendar_accounts WHERE provider = ? AND calendar_url = ?')
      .get('outlook', cal.id) as { id: string } | undefined;

    const creds: StoredCredentials = {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: Date.now() + tokens.expires_in * 1000,
      remoteCalendarId: cal.id,
    };

    if (existing) {
      saveCredentials(existing.id, creds);
      createdIds.push(existing.id);
    } else {
      const id = newId();
      db.prepare(
        `INSERT INTO calendar_accounts
         (id, provider, display_name, account_identifier, calendar_url, credentials_enc, color, enabled, read_only, created_at)
         VALUES (?, 'outlook', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        cal.name || email,
        email,
        cal.id,
        encryptSecret(JSON.stringify(creds)),
        cal.hexColor || '#60a5fa',
        cal.isDefaultCalendar ? 1 : 0,
        cal.canEdit === false ? 1 : 0,
        nowIso()
      );
      createdIds.push(id);
    }
  }
  return createdIds;
}

async function getValidOutlookToken(row: AccountRow): Promise<string> {
  const creds = readCredentials(row);
  if (creds.accessToken && creds.expiresAt && creds.expiresAt > Date.now() + 60_000) {
    return creds.accessToken;
  }
  if (!creds.refreshToken) throw new Error('Outlook refresh token missing — please reconnect');
  const clientId = getRawSetting('outlook_client_id') ?? '';
  const tenant = getRawSetting('outlook_tenant_id') || 'common';
  const clientSecret = getDecryptedSetting('outlook_client_secret');

  const res = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: creds.refreshToken,
        grant_type: 'refresh_token',
        scope: 'offline_access User.Read Calendars.ReadWrite Mail.Read',
      }),
    }
  );
  if (!res.ok) throw new Error(`Outlook token refresh failed (${res.status})`);
  const data = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
  creds.accessToken = data.access_token;
  if (data.refresh_token) creds.refreshToken = data.refresh_token;
  creds.expiresAt = Date.now() + data.expires_in * 1000;
  saveCredentials(row.id, creds);
  return data.access_token;
}

export async function getAnyOutlookGraphToken(): Promise<string | null> {
  const row = getDb()
    .prepare("SELECT * FROM calendar_accounts WHERE provider = 'outlook' AND enabled = 1 LIMIT 1")
    .get() as AccountRow | undefined;
  if (!row) return null;
  try {
    return await getValidOutlookToken(row);
  } catch {
    return null;
  }
}

async function syncOutlookAccount(row: AccountRow): Promise<number> {
  const token = await getValidOutlookToken(row);
  const calId = encodeURIComponent(row.calendar_url || '');
  const now = new Date();
  const startIso = new Date(now.getTime() - 90 * 86400_000).toISOString();
  const endIso = new Date(now.getTime() + 365 * 86400_000).toISOString();

  const url = `https://graph.microsoft.com/v1.0/me/calendars/${calId}/calendarView?startDateTime=${encodeURIComponent(startIso)}&endDateTime=${encodeURIComponent(endIso)}&$top=1000`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Prefer: 'outlook.timezone="UTC"',
    },
  });
  if (!res.ok) throw new Error(`Outlook calendarView failed (${res.status})`);

  const body = (await res.json()) as {
    value?: {
      id: string;
      iCalUId?: string;
      subject?: string;
      bodyPreview?: string;
      location?: { displayName?: string };
      isAllDay?: boolean;
      isCancelled?: boolean;
      start?: { dateTime: string };
      end?: { dateTime: string };
    }[];
  };

  const remoteItems: RemoteNormalizedEvent[] = [];
  for (const item of body.value ?? []) {
    if (item.isCancelled || !item.start?.dateTime) continue;
    const startAt = new Date(
      item.start.dateTime.endsWith('Z') ? item.start.dateTime : `${item.start.dateTime}Z`
    ).toISOString();
    const endAt = item.end?.dateTime
      ? new Date(
          item.end.dateTime.endsWith('Z') ? item.end.dateTime : `${item.end.dateTime}Z`
        ).toISOString()
      : new Date(new Date(startAt).getTime() + 3600_000).toISOString();

    remoteItems.push({
      externalId: item.id,
      uid: item.iCalUId || item.id,
      etag: null,
      remoteUrl: null,
      title: item.subject || 'Untitled Event',
      description: item.bodyPreview || '',
      location: item.location?.displayName || '',
      startAt,
      endAt,
      allDay: Boolean(item.isAllDay),
      rrule: null,
    });
  }

  return reconcileRemoteEvents(row, remoteItems);
}

async function pushOutlookEvent(
  row: AccountRow,
  ev: {
    externalId?: string | null;
    title: string;
    description: string;
    location: string;
    startAt: string;
    endAt: string;
    allDay: boolean;
  }
): Promise<{ externalId: string }> {
  const token = await getValidOutlookToken(row);
  const calId = encodeURIComponent(row.calendar_url || '');
  const payload = {
    subject: ev.title,
    body: { contentType: 'Text', content: ev.description },
    location: { displayName: ev.location },
    isAllDay: ev.allDay,
    start: { dateTime: ev.startAt.replace(/Z$/, ''), timeZone: 'UTC' },
    end: { dateTime: ev.endAt.replace(/Z$/, ''), timeZone: 'UTC' },
  };
  const endpoint = ev.externalId
    ? `https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(ev.externalId)}`
    : `https://graph.microsoft.com/v1.0/me/calendars/${calId}/events`;

  const res = await fetch(endpoint, {
    method: ev.externalId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Outlook event write failed (${res.status})`);
  const data = (await res.json()) as { id: string };
  return { externalId: data.id };
}

async function removeOutlookEvent(row: AccountRow, externalId: string | null): Promise<void> {
  if (!externalId) return;
  const token = await getValidOutlookToken(row);
  await fetch(`https://graph.microsoft.com/v1.0/me/events/${encodeURIComponent(externalId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

// ============================================================================
// RECONCILIATION & 2-WAY PUSH DISPATCHER
// ============================================================================
interface RemoteNormalizedEvent {
  externalId: string;
  uid: string;
  etag: string | null;
  remoteUrl: string | null;
  title: string;
  description: string;
  location: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  rrule: string | null;
}

function reconcileRemoteEvents(row: AccountRow, remoteEvents: RemoteNormalizedEvent[]): number {
  const db = getDb();
  const defaultProfiles = row.default_profile_id ? JSON.stringify([row.default_profile_id]) : '[]';
  const existingRows = db
    .prepare('SELECT id, external_id, profile_ids_json, color FROM events WHERE account_id = ?')
    .all(row.id) as { id: string; external_id: string | null; profile_ids_json: string; color: string | null }[];

  const existingByExt = new Map<string, (typeof existingRows)[number]>();
  for (const r of existingRows) {
    if (r.external_id) existingByExt.set(r.external_id, r);
  }

  const seenExtIds = new Set<string>();
  const insertStmt = db.prepare(`
    INSERT INTO events
    (id, account_id, external_id, etag, remote_url, uid, title, description, location, start_at, end_at, all_day, rrule, color, profile_ids_json, category, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?)
  `);
  const updateStmt = db.prepare(`
    UPDATE events
    SET etag = ?, remote_url = ?, uid = ?, title = ?, description = ?, location = ?,
        start_at = ?, end_at = ?, all_day = ?, rrule = ?, updated_at = ?
    WHERE id = ?
  `);

  db.exec('BEGIN');
  try {
    for (const item of remoteEvents) {
      seenExtIds.add(item.externalId);
      const found = existingByExt.get(item.externalId);
      if (found) {
        updateStmt.run(
          item.etag,
          item.remoteUrl,
          item.uid,
          item.title,
          item.description,
          item.location,
          item.startAt,
          item.endAt,
          item.allDay ? 1 : 0,
          item.rrule,
          nowIso(),
          found.id
        );
      } else {
        const merged = upsertMergedEvent({
          accountId: row.id,
          externalId: item.externalId,
          etag: item.etag,
          remoteUrl: item.remoteUrl,
          uid: item.uid,
          title: item.title,
          description: item.description,
          location: item.location,
          startAt: item.startAt,
          endAt: item.endAt,
          allDay: item.allDay,
          rrule: item.rrule,
          color: row.color,
          profileIds: row.default_profile_id ? [row.default_profile_id] : [],
          category: 'synced',
        });
        if (merged.merged) {
          db.prepare('UPDATE events SET account_id = ?, external_id = ?, etag = ?, remote_url = ? WHERE id = ?').run(
            row.id,
            item.externalId,
            item.etag,
            item.remoteUrl,
            merged.id
          );
        }
      }
    }

    for (const existing of existingRows) {
      if (existing.external_id && !seenExtIds.has(existing.external_id)) {
        db.prepare('DELETE FROM events WHERE id = ?').run(existing.id);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return remoteEvents.length;
}

export async function syncAccountById(accountId: string): Promise<{ count: number }> {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM calendar_accounts WHERE id = ?')
    .get(accountId) as AccountRow | undefined;
  if (!row) throw new Error('Calendar account not found');

  try {
    let count = 0;
    if (row.provider === 'ics') count = await syncIcsAccount(row);
    else if (row.provider === 'icloud') count = await syncCalDavAccount(row);
    else if (row.provider === 'google') count = await syncGoogleAccount(row);
    else if (row.provider === 'outlook') count = await syncOutlookAccount(row);

    db.prepare('UPDATE calendar_accounts SET last_synced_at = ?, last_error = NULL WHERE id = ?').run(
      nowIso(),
      row.id
    );
    broadcastInvalidate(['events', 'calendars'], `Synced ${row.display_name}`);
    return { count };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    db.prepare('UPDATE calendar_accounts SET last_error = ? WHERE id = ?').run(message, row.id);
    broadcastInvalidate(['calendars']);
    throw err;
  }
}

export async function pushLocalEventToRemoteIfApplicable(eventId: string): Promise<void> {
  const db = getDb();
  const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as
    | {
        id: string;
        account_id: string | null;
        external_id: string | null;
        etag: string | null;
        remote_url: string | null;
        uid: string | null;
        title: string;
        description: string;
        location: string;
        start_at: string;
        end_at: string;
        all_day: number;
        rrule: string | null;
      }
    | undefined;
  if (!ev || !ev.account_id) return;

  const account = db
    .prepare('SELECT * FROM calendar_accounts WHERE id = ?')
    .get(ev.account_id) as AccountRow | undefined;
  if (!account || account.read_only || account.provider === 'ics') return;

  const uid = ev.uid || `${ev.id}@family-os.local`;
  if (account.provider === 'icloud') {
    const res = await pushCalDavEvent(account, {
      uid,
      remoteUrl: ev.remote_url,
      etag: ev.etag,
      title: ev.title,
      description: ev.description,
      location: ev.location,
      startAt: ev.start_at,
      endAt: ev.end_at,
      allDay: Boolean(ev.all_day),
      rrule: ev.rrule,
    });
    db.prepare('UPDATE events SET external_id = ?, remote_url = ?, uid = ? WHERE id = ?').run(
      res.externalId,
      res.remoteUrl,
      uid,
      ev.id
    );
  } else if (account.provider === 'google') {
    const res = await pushGoogleEvent(account, {
      externalId: ev.external_id,
      title: ev.title,
      description: ev.description,
      location: ev.location,
      startAt: ev.start_at,
      endAt: ev.end_at,
      allDay: Boolean(ev.all_day),
      rrule: ev.rrule,
    });
    db.prepare('UPDATE events SET external_id = ?, uid = ? WHERE id = ?').run(res.externalId, uid, ev.id);
  } else if (account.provider === 'outlook') {
    const res = await pushOutlookEvent(account, {
      externalId: ev.external_id,
      title: ev.title,
      description: ev.description,
      location: ev.location,
      startAt: ev.start_at,
      endAt: ev.end_at,
      allDay: Boolean(ev.all_day),
    });
    db.prepare('UPDATE events SET external_id = ?, uid = ? WHERE id = ?').run(res.externalId, uid, ev.id);
  }
}

export async function deleteRemoteEventIfApplicable(ev: {
  account_id: string | null;
  external_id: string | null;
  remote_url: string | null;
  etag: string | null;
}): Promise<void> {
  if (!ev.account_id) return;
  const db = getDb();
  const account = db
    .prepare('SELECT * FROM calendar_accounts WHERE id = ?')
    .get(ev.account_id) as AccountRow | undefined;
  if (!account || account.read_only || account.provider === 'ics') return;

  if (account.provider === 'icloud') {
    await removeCalDavEvent(account, ev.remote_url, ev.etag);
  } else if (account.provider === 'google') {
    await removeGoogleEvent(account, ev.external_id);
  } else if (account.provider === 'outlook') {
    await removeOutlookEvent(account, ev.external_id);
  }
}

export async function syncAllEnabledAccounts(): Promise<void> {
  const db = getDb();
  const rows = db
    .prepare('SELECT id FROM calendar_accounts WHERE enabled = 1')
    .all() as { id: string }[];
  for (const r of rows) {
    try {
      await syncAccountById(r.id);
    } catch {
      // Error already recorded on account row
    }
  }
}

let syncTimer: NodeJS.Timeout | null = null;
export function startCalendarSyncScheduler(): void {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    void syncAllEnabledAccounts();
  }, 5 * 60 * 1000);
  setTimeout(() => {
    void syncAllEnabledAccounts();
  }, 3000);
}
