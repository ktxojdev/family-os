import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import type { MagicImportExtraction, MagicImportRecord } from '@family-os/shared';
import { hashPin, verifyPin } from '../db/crypto.js';
import {
  getDb,
  getHouseholdSettings,
  getMediaUploadDir,
  getRawSetting,
  newId,
  nowIso,
  setEncryptedSetting,
  setRawSetting,
} from '../db/database.js';
import { listOllamaModels, pollImapMagicInboxOnce, runMagicExtraction } from '../services/ai.js';
import {
  commitExtractedEventsWithDedup,
  extractWithAttachments,
  getAllowedIntakeSenders,
  isAllowedIntakeSender,
  resolveMemberProfileIds,
  type IntakeAttachment,
} from '../services/intake.js';
import { runOsAssistantCommand } from '../services/assistant.js';
import {
  callHomeAssistantService,
  fetchHomeAssistantCameraSnapshot,
  fetchHomeAssistantEntities,
} from '../services/homeassistant.js';
import { getMimeByPath, listMediaItems, scanLocalMediaFolder } from '../services/media.js';
import {
  connectWifiNetwork,
  createDatabaseBackupFile,
  getSystemInfo,
  scanWifiNetworks,
  setDisplayBrightness,
  setScreenRotation,
} from '../services/system.js';
import { getWeatherSummary, searchLocations } from '../services/weather.js';
import { broadcastInvalidate } from '../ws.js';

export const systemAiMediaRouter = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, getMediaUploadDir()),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 80 * 1024 * 1024 } });

// ---- HOUSEHOLD SETTINGS & PARENT PIN ----
systemAiMediaRouter.get('/settings', (_req, res) => {
  res.json(getHouseholdSettings());
});

systemAiMediaRouter.put('/settings', (req, res) => {
  const b = req.body ?? {};
  const mapSimple: [string, string][] = [
    ['householdName', 'household_name'],
    ['setupCompleted', 'setup_completed'],
    ['colorSeed', 'color_seed'],
    ['customPrimaryHex', 'custom_primary_hex'],
    ['customSurfaceHex', 'custom_surface_hex'],
    ['cardGlassOpacity', 'card_glass_opacity'],
    ['wallpaperType', 'wallpaper_type'],
    ['wallpaperValue', 'wallpaper_value'],
    ['wallpaperBlur', 'wallpaper_blur'],
    ['wallpaperDim', 'wallpaper_dim'],
    ['themeMode', 'theme_mode'],
    ['dayStartHour', 'day_start_hour'],
    ['nightStartHour', 'night_start_hour'],
    ['nightDimPercent', 'night_dim_percent'],
    ['screensaverIdleSeconds', 'screensaver_idle_seconds'],
    ['screensaverSlideSeconds', 'screensaver_slide_seconds'],
    ['timeFormat', 'time_format'],
    ['weatherLat', 'weather_lat'],
    ['weatherLon', 'weather_lon'],
    ['weatherCity', 'weather_city'],
    ['weatherUnit', 'weather_unit'],
    ['localMediaFolder', 'local_media_folder'],
    ['aiProvider', 'ai_provider'],
    ['ollamaUrl', 'ollama_url'],
    ['ollamaModel', 'ollama_model'],
    ['geminiModel', 'gemini_model'],
    ['openaiBaseUrl', 'openai_base_url'],
    ['openaiModel', 'openai_model'],
    ['googleClientId', 'google_client_id'],
    ['outlookClientId', 'outlook_client_id'],
    ['outlookTenantId', 'outlook_tenant_id'],
    ['homeAssistantUrl', 'ha_url'],
    ['imapHost', 'imap_host'],
    ['imapPort', 'imap_port'],
    ['imapUser', 'imap_user'],
    ['imapEnabled', 'imap_enabled'],
    ['adsEnabled', 'ads_enabled'],
    ['adsterraKey', 'adsterra_key'],
    ['donationUrl', 'donation_url'],
    ['donationLabel', 'donation_label'],
    ['proCheckoutUrl', 'pro_checkout_url'],
  ];

  for (const [jsonKey, dbKey] of mapSimple) {
    if (b[jsonKey] !== undefined) {
      setRawSetting(dbKey, String(b[jsonKey]));
    }
  }

  if (Array.isArray(b.homeAssistantPinnedEntities)) {
    setRawSetting('ha_pinned_entities', JSON.stringify(b.homeAssistantPinnedEntities));
  }

  if (typeof b.geminiApiKey === 'string' && b.geminiApiKey.trim()) {
    setEncryptedSetting('gemini_api_key', b.geminiApiKey.trim());
  }
  if (typeof b.openaiApiKey === 'string' && b.openaiApiKey.trim()) {
    setEncryptedSetting('openai_api_key', b.openaiApiKey.trim());
  }
  if (typeof b.googleClientSecret === 'string' && b.googleClientSecret.trim()) {
    setEncryptedSetting('google_client_secret', b.googleClientSecret.trim());
  }
  if (typeof b.outlookClientSecret === 'string' && b.outlookClientSecret.trim()) {
    setEncryptedSetting('outlook_client_secret', b.outlookClientSecret.trim());
  }
  if (typeof b.homeAssistantToken === 'string' && b.homeAssistantToken.trim()) {
    setEncryptedSetting('ha_token', b.homeAssistantToken.trim());
  }
  if (typeof b.imapPass === 'string' && b.imapPass.trim()) {
    setEncryptedSetting('imap_pass', b.imapPass.trim());
  }

  if (b.localMediaFolder !== undefined) {
    scanLocalMediaFolder();
  }

  broadcastInvalidate(['settings', 'weather', 'media']);
  res.json(getHouseholdSettings());
});

systemAiMediaRouter.post('/settings/pin', (req, res) => {
  const { currentPin, newPin } = req.body ?? {};
  const existingHash = getRawSetting('parent_pin_hash');
  if (existingHash && !verifyPin(currentPin || '', existingHash)) {
    res.status(403).json({ error: 'Current Parent PIN is incorrect' });
    return;
  }
  if (!newPin) {
    getDb().prepare("DELETE FROM settings WHERE key = 'parent_pin_hash'").run();
  } else {
    setRawSetting('parent_pin_hash', hashPin(String(newPin)));
  }
  broadcastInvalidate(['settings']);
  res.json({ ok: true });
});

systemAiMediaRouter.post('/settings/verify-pin', (req, res) => {
  const existingHash = getRawSetting('parent_pin_hash');
  const valid = verifyPin(String(req.body?.pin || ''), existingHash);
  res.json({ valid });
});

// ---- FULL-OS AI ASSISTANT ----
systemAiMediaRouter.post('/assistant/command', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    const history = Array.isArray(req.body?.history)
      ? req.body.history
          .filter((h: unknown): h is { role: 'user' | 'assistant'; text: string } =>
            Boolean(h && typeof h === 'object' && 'text' in h && 'role' in h)
          )
          .slice(-8)
      : [];
    const result = await runOsAssistantCommand(prompt, history);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---- WEATHER ----
systemAiMediaRouter.get('/weather', async (req, res) => {
  try {
    const data = await getWeatherSummary(req.query.refresh === '1');
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

systemAiMediaRouter.get('/weather/search', async (req, res) => {
  try {
    const results = await searchLocations(String(req.query.q || ''));
    res.json(results);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---- MAGIC IMPORT & AI ----
systemAiMediaRouter.get('/ai/ollama-models', async (req, res) => {
  try {
    const models = await listOllamaModels(req.query.url ? String(req.query.url) : undefined);
    res.json({ models });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

systemAiMediaRouter.get('/magic-import', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM magic_imports ORDER BY created_at DESC LIMIT 40')
    .all() as Record<string, unknown>[];
  const items: MagicImportRecord[] = rows.map((r) => ({
    id: String(r.id),
    sourceType: r.source_type as MagicImportRecord['sourceType'],
    title: String(r.title),
    rawText: String(r.raw_text || ''),
    imageUrl: r.image_path ? `/api/magic-import/image/${r.id}` : null,
    extraction: JSON.parse(String(r.extraction_json)) as MagicImportExtraction,
    status: r.status as MagicImportRecord['status'],
    createdAt: String(r.created_at),
  }));
  res.json(items);
});

systemAiMediaRouter.get('/magic-import/image/:id', (req, res) => {
  const row = getDb()
    .prepare('SELECT image_path FROM magic_imports WHERE id = ?')
    .get(req.params.id) as { image_path: string | null } | undefined;
  if (!row?.image_path || !fs.existsSync(row.image_path)) {
    res.status(404).end();
    return;
  }
  res.type(getMimeByPath(row.image_path)).sendFile(row.image_path);
});

systemAiMediaRouter.post('/magic-import/extract', upload.single('image'), async (req, res) => {
  try {
    const rawText = String(req.body?.text || '').trim();
    const title =
      String(req.body?.title || '').trim() ||
      (req.file ? `Flyer: ${req.file.originalname}` : rawText.slice(0, 48) || 'Magic Import');
    if (!rawText && !req.file) {
      res.status(400).json({ error: 'Provide text/email content or upload a photo/flyer' });
      return;
    }

    const extraction = await runMagicExtraction({
      rawText,
      imagePath: req.file?.path || null,
      mimeType: req.file?.mimetype || null,
    });

    const id = newId();
    getDb()
      .prepare(
        `INSERT INTO magic_imports (id, source_type, title, raw_text, image_path, extraction_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(
        id,
        req.file ? 'image' : 'text',
        title,
        rawText,
        req.file?.path || null,
        JSON.stringify(extraction),
        nowIso()
      );

    broadcastInvalidate(['magic_imports']);
    res.json({ id, extraction });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

systemAiMediaRouter.post('/magic-import/:id/approve', (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM magic_imports WHERE id = ?').get(req.params.id) as
    | { id: string; extraction_json: string; status: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Import item not found' });
    return;
  }

  const extraction: MagicImportExtraction = req.body?.extraction || JSON.parse(row.extraction_json);
  const defaultProfileIds: string[] = Array.isArray(req.body?.profileIds) ? req.body.profileIds : [];

  db.exec('BEGIN');
  try {
    commitExtractedEventsWithDedup({
      events: extraction.events ?? [],
      baseProfileIds: defaultProfileIds,
      category: 'magic_import',
    });

    for (const task of extraction.tasks ?? []) {
      const targetKind = task.listKind === 'grocery' ? 'grocery' : 'todo';
      const list = db
        .prepare('SELECT id FROM lists WHERE kind = ? ORDER BY created_at ASC LIMIT 1')
        .get(targetKind) as { id: string } | undefined;
      if (list) {
        db.prepare(
          `INSERT INTO list_items (id, list_id, text, quantity, unit, checked, source_note, created_at)
           VALUES (?, ?, ?, NULL, '', 0, 'Magic Import', ?)`
        ).run(newId(), list.id, task.text, nowIso());
      }
    }

    for (const meal of extraction.meals ?? []) {
      db.prepare(
        `INSERT INTO meal_plans (id, date_key, slot, custom_title, notes, servings)
         VALUES (?, ?, ?, ?, 'Magic Import', 4)
         ON CONFLICT(date_key, slot) DO UPDATE SET custom_title = excluded.custom_title`
      ).run(newId(), meal.dateKey, meal.slot || 'dinner', meal.title);
    }

    db.prepare("UPDATE magic_imports SET status = 'approved' WHERE id = ?").run(row.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  broadcastInvalidate(['magic_imports', 'events', 'lists', 'meals']);
  res.json({ ok: true });
});

systemAiMediaRouter.delete('/magic-import/:id', (req, res) => {
  getDb().prepare('DELETE FROM magic_imports WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['magic_imports']);
  res.json({ ok: true });
});

systemAiMediaRouter.post('/magic-import/poll-imap', async (_req, res) => {
  try {
    const count = await pollImapMagicInboxOnce(true);
    res.json({ imported: count });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Intake config (Sender allowlist + +tag addresses + Master ICS feed)
systemAiMediaRouter.get('/intake/config', (_req, res) => {
  const s = getHouseholdSettings();
  const baseInbox = s.imapUser || 'muradfamily@atomicmail.io';
  const [localPart, domain] = baseInbox.includes('@') ? baseInbox.split('@') : [baseInbox, 'atomicmail.io'];
  const profiles = getDb().prepare('SELECT id, name, color FROM profiles ORDER BY sort_order ASC').all() as {
    id: string;
    name: string;
    color: string;
  }[];

  res.json({
    intakeInbox: baseInbox,
    allowedSenders: getAllowedIntakeSenders(),
    memberIntakeAddresses: profiles.map((p) => ({
      profileId: p.id,
      name: p.name,
      color: p.color,
      address: `${localPart}+${p.name.trim().toLowerCase()}@${domain}`,
    })),
    masterCalendarIcsPath: '/api/calendars/master.ics',
  });
});

systemAiMediaRouter.put('/intake/config', (req, res) => {
  const list = Array.isArray(req.body?.allowedSenders)
    ? req.body.allowedSenders.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean).join(', ')
    : String(req.body?.allowedSenders || '').trim();
  setRawSetting('intake_allowed_senders', list);
  res.json({ ok: true, allowedSenders: getAllowedIntakeSenders() });
});

// Zero-password webhook for Zapier, Power Automate, or Email Workers
// Supports: sender allowlist, +tag -> Member ID routing, .ics + .pdf attachments, and deduplication
systemAiMediaRouter.post('/magic-import/webhook', async (req, res) => {
  try {
    const subject = String(req.body?.subject || 'Forwarded Newsletter').trim();
    const from = String(req.body?.from || '').trim();
    const forwardedBy = String(req.body?.forwardedBy || '').trim();
    const to = String(req.body?.to || '').trim();
    const deliveredTo = String(req.body?.deliveredTo || '').trim();
    const memberTag = String(req.body?.memberTag || '').trim();
    const bodyText = String(req.body?.text || req.body?.body || '').trim();
    const attachments: IntakeAttachment[] = Array.isArray(req.body?.attachments) ? req.body.attachments : [];

    if (!isAllowedIntakeSender(from, forwardedBy)) {
      res.status(403).json({
        error: 'Sender not in family intake allowlist',
        from,
        forwardedBy,
      });
      return;
    }

    if (!bodyText && !subject && attachments.length === 0) {
      res.status(400).json({ error: 'Email text, subject, or attachments are required.' });
      return;
    }

    const baseProfileIds = resolveMemberProfileIds({ to, deliveredTo, memberTag });
    const combined = `${subject}${from ? `\nFrom: ${from}` : ''}${to ? `\nTo: ${to}` : ''}\n\n${bodyText}`.slice(0, 14000);
    const extraction = await extractWithAttachments({ rawText: combined, attachments });
    const db = getDb();
    const importId = newId();
    const autoApprove = req.body?.autoApprove !== false;

    db.prepare(
      `INSERT INTO magic_imports (id, source_type, title, raw_text, extraction_json, status, created_at)
       VALUES (?, 'email', ?, ?, ?, ?, ?)`
    ).run(
      importId,
      subject,
      bodyText.slice(0, 8000),
      JSON.stringify(extraction),
      autoApprove ? 'approved' : 'pending',
      nowIso()
    );

    let eventsAdded = 0;
    let eventsMerged = 0;
    if (autoApprove && extraction.events.length > 0) {
      const commitRes = commitExtractedEventsWithDedup({
        events: extraction.events,
        baseProfileIds,
        category: 'school',
      });
      eventsAdded = commitRes.eventsAdded;
      eventsMerged = commitRes.eventsMerged;
      broadcastInvalidate(['events']);
    }

    broadcastInvalidate(['magic_imports'], `Newsletter imported: ${subject}`);
    res.json({
      ok: true,
      id: importId,
      taggedProfileIds: baseProfileIds,
      eventsAdded,
      eventsMerged,
      extraction,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---- PHOTO & VIDEO FRAME MEDIA ----
systemAiMediaRouter.get('/media', (_req, res) => {
  res.json(listMediaItems());
});

systemAiMediaRouter.post('/media/upload', upload.array('files', 20), (req, res) => {
  const files = (req.files as Express.Multer.File[]) || [];
  const caption = String(req.body?.caption || '').trim();
  const db = getDb();
  const stmt = db.prepare(
    `INSERT INTO media_items (id, source, media_type, file_path, caption, favorite, created_at)
     VALUES (?, 'upload', ?, ?, ?, 0, ?)`
  );
  for (const f of files) {
    const mediaType = f.mimetype.startsWith('video/') ? 'video' : 'photo';
    stmt.run(newId(), mediaType, f.path, caption, nowIso());
  }
  broadcastInvalidate(['media']);
  res.json({ uploaded: files.length });
});

systemAiMediaRouter.post('/media/scan-folder', (_req, res) => {
  const stats = scanLocalMediaFolder();
  res.json(stats);
});

systemAiMediaRouter.patch('/media/:id', (req, res) => {
  const { favorite, caption } = req.body ?? {};
  const db = getDb();
  const row = db.prepare('SELECT favorite, caption FROM media_items WHERE id = ?').get(req.params.id) as
    | { favorite: number; caption: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Media item not found' });
    return;
  }
  db.prepare('UPDATE media_items SET favorite = ?, caption = ? WHERE id = ?').run(
    favorite !== undefined ? (favorite ? 1 : 0) : row.favorite,
    caption !== undefined ? String(caption) : row.caption,
    req.params.id
  );
  broadcastInvalidate(['media']);
  res.json({ ok: true });
});

systemAiMediaRouter.delete('/media/:id', (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT source, file_path FROM media_items WHERE id = ?').get(req.params.id) as
    | { source: string; file_path: string }
    | undefined;
  if (row) {
    if (row.source === 'upload' && fs.existsSync(row.file_path)) {
      fs.unlinkSync(row.file_path);
    }
    db.prepare('DELETE FROM media_items WHERE id = ?').run(req.params.id);
    broadcastInvalidate(['media']);
  }
  res.json({ ok: true });
});

systemAiMediaRouter.get('/media/file/:id', (req, res) => {
  const row = getDb()
    .prepare('SELECT file_path FROM media_items WHERE id = ?')
    .get(req.params.id) as { file_path: string } | undefined;
  if (!row || !fs.existsSync(row.file_path)) {
    res.status(404).end();
    return;
  }
  res.type(getMimeByPath(row.file_path)).sendFile(row.file_path);
});

// ---- HOME ASSISTANT ----
systemAiMediaRouter.get('/ha/entities', async (_req, res) => {
  try {
    const entities = await fetchHomeAssistantEntities();
    res.json(entities);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

systemAiMediaRouter.post('/ha/service', async (req, res) => {
  try {
    const { domain, service, entityId, serviceData } = req.body ?? {};
    await callHomeAssistantService({ domain, service, entityId, serviceData });
    broadcastInvalidate(['ha']);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

systemAiMediaRouter.get('/ha/camera/:entityId', async (req, res) => {
  try {
    const snap = await fetchHomeAssistantCameraSnapshot(req.params.entityId);
    res.type(snap.contentType).send(snap.buffer);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---- SYSTEM / HARDWARE APPLIANCE ADAPTER ----
systemAiMediaRouter.get('/system/info', async (_req, res) => {
  const uiPort = Number(process.env.PUBLIC_UI_PORT || 3000);
  const info = await getSystemInfo(uiPort);
  res.json(info);
});

systemAiMediaRouter.post('/system/brightness', async (req, res) => {
  const applied = await setDisplayBrightness(Number(req.body?.percent ?? 100));
  res.json({ brightnessPercent: applied });
});

systemAiMediaRouter.post('/system/rotation', async (req, res) => {
  const rot = req.body?.rotation || 'normal';
  await setScreenRotation(rot);
  res.json({ rotation: rot });
});

systemAiMediaRouter.get('/system/wifi', async (_req, res) => {
  const networks = await scanWifiNetworks();
  res.json(networks);
});

systemAiMediaRouter.post('/system/wifi/connect', async (req, res) => {
  try {
    await connectWifiNetwork(String(req.body?.ssid || ''), req.body?.password);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

systemAiMediaRouter.get('/system/backup', (_req, res) => {
  const backupFile = createDatabaseBackupFile();
  res.download(backupFile, path.basename(backupFile));
});

// ---- MONETIZATION: FAMILYOS PLUS LICENSE & ADSTERRA ----
const LICENSE_SIGNING_SECRET =
  process.env.FAMILYOS_LICENSE_SECRET || 'familyos-plus-v1-commercial-key';

async function signLicensePayload(planCode: 'PLUS' | 'LIFE', token: string): Promise<string> {
  const cryptoMod = await import('node:crypto');
  return cryptoMod
    .createHmac('sha256', LICENSE_SIGNING_SECRET)
    .update(`FMOS-${planCode}-${token}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
}

systemAiMediaRouter.post('/monetization/issue-key', async (req, res) => {
  const plan: 'plus_monthly' | 'lifetime' =
    req.body?.plan === 'plus_monthly' ? 'plus_monthly' : 'lifetime';
  const planCode = plan === 'plus_monthly' ? 'PLUS' : 'LIFE';
  const cryptoMod = await import('node:crypto');
  const token = cryptoMod.randomBytes(2).toString('hex').toUpperCase();
  const sig = await signLicensePayload(planCode, token);
  const licenseKey = `FMOS-${planCode}-${token}-${sig}`;
  res.json({ licenseKey, plan });
});

systemAiMediaRouter.post('/monetization/activate', async (req, res) => {
  const raw = String(req.body?.licenseKey || '')
    .trim()
    .toUpperCase();
  const match = raw.match(/^FMOS-(PLUS|LIFE)-([A-F0-9]{4})-([A-F0-9]{8})$/);
  if (!match) {
    res.status(400).json({ error: 'Invalid license key format. Expected FMOS-XXXX-XXXX-XXXXXXXX.' });
    return;
  }
  const [, planCode, token, sig] = match;
  const expected = await signLicensePayload(planCode as 'PLUS' | 'LIFE', token);
  if (sig !== expected) {
    res.status(403).json({ error: 'License key signature is invalid.' });
    return;
  }

  const proPlan = planCode === 'PLUS' ? 'plus_monthly' : 'lifetime';
  setRawSetting('pro_unlocked', 'true');
  setRawSetting('pro_plan', proPlan);
  setRawSetting('pro_license_key', raw);
  setRawSetting('ads_enabled', 'false');
  broadcastInvalidate(['settings']);
  res.json({ ok: true, proPlan, settings: getHouseholdSettings() });
});

systemAiMediaRouter.post('/monetization/deactivate', (_req, res) => {
  setRawSetting('pro_unlocked', 'false');
  setRawSetting('pro_plan', 'free');
  setRawSetting('ads_enabled', 'true');
  broadcastInvalidate(['settings']);
  res.json({ ok: true, settings: getHouseholdSettings() });
});

// ---- CUSTOM WALLPAPER URL (DRIVE/DROPBOX/ONEDRIVE/ANY) & AI IMAGE/THEME CREATOR ----
function normalizeCloudImageUrl(rawUrl: string): string {
  const u = rawUrl.trim();
  const driveMatch = u.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveMatch) return `https://drive.google.com/uc?export=view&id=${driveMatch[1]}`;
  const driveOpen = u.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (driveOpen) return `https://drive.google.com/uc?export=view&id=${driveOpen[1]}`;
  if (u.includes('dropbox.com')) {
    return u.replace(/([?&])dl=0\b/, '$1raw=1').replace(/([?&])dl=1\b/, '$1raw=1');
  }
  return u;
}

systemAiMediaRouter.post('/wallpaper/url', (req, res) => {
  const raw = String(req.body?.url || '').trim();
  if (!raw || !/^https?:\/\//i.test(raw)) {
    res.status(400).json({ error: 'Please enter a valid http/https image URL.' });
    return;
  }
  const normalized = normalizeCloudImageUrl(raw);
  setRawSetting('wallpaper_type', 'custom');
  setRawSetting('wallpaper_value', normalized);
  broadcastInvalidate(['settings']);
  res.json({ ok: true, url: normalized });
});

systemAiMediaRouter.post('/theme/ai', async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) {
    res.status(400).json({ error: 'Describe the theme you want.' });
    return;
  }

  const lower = prompt.toLowerCase();
  let primaryHex = '#2563eb';
  let surfaceHex = '#f5f2eb';
  let themeMode: 'light' | 'dark' = lower.includes('dark') || lower.includes('night') ? 'dark' : 'light';

  if (/ocean|sea|sky|blue|ice/.test(lower)) primaryHex = '#0284c7';
  else if (/forest|green|mint|sage|nature|plant/.test(lower)) primaryHex = '#059669';
  else if (/sunset|coral|peach|warm|autumn|orange/.test(lower)) primaryHex = '#ea580c';
  else if (/lavender|purple|violet|dream/.test(lower)) primaryHex = '#7c3aed';
  else if (/rose|pink|blush|cherry/.test(lower)) primaryHex = '#e11d48';

  try {
    const { getDecryptedSetting } = await import('../db/database.js');
    const apiKey = getDecryptedSetting('gemini_api_key');
    if (apiKey) {
      const s = getHouseholdSettings();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        s.geminiModel || 'gemini-3.5-flash-lite'
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const aiRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `Return JSON ONLY: {"primaryHex":"#rrggbb","surfaceHex":"#rrggbb","themeMode":"light"|"dark"} matching the theme mood: ${prompt}`,
                },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (aiRes.ok) {
        const body = (await aiRes.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const txt = body.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (txt) {
          const parsed = JSON.parse(txt.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, ''));
          if (/^#[0-9a-f]{6}$/i.test(parsed.primaryHex || '')) primaryHex = parsed.primaryHex;
          if (/^#[0-9a-f]{6}$/i.test(parsed.surfaceHex || '')) surfaceHex = parsed.surfaceHex;
          if (parsed.themeMode === 'dark' || parsed.themeMode === 'light') themeMode = parsed.themeMode;
        }
      }
    }
  } catch {
    // Use deterministic mood palette
  }

  setRawSetting('color_seed', 'custom');
  setRawSetting('custom_primary_hex', primaryHex);
  setRawSetting('custom_surface_hex', surfaceHex);
  setRawSetting('theme_mode', themeMode);
  broadcastInvalidate(['settings']);
  res.json({ ok: true, primaryHex, surfaceHex, themeMode });
});
