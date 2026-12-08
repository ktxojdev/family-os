import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { HouseholdSettings } from '@family-os/shared';
import { decryptSecret, encryptSecret, getDataDir } from './crypto.js';
import { MIGRATIONS } from './migrations.js';

let dbInstance: DatabaseSync | null = null;

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function getDbPath(): string {
  return path.join(getDataDir(), 'family-os.db');
}

export function getMediaUploadDir(): string {
  const dir = path.join(getDataDir(), 'media');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dbPath = getDbPath();
  const db = new DatabaseSync(dbPath);

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[];
  const appliedSet = new Set(appliedRows.map((r) => r.version));

  for (const m of MIGRATIONS) {
    if (!appliedSet.has(m.version)) {
      db.exec('BEGIN');
      try {
        db.exec(m.sql);
        db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
          m.version,
          m.name,
          nowIso()
        );
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  seedInitialDefaultsIfEmpty(db);
  dbInstance = db;
  return db;
}

function seedInitialDefaultsIfEmpty(db: DatabaseSync): void {
  const listCount = (db.prepare('SELECT COUNT(*) as c FROM lists').get() as { c: number }).c;
  if (listCount === 0) {
    const insertList = db.prepare(
      'INSERT INTO lists (id, name, kind, icon, color, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertList.run(newId(), 'Grocery List', 'grocery', 'ms:shopping_cart', '#34d399', nowIso());
    insertList.run(newId(), 'Household To-Do', 'todo', 'ms:checklist', '#38bdf8', nowIso());
  }

  const profileCount = (db.prepare('SELECT COUNT(*) as c FROM profiles').get() as { c: number }).c;
  if (profileCount === 0) {
    db.prepare(
      'INSERT INTO profiles (id, name, role, color, avatar, star_balance, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(newId(), 'Everyone', 'parent', '#38bdf8', 'ms:home', 0, 0, nowIso());
  }
}

export function getRawSetting(key: string): string | null {
  const db = getDb();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setRawSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, nowIso());
}

export function setEncryptedSetting(key: string, secretPlaintext: string): void {
  setRawSetting(key, encryptSecret(secretPlaintext));
}

export function getDecryptedSetting(key: string): string {
  return decryptSecret(getRawSetting(key));
}

export function getHouseholdSettings(): HouseholdSettings {
  const get = (k: string, fallback: string) => getRawSetting(k) ?? fallback;
  const getNum = (k: string, fallback: number) => {
    const raw = getRawSetting(k);
    const n = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : fallback;
  };

  let pinnedEntities: string[] = [];
  try {
    pinnedEntities = JSON.parse(get('ha_pinned_entities', '[]'));
  } catch {
    pinnedEntities = [];
  }

  return {
    householdName: get('household_name', 'Our Home'),
    setupCompleted: get('setup_completed', 'false') === 'true',
    colorSeed: (get('color_seed', 'blue') as HouseholdSettings['colorSeed']),
    customPrimaryHex: get('custom_primary_hex', ''),
    customSurfaceHex: get('custom_surface_hex', ''),
    cardGlassOpacity: getNum('card_glass_opacity', 92),
    wallpaperType: (get('wallpaper_type', 'none') as HouseholdSettings['wallpaperType']),
    wallpaperValue: get('wallpaper_value', 'aurora-obsidian'),
    wallpaperBlur: getNum('wallpaper_blur', 10),
    wallpaperDim: getNum('wallpaper_dim', 35),
    themeMode: (get('theme_mode', 'light') as 'dark' | 'light' | 'auto'),
    dayStartHour: getNum('day_start_hour', 7),
    nightStartHour: getNum('night_start_hour', 22),
    nightDimPercent: getNum('night_dim_percent', 65),
    screensaverIdleSeconds: getNum('screensaver_idle_seconds', 300),
    screensaverSlideSeconds: getNum('screensaver_slide_seconds', 12),
    timeFormat: (get('time_format', '12h') as '12h' | '24h'),
    weatherLat: getNum('weather_lat', 29.7604),
    weatherLon: getNum('weather_lon', -95.3698),
    weatherCity: get('weather_city', 'Houston, TX'),
    weatherUnit: (get('weather_unit', 'fahrenheit') as 'fahrenheit' | 'celsius'),
    localMediaFolder: get('local_media_folder', ''),
    hasParentPin: Boolean(getRawSetting('parent_pin_hash')),
    aiProvider: (get('ai_provider', 'gemini') as HouseholdSettings['aiProvider']),
    ollamaUrl: get('ollama_url', 'http://127.0.0.1:11434'),
    ollamaModel: get('ollama_model', 'llama3.2'),
    geminiModel: get('gemini_model', 'gemini-3.5-flash-lite'),
    hasGeminiKey: Boolean(getDecryptedSetting('gemini_api_key')),
    openaiBaseUrl: get('openai_base_url', 'https://api.openai.com/v1'),
    openaiModel: get('openai_model', 'gpt-4o-mini'),
    hasOpenaiKey: Boolean(getDecryptedSetting('openai_api_key')),
    googleClientId: get('google_client_id', ''),
    hasGoogleSecret: Boolean(getDecryptedSetting('google_client_secret')),
    outlookClientId: get('outlook_client_id', ''),
    outlookTenantId: get('outlook_tenant_id', 'common'),
    hasOutlookSecret: Boolean(getDecryptedSetting('outlook_client_secret')),
    homeAssistantUrl: get('ha_url', ''),
    hasHomeAssistantToken: Boolean(getDecryptedSetting('ha_token')),
    homeAssistantPinnedEntities: pinnedEntities,
    imapHost: get('imap_host', ''),
    imapPort: getNum('imap_port', 993),
    imapUser: get('imap_user', ''),
    hasImapPass: Boolean(getDecryptedSetting('imap_pass')),
    imapEnabled: get('imap_enabled', 'false') === 'true',
    adsEnabled: get('ads_enabled', 'false') === 'true',
    adsterraKey: get('adsterra_key', ''),
    donationUrl: get('donation_url', 'https://donate.stripe.com/5kQ6oG9aF80P2y08cC1wY03'),
    donationLabel: get('donation_label', 'Support FamilyOS'),
    proCheckoutUrl: get('pro_checkout_url', 'https://buy.stripe.com/14AfZg2Mhbd11tW2Si1wY02'),
    proUnlocked: get('pro_unlocked', 'false') === 'true',
    proPlan: (get('pro_plan', 'free') as 'free' | 'plus_monthly' | 'lifetime'),
  };
}
