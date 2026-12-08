import { classifyAisle, parseIngredientLine } from '@family-os/shared';
import {
  getDb,
  getDecryptedSetting,
  getHouseholdSettings,
  newId,
  nowIso,
  setRawSetting,
} from '../db/database.js';
import { broadcast, broadcastInvalidate } from '../ws.js';
import { syncAllEnabledAccounts } from './calendar/providers.js';
import { callHomeAssistantService, fetchHomeAssistantEntities } from './homeassistant.js';
import { setDisplayBrightness } from './system.js';
import { getWeatherSummary } from './weather.js';

export interface AssistantAction {
  type:
    | 'create_event'
    | 'delete_event'
    | 'add_list_items'
    | 'create_list'
    | 'add_routine_step'
    | 'add_chore'
    | 'award_stars'
    | 'add_reward'
    | 'plan_meal'
    | 'add_sticky_note'
    | 'add_countdown'
    | 'add_profile'
    | 'update_appearance'
    | 'start_timer'
    | 'navigate'
    | 'set_screensaver'
    | 'sync_calendars'
    | 'ha_control'
    | 'announce_household'
    | 'control_device'
    | 'open_setup'
    | 'open_pairing';
  args: Record<string, unknown>;
}

export interface JulesCursorStep {
  targetSelector: string;
  label: string;
  actionKind: 'move' | 'click' | 'type';
}

export interface AssistantResponse {
  reply: string;
  executedActions: { type: string; summary: string; ok: boolean }[];
  clientDirectives: {
    navigate?: string;
    startTimer?: { title: string; icon: string; totalSeconds: number };
    screensaver?: boolean;
    openSetup?: boolean;
    openPairing?: boolean;
    cursorSteps?: JulesCursorStep[];
  };
}

function todayKey(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function findProfileByName(name?: string): { id: string; name: string } | null {
  const rows = getDb()
    .prepare('SELECT id, name FROM profiles ORDER BY sort_order ASC')
    .all() as { id: string; name: string }[];
  if (!rows.length) return null;
  if (!name?.trim()) return rows[0];
  const lower = name.trim().toLowerCase();
  return (
    rows.find((p) => p.name.toLowerCase() === lower) ||
    rows.find((p) => p.name.toLowerCase().includes(lower)) ||
    rows[0]
  );
}

async function executeAction(
  action: AssistantAction,
  clientDirectives: AssistantResponse['clientDirectives']
): Promise<{ type: string; summary: string; ok: boolean }> {
  const db = getDb();
  const a = action.args || {};

  try {
    switch (action.type) {
      case 'create_event': {
        const title = String(a.title || 'New Event').trim();
        const startAt = a.startAt ? new Date(String(a.startAt)) : new Date(Date.now() + 3600_000);
        const endAt = a.endAt
          ? new Date(String(a.endAt))
          : new Date(startAt.getTime() + 3600_000);
        const profileNames = Array.isArray(a.profileNames) ? a.profileNames.map(String) : [];
        const profileIds = profileNames
          .map((n) => findProfileByName(n)?.id)
          .filter((id): id is string => Boolean(id));
        const id = newId();
        db.prepare(
          `INSERT INTO events (id, account_id, uid, title, description, location, start_at, end_at, all_day, profile_ids_json, category, updated_at)
           VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'assistant', ?)`
        ).run(
          id,
          `${id}@family-os.local`,
          title,
          String(a.description || ''),
          String(a.location || ''),
          startAt.toISOString(),
          endAt.toISOString(),
          a.allDay ? 1 : 0,
          JSON.stringify(profileIds),
          nowIso()
        );
        broadcastInvalidate(['events']);
        return { type: action.type, summary: `Added event "${title}"`, ok: true };
      }

      case 'delete_event': {
        const query = String(a.title || '').trim();
        if (!query) return { type: action.type, summary: 'No event title provided', ok: false };
        const found = db
          .prepare('SELECT id, title FROM events WHERE LOWER(title) LIKE ? ORDER BY start_at ASC LIMIT 1')
          .get(`%${query.toLowerCase()}%`) as { id: string; title: string } | undefined;
        if (!found) return { type: action.type, summary: `Event "${query}" not found`, ok: false };
        db.prepare('DELETE FROM events WHERE id = ?').run(found.id);
        broadcastInvalidate(['events']);
        return { type: action.type, summary: `Deleted event "${found.title}"`, ok: true };
      }

      case 'add_list_items': {
        const listKind = String(a.listKind || 'grocery');
        const listName = String(a.listName || '').trim();
        const items = Array.isArray(a.items)
          ? a.items.map(String).filter(Boolean)
          : a.item
          ? [String(a.item)]
          : [];
        if (items.length === 0) return { type: action.type, summary: 'No items specified', ok: false };

        let list = listName
          ? (db
              .prepare('SELECT id, name, kind FROM lists WHERE LOWER(name) LIKE ? LIMIT 1')
              .get(`%${listName.toLowerCase()}%`) as { id: string; name: string; kind: string } | undefined)
          : undefined;
        if (!list) {
          list = db
            .prepare('SELECT id, name, kind FROM lists WHERE kind = ? ORDER BY created_at ASC LIMIT 1')
            .get(listKind) as { id: string; name: string; kind: string } | undefined;
        }
        if (!list) {
          list = db.prepare('SELECT id, name, kind FROM lists ORDER BY created_at ASC LIMIT 1').get() as
            | { id: string; name: string; kind: string }
            | undefined;
        }
        if (!list) return { type: action.type, summary: 'No list available', ok: false };

        for (const raw of items) {
          if (list.kind === 'grocery') {
            const parsed = parseIngredientLine(raw);
            db.prepare(
              `INSERT INTO list_items (id, list_id, text, quantity, unit, aisle, checked, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
            ).run(
              newId(),
              list.id,
              parsed.item || raw,
              parsed.quantity,
              parsed.unit,
              parsed.aisle || classifyAisle(raw),
              nowIso()
            );
          } else {
            db.prepare(
              `INSERT INTO list_items (id, list_id, text, quantity, unit, aisle, checked, created_at)
               VALUES (?, ?, ?, NULL, '', NULL, 0, ?)`
            ).run(newId(), list.id, raw, nowIso());
          }
        }
        broadcastInvalidate(['lists']);
        return {
          type: action.type,
          summary: `Added ${items.length} item(s) to ${list.name}`,
          ok: true,
        };
      }

      case 'create_list': {
        const name = String(a.name || '').trim();
        if (!name) return { type: action.type, summary: 'List name required', ok: false };
        db.prepare('INSERT INTO lists (id, name, kind, icon, color, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
          newId(),
          name,
          String(a.kind || 'custom'),
          'ms:list_alt',
          String(a.color || '#38bdf8'),
          nowIso()
        );
        broadcastInvalidate(['lists']);
        return { type: action.type, summary: `Created list "${name}"`, ok: true };
      }

      case 'add_routine_step': {
        const title = String(a.title || '').trim();
        const period = String(a.period || 'morning');
        const profile = findProfileByName(a.profileName ? String(a.profileName) : undefined);
        if (!title || !profile) return { type: action.type, summary: 'Missing title or profile', ok: false };

        let routine = db
          .prepare('SELECT id FROM routines WHERE profile_id = ? AND period = ? LIMIT 1')
          .get(profile.id, period) as { id: string } | undefined;
        if (!routine) {
          const rid = newId();
          db.prepare(
            'INSERT INTO routines (id, profile_id, title, period, active_days_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(rid, profile.id, `${period.charAt(0).toUpperCase() + period.slice(1)} Routine`, period, '[0,1,2,3,4,5,6]', nowIso());
          routine = { id: rid };
        }
        const timerSec = a.timerMinutes ? Math.round(Number(a.timerMinutes) * 60) : null;
        db.prepare(
          'INSERT INTO routine_steps (id, routine_id, title, icon, timer_seconds, star_value, sort_order) VALUES (?, ?, ?, ?, ?, ?, 0)'
        ).run(newId(), routine.id, title, String(a.icon || 'ms:task_alt'), timerSec, Number(a.stars ?? 5));
        broadcastInvalidate(['routines']);
        return { type: action.type, summary: `Added "${title}" to ${profile.name}'s ${period} routine`, ok: true };
      }

      case 'add_chore': {
        const title = String(a.title || '').trim();
        const profile = findProfileByName(a.profileName ? String(a.profileName) : undefined);
        if (!title) return { type: action.type, summary: 'Chore title required', ok: false };
        db.prepare(
          `INSERT INTO chores (id, title, description, icon, frequency, days_of_week_json, assigned_profile_ids_json, current_rotation_index, star_value, requires_approval, created_at)
           VALUES (?, ?, '', ?, ?, '[0,1,2,3,4,5,6]', ?, 0, ?, ?, ?)`
        ).run(
          newId(),
          title,
          String(a.icon || 'ms:cleaning_services'),
          String(a.frequency || 'daily'),
          JSON.stringify(profile ? [profile.id] : []),
          Number(a.stars ?? 5),
          a.requiresApproval ? 1 : 0,
          nowIso()
        );
        broadcastInvalidate(['chores']);
        return { type: action.type, summary: `Added chore "${title}"${profile ? ` for ${profile.name}` : ''}`, ok: true };
      }

      case 'award_stars': {
        const profile = findProfileByName(a.profileName ? String(a.profileName) : undefined);
        const delta = Number(a.delta ?? a.stars ?? 5);
        const reason = String(a.reason || 'Assistant star award');
        if (!profile || !Number.isFinite(delta) || delta === 0) {
          return { type: action.type, summary: 'Profile and star amount required', ok: false };
        }
        db.prepare('UPDATE profiles SET star_balance = MAX(0, star_balance + ?) WHERE id = ?').run(delta, profile.id);
        db.prepare(
          'INSERT INTO star_ledger (id, profile_id, delta, reason, source_type, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(newId(), profile.id, delta, reason, 'manual', nowIso());
        broadcastInvalidate(['profiles', 'stars']);
        return {
          type: action.type,
          summary: `${delta > 0 ? 'Awarded' : 'Deducted'} ${Math.abs(delta)} stars ${delta > 0 ? 'to' : 'from'} ${profile.name}`,
          ok: true,
        };
      }

      case 'add_reward': {
        const title = String(a.title || '').trim();
        if (!title) return { type: action.type, summary: 'Reward title required', ok: false };
        db.prepare(
          'INSERT INTO rewards (id, title, description, icon, star_cost, requires_approval, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
        ).run(newId(), title, '', String(a.icon || 'ms:redeem'), Math.max(1, Number(a.starCost ?? 15)), nowIso());
        broadcastInvalidate(['rewards']);
        return { type: action.type, summary: `Added reward "${title}"`, ok: true };
      }

      case 'plan_meal': {
        const title = String(a.title || '').trim();
        const dateKey = String(a.dateKey || todayKey(0));
        const slot = String(a.slot || 'dinner');
        if (!title) return { type: action.type, summary: 'Meal name required', ok: false };
        db.prepare(
          `INSERT INTO meal_plans (id, date_key, slot, custom_title, notes, servings)
           VALUES (?, ?, ?, ?, '', 4)
           ON CONFLICT(date_key, slot) DO UPDATE SET custom_title = excluded.custom_title`
        ).run(newId(), dateKey, slot, title);
        broadcastInvalidate(['meals']);
        return { type: action.type, summary: `Planned "${title}" for ${slot} (${dateKey})`, ok: true };
      }

      case 'add_sticky_note': {
        const content = String(a.content || '').trim();
        if (!content) return { type: action.type, summary: 'Note text required', ok: false };
        db.prepare(
          'INSERT INTO sticky_notes (id, content, color, pinned, updated_at) VALUES (?, ?, ?, 1, ?)'
        ).run(newId(), content, String(a.color || '#fbbf24'), nowIso());
        broadcastInvalidate(['notes']);
        return { type: action.type, summary: 'Pinned sticky note', ok: true };
      }

      case 'add_countdown': {
        const title = String(a.title || '').trim();
        const targetDate = String(a.targetDate || todayKey(30));
        if (!title) return { type: action.type, summary: 'Countdown title required', ok: false };
        db.prepare(
          'INSERT INTO countdowns (id, title, target_date, icon, is_annual_birthday, color) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(newId(), title, targetDate, 'ms:celebration', a.isAnnualBirthday ? 1 : 0, '#a78bfa');
        broadcastInvalidate(['countdowns']);
        return { type: action.type, summary: `Added countdown "${title}" (${targetDate})`, ok: true };
      }

      case 'add_profile': {
        const name = String(a.name || '').trim();
        if (!name) return { type: action.type, summary: 'Member name required', ok: false };
        const palette = ['#fb7185', '#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#fb923c'];
        const count = (db.prepare('SELECT COUNT(*) as c FROM profiles').get() as { c: number }).c;
        db.prepare(
          'INSERT INTO profiles (id, name, role, color, avatar, star_balance, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)'
        ).run(
          newId(),
          name,
          String(a.role || 'member'),
          String(a.color || palette[count % palette.length]),
          String(a.avatar || 'ms:face'),
          count,
          nowIso()
        );
        broadcastInvalidate(['profiles']);
        return { type: action.type, summary: `Added family member "${name}"`, ok: true };
      }

      case 'update_appearance': {
        const changes: string[] = [];
        if (a.themeMode) {
          setRawSetting('theme_mode', String(a.themeMode));
          changes.push(`theme → ${a.themeMode}`);
        }
        if (a.colorSeed) {
          setRawSetting('color_seed', String(a.colorSeed));
          changes.push(`palette → ${a.colorSeed}`);
        }
        if (a.customPrimaryHex) {
          setRawSetting('color_seed', 'custom');
          setRawSetting('custom_primary_hex', String(a.customPrimaryHex));
          changes.push(`accent → ${a.customPrimaryHex}`);
        }
        if (a.wallpaperType) {
          setRawSetting('wallpaper_type', String(a.wallpaperType));
          if (a.wallpaperValue !== undefined) setRawSetting('wallpaper_value', String(a.wallpaperValue));
          changes.push(`wallpaper updated`);
        }
        if (a.brightnessPercent !== undefined) {
          await setDisplayBrightness(Number(a.brightnessPercent));
          changes.push(`brightness → ${a.brightnessPercent}%`);
        }
        broadcastInvalidate(['settings', 'system']);
        return { type: action.type, summary: changes.join(', ') || 'Updated appearance', ok: true };
      }

      case 'start_timer': {
        const mins = Number(a.minutes ?? 5);
        const seconds = Math.max(10, Math.round(Number(a.seconds ?? mins * 60)));
        const title = String(a.title || `${Math.round(seconds / 60)}m Timer`);
        clientDirectives.startTimer = { title, icon: 'ms:timer', totalSeconds: seconds };
        return { type: action.type, summary: `Started timer "${title}"`, ok: true };
      }

      case 'navigate': {
        const tab = String(a.tab || 'hub');
        clientDirectives.navigate = tab;
        return { type: action.type, summary: `Opened ${tab}`, ok: true };
      }

      case 'set_screensaver': {
        const active = a.active !== false;
        clientDirectives.screensaver = active;
        broadcast({ type: 'screensaver', active });
        return { type: action.type, summary: active ? 'Entered Ambient Sleep Mode' : 'Woke display', ok: true };
      }

      case 'sync_calendars': {
        await syncAllEnabledAccounts();
        return { type: action.type, summary: 'Synced all connected calendars', ok: true };
      }

      case 'ha_control': {
        const query = String(a.entityName || a.entityId || '').toLowerCase();
        const turnOn = a.state !== 'off';
        const entities = await fetchHomeAssistantEntities();
        const match = entities.find(
          (e) => e.entityId.toLowerCase() === query || e.friendlyName.toLowerCase().includes(query)
        );
        if (!match) return { type: action.type, summary: `Device "${query}" not found`, ok: false };
        await callHomeAssistantService({
          domain: match.domain,
          service: turnOn ? 'turn_on' : 'turn_off',
          entityId: match.entityId,
        });
        broadcastInvalidate(['ha']);
        return {
          type: action.type,
          summary: `Turned ${turnOn ? 'on' : 'off'} ${match.friendlyName}`,
          ok: true,
        };
      }

      case 'announce_household': {
        const message = String(a.message || '').trim();
        if (!message) return { type: action.type, summary: 'No announcement message', ok: false };
        const sender = String(a.sender || 'Jules').trim() || 'Jules';
        broadcast({
          type: 'announcement',
          id: newId(),
          message,
          sender,
          createdAt: nowIso(),
        });
        return { type: action.type, summary: `Broadcasted: "${message}"`, ok: true };
      }

      case 'control_device': {
        const deviceName = String(a.deviceName || '').trim().toLowerCase();
        const cmd = String(a.command || 'wake');
        let targetDeviceId = '*';
        let targetLabel = 'All household devices';
        if (deviceName && deviceName !== 'all' && deviceName !== 'everyone') {
          const rows = db.prepare('SELECT id, name, room FROM devices').all() as {
            id: string;
            name: string;
            room: string;
          }[];
          const found = rows.find(
            (d) =>
              d.name.toLowerCase().includes(deviceName) ||
              d.room.toLowerCase().includes(deviceName)
          );
          if (found) {
            targetDeviceId = found.id;
            targetLabel = found.name;
          }
        }
        const command =
          cmd === 'sleep'
            ? ({ kind: 'screensaver', active: true } as const)
            : cmd === 'navigate'
            ? ({ kind: 'navigate', tab: String(a.tab || 'hub') } as const)
            : ({ kind: 'wake' } as const);
        broadcast({ type: 'device_command', targetDeviceId, command });
        return {
          type: action.type,
          summary: `Sent ${cmd} command to ${targetLabel}`,
          ok: true,
        };
      }

      case 'open_setup': {
        clientDirectives.openSetup = true;
        return { type: action.type, summary: 'Opened Wi-Fi & Appliance Setup', ok: true };
      }

      case 'open_pairing': {
        clientDirectives.openPairing = true;
        return { type: action.type, summary: 'Opened Phone & Device Pairing', ok: true };
      }

      default:
        return { type: action.type, summary: `Unknown action ${action.type}`, ok: false };
    }
  } catch (err) {
    return {
      type: action.type,
      summary: err instanceof Error ? err.message : String(err),
      ok: false,
    };
  }
}

function buildSystemContextPrompt(): string {
  const db = getDb();
  const s = getHouseholdSettings();
  const profiles = db.prepare('SELECT name, role, star_balance FROM profiles').all() as {
    name: string;
    role: string;
    star_balance: number;
  }[];
  const lists = db.prepare('SELECT name, kind FROM lists').all() as { name: string; kind: string }[];
  const todayStart = `${todayKey(0)}T00:00:00.000Z`;
  const nextWeek = `${todayKey(7)}T23:59:59.000Z`;
  const upcoming = db
    .prepare('SELECT title, start_at, location FROM events WHERE start_at >= ? AND start_at <= ? ORDER BY start_at ASC LIMIT 12')
    .all(todayStart, nextWeek) as { title: string; start_at: string; location: string }[];

  return `You are Jules, an enterprise-grade AI household operating system assistant built directly into FamilyOS.
Current local timestamp: ${new Date().toString()} (Today: ${todayKey(0)}, Tomorrow: ${todayKey(1)}).
Household: ${s.householdName} | Theme: ${s.themeMode} | Palette: ${s.colorSeed} | Wallpaper: ${s.wallpaperType}:${s.wallpaperValue}
Family members: ${profiles.map((p) => `${p.name} (${p.role}, ${p.star_balance} stars)`).join(', ')}
Lists: ${lists.map((l) => `${l.name} (${l.kind})`).join(', ')}
Upcoming 7 days events: ${upcoming.map((e) => `${e.title} @ ${e.start_at}`).join(' | ') || 'None'}

You can control EVERYTHING in the OS by returning a JSON object ONLY:
{
  "reply": "Short, warm, natural response as Jules confirming what you did or answering the question",
  "actions": [
    { "type": "<action_type>", "args": { ... } }
  ]
}

Available action types & args:
- create_event: { title, startAt (ISO), endAt (ISO), allDay?, location?, profileNames?: string[] }
- delete_event: { title }
- add_list_items: { listKind?: "grocery"|"todo", listName?: string, items: string[] }
- create_list: { name, kind?: "custom"|"packing"|"todo" }
- add_routine_step: { title, profileName?, period?: "morning"|"afternoon"|"evening"|"bedtime", stars?: number, timerMinutes?: number }
- add_chore: { title, profileName?, stars?: number, frequency?: "daily"|"weekdays"|"weekly"|"rotating" }
- award_stars: { profileName, delta: number, reason?: string }
- add_reward: { title, starCost: number }
- plan_meal: { title, dateKey (YYYY-MM-DD), slot: "breakfast"|"lunch"|"dinner"|"snack" }
- add_sticky_note: { content, color? }
- add_countdown: { title, targetDate (YYYY-MM-DD), isAnnualBirthday?: boolean }
- add_profile: { name, role?: "parent"|"child"|"member" }
- update_appearance: { themeMode?: "dark"|"light"|"auto", colorSeed?: "blue"|"sage"|"violet"|"terracotta", customPrimaryHex?: "#rrggbb", wallpaperType?: "none"|"preset", wallpaperValue?: "aurora-obsidian"|"midnight-ocean"|"desert-dusk"|"emerald-mist"|"sunset-glow"|"deep-slate", brightnessPercent?: number }
- start_timer: { title, minutes }
- navigate: { tab: "hub"|"calendar"|"tasks"|"lists"|"rewards"|"meals"|"recipes"|"photos"|"devices"|"sidekick"|"settings" }
- set_screensaver: { active: boolean }
- sync_calendars: {}
- ha_control: { entityName, state: "on"|"off" }
- announce_household: { message, sender?: string }
- control_device: { deviceName?: string, command: "wake"|"sleep"|"navigate", tab?: string }
- open_setup: {}
- open_pairing: {}

If the user is just asking a question, return "actions": [] and answer helpfully in "reply".
Be proactive and decisive: if the user asks to add something (e.g. "add a bunch of beans"), execute add_list_items immediately with a sensible value instead of asking clarifying questions unless truly ambiguous.`;
}

function parseAssistantJsonOrText(raw: string): { reply: string; actions: AssistantAction[] } | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;

  const extractReply = (obj: Record<string, unknown>): string | null => {
    for (const key of ['reply', 'message', 'response', 'text', 'answer']) {
      if (typeof obj[key] === 'string' && obj[key].trim()) {
        return obj[key].trim();
      }
    }
    return null;
  };

  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const reply = extractReply(parsed);
    if (reply) {
      return {
        reply,
        actions: Array.isArray(parsed.actions) ? (parsed.actions as AssistantAction[]) : [],
      };
    }
  } catch {
    // Try extracting embedded JSON object
  }

  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as Record<string, unknown>;
      const reply = extractReply(parsed);
      if (reply) {
        return {
          reply,
          actions: Array.isArray(parsed.actions) ? (parsed.actions as AssistantAction[]) : [],
        };
      }
    } catch {
      // Fall through to plain text reply
    }
  }

  // If the cloud LLM answered naturally in plain text, return it directly
  return { reply: cleaned, actions: [] };
}

export type ChatHistoryTurn = { role: 'user' | 'assistant'; text: string };

async function planWithLlm(
  prompt: string,
  history: ChatHistoryTurn[] = []
): Promise<{ reply: string; actions: AssistantAction[] } | null> {
  const s = getHouseholdSettings();
  const sysPrompt = buildSystemContextPrompt();

  try {
    if (s.aiProvider === 'gemini' || !s.aiProvider) {
      const apiKey = getDecryptedSetting('gemini_api_key');
      if (apiKey) {
        const historyBlock =
          history.length > 0
            ? `\n\nRecent conversation:\n${history
                .slice(-8)
                .map((h) => `${h.role === 'user' ? 'User' : 'Jules'}: ${h.text}`)
                .join('\n')}`
            : '';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          s.geminiModel || 'gemini-3.5-flash-lite'
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${sysPrompt}${historyBlock}\n\nUser request: ${prompt}` }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
          }),
          signal: AbortSignal.timeout(30_000),
        });
        if (res.ok) {
          const body = (await res.json()) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
          };
          const txt = body.candidates?.[0]?.content?.parts?.[0]?.text;
          if (txt) return parseAssistantJsonOrText(txt);
        }
      }
    }

    if (s.aiProvider === 'openai') {
      const apiKey = getDecryptedSetting('openai_api_key');
      if (apiKey) {
        const base = (s.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
        const res = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: s.openaiModel || 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: sysPrompt },
              { role: 'user', content: prompt },
            ],
          }),
          signal: AbortSignal.timeout(30_000),
        });
        if (res.ok) {
          const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
          const txt = body.choices?.[0]?.message?.content;
          if (txt) return JSON.parse(txt);
        }
      }
    }

    if (s.aiProvider === 'ollama') {
      const base = (s.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
      const res = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: s.ollamaModel || 'llama3.2',
          stream: false,
          format: 'json',
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(35_000),
      });
      if (res.ok) {
        const body = (await res.json()) as { message?: { content?: string } };
        if (body.message?.content) return JSON.parse(body.message.content);
      }
    }
  } catch {
    // Fall back seamlessly to local deterministic OS intent engine
  }
  return null;
}

async function planDeterministicFallback(
  prompt: string,
  history: ChatHistoryTurn[] = []
): Promise<{ reply: string; actions: AssistantAction[] }> {
  const lower = prompt.toLowerCase().trim();
  const actions: AssistantAction[] = [];

  // 0. Context-aware follow-up (e.g. user said "add a bunch of beans", Jules asked how many, user replied "1")
  if (/^(\d+|yes|yeah|yep|ok|sure|one|two|three)$/i.test(lower) && history.length > 0) {
    const lastUser = [...history].reverse().find((h) => h.role === 'user')?.text || '';
    const lastAssistant = [...history].reverse().find((h) => h.role === 'assistant')?.text || '';
    const prevAddMatch = lastUser.match(/add\s+(?:a\s+bunch\s+of\s+|some\s+)?(.+?)(?:\s+to\s+|$)/i);
    if (prevAddMatch && /grocery|list|how many|add/i.test(lastAssistant)) {
      const itemBase = prevAddMatch[1].trim();
      const qty = /^\d+$/.test(lower) ? `${lower} ` : '';
      const finalItem = `${qty}${itemBase}`.trim();
      actions.push({ type: 'add_list_items', args: { listKind: 'grocery', items: [finalItem] } });
      return { reply: `Got it — added ${finalItem} to your Grocery List.`, actions };
    }
  }

  // 1. Timer commands ("start a 10 minute timer for homework")
  const timerMatch = lower.match(/(?:start|set)\s+(?:a\s+)?(\d+)\s*(?:min|minute|minutes|m)\s*(?:timer)?(?:\s+for\s+(.+))?/i);
  if (timerMatch) {
    const mins = parseInt(timerMatch[1], 10);
    const label = timerMatch[2]?.trim() || `${mins} Minute Timer`;
    actions.push({ type: 'start_timer', args: { minutes: mins, title: label } });
    return { reply: `Starting a ${mins}-minute timer for ${label}.`, actions };
  }

  // 2. Sleep / Wake
  if (/\b(sleep|screensaver|ambient mode|turn off screen)\b/.test(lower)) {
    actions.push({ type: 'set_screensaver', args: { active: true } });
    return { reply: 'Entering ambient sleep mode.', actions };
  }

  // 3. Theme, Color, Wallpaper, Brightness
  if (/\b(light mode|day mode|daylight)\b/.test(lower)) {
    actions.push({ type: 'update_appearance', args: { themeMode: 'light' } });
    return { reply: 'Switched display to Light mode.', actions };
  }
  if (/\b(dark mode|night mode)\b/.test(lower)) {
    actions.push({ type: 'update_appearance', args: { themeMode: 'dark' } });
    return { reply: 'Switched display to Dark mode.', actions };
  }
  const hexMatch = prompt.match(/#[0-9a-fA-F]{6}\b/);
  if (hexMatch) {
    actions.push({ type: 'update_appearance', args: { customPrimaryHex: hexMatch[0] } });
    return { reply: `Applied custom accent color ${hexMatch[0]}.`, actions };
  }
  const seedMatch = lower.match(/\b(blue|sage|violet|purple|terracotta|orange)\b/);
  if (/\b(theme|color|accent|palette)\b/.test(lower) && seedMatch) {
    const map: Record<string, string> = {
      blue: 'blue',
      sage: 'sage',
      violet: 'violet',
      purple: 'violet',
      terracotta: 'terracotta',
      orange: 'terracotta',
    };
    actions.push({ type: 'update_appearance', args: { colorSeed: map[seedMatch[1]] } });
    return { reply: `Updated your accent palette to ${seedMatch[1]}.`, actions };
  }
  if (/\bwallpaper\b/.test(lower)) {
    const presetMap: [RegExp, string][] = [
      [/aurora/, 'aurora-obsidian'],
      [/ocean|blue|midnight/, 'midnight-ocean'],
      [/desert|warm|dusk/, 'desert-dusk'],
      [/emerald|forest|green/, 'emerald-mist'],
      [/sunset|glow|pink/, 'sunset-glow'],
      [/none|clear|remove|off/, ''],
    ];
    for (const [re, val] of presetMap) {
      if (re.test(lower)) {
        actions.push({
          type: 'update_appearance',
          args: { wallpaperType: val ? 'preset' : 'none', wallpaperValue: val },
        });
        return { reply: val ? `Applied ${val.replace('-', ' ')} wallpaper.` : 'Cleared wallpaper.', actions };
      }
    }
  }
  const brightMatch = lower.match(/brightness\s+(?:to\s+)?(\d{1,3})/);
  if (brightMatch) {
    actions.push({ type: 'update_appearance', args: { brightnessPercent: Number(brightMatch[1]) } });
    return { reply: `Set display brightness to ${brightMatch[1]}%.`, actions };
  }

  // 4. Navigation
  const navMatch = lower.match(/(?:open|go to|show|switch to)\s+(?:the\s+)?(hub|home|calendar|tasks|chores|lists|groceries|rewards|meals|recipes|photos|sidekick|settings)/);
  if (navMatch) {
    const tabMap: Record<string, string> = {
      hub: 'hub',
      home: 'hub',
      calendar: 'calendar',
      tasks: 'tasks',
      chores: 'tasks',
      lists: 'lists',
      groceries: 'lists',
      rewards: 'rewards',
      meals: 'meals',
      recipes: 'recipes',
      photos: 'photos',
      sidekick: 'sidekick',
      settings: 'settings',
    };
    const target = tabMap[navMatch[1]] || 'hub';
    actions.push({ type: 'navigate', args: { tab: target } });
    return { reply: `Opening ${target}.`, actions };
  }

  // 5. Grocery / To-Do List additions
  const listMatch = prompt.match(/add\s+(.+?)\s+to\s+(?:the\s+)?(grocery|groceries|shopping|to-?do|[\w\s]+?)(?:\s+list)?$/i);
  if (listMatch) {
    const rawItems = listMatch[1]
      .split(/,|\band\b/i)
      .map((s) => s.trim())
      .filter(Boolean);
    const target = listMatch[2].toLowerCase();
    const isGrocery = /grocer|shop/.test(target);
    const isTodo = /to-?do/.test(target);
    actions.push({
      type: 'add_list_items',
      args: {
        listKind: isGrocery ? 'grocery' : isTodo ? 'todo' : 'custom',
        listName: isGrocery || isTodo ? '' : listMatch[2].trim(),
        items: rawItems,
      },
    });
    return { reply: `Added ${rawItems.join(', ')} to your ${listMatch[2]} list.`, actions };
  }

  // 6. Award Stars ("give Feras 10 stars for ...")
  const starMatch = prompt.match(/(?:give|award)\s+([a-zA-Z]+)\s+(\d+)\s+stars?(?:\s+for\s+(.+))?/i);
  if (starMatch) {
    actions.push({
      type: 'award_stars',
      args: {
        profileName: starMatch[1],
        delta: Number(starMatch[2]),
        reason: starMatch[3] || 'Great job!',
      },
    });
    return { reply: `Awarded ${starMatch[2]} stars to ${starMatch[1]}!`, actions };
  }

  // 7. Plan Meal ("plan tacos for dinner tonight/tomorrow")
  const mealMatch = prompt.match(/(?:plan|set)\s+(.+?)\s+for\s+(breakfast|lunch|dinner|snack)(?:\s+(today|tonight|tomorrow))?/i);
  if (mealMatch) {
    const offset = mealMatch[3]?.toLowerCase() === 'tomorrow' ? 1 : 0;
    actions.push({
      type: 'plan_meal',
      args: { title: mealMatch[1].trim(), slot: mealMatch[2].toLowerCase(), dateKey: todayKey(offset) },
    });
    return { reply: `Planned ${mealMatch[1].trim()} for ${mealMatch[2].toLowerCase()}.`, actions };
  }

  // 8. Sticky Note ("note: ..." or "add a sticky note ...")
  const noteMatch = prompt.match(/(?:add\s+(?:a\s+)?sticky\s+note|pin\s+(?:a\s+)?note|note)\s*[:\-]?\s*(.+)/i);
  if (noteMatch) {
    actions.push({ type: 'add_sticky_note', args: { content: noteMatch[1].trim() } });
    return { reply: 'Pinned your note to the family board.', actions };
  }

  // 9. Add Family Member ("add family member Sarah")
  const memberMatch = prompt.match(/(?:add|create)\s+(?:a\s+)?(?:family\s+)?(?:member|profile)\s+(?:named\s+)?([a-zA-Z]+)/i);
  if (memberMatch) {
    actions.push({ type: 'add_profile', args: { name: memberMatch[1] } });
    return { reply: `Created a profile for ${memberMatch[1]}.`, actions };
  }

  // 10. Add Chore / Routine
  const choreMatch = prompt.match(/(?:add|create)\s+(?:a\s+)?chore\s+(.+?)(?:\s+for\s+([a-zA-Z]+))?$/i);
  if (choreMatch) {
    actions.push({
      type: 'add_chore',
      args: { title: choreMatch[1].trim(), profileName: choreMatch[2] },
    });
    return { reply: `Added chore "${choreMatch[1].trim()}".`, actions };
  }

  // 11. Calendar Event ("add/schedule <title> tomorrow at 4pm")
  const evMatch = prompt.match(
    /(?:add|schedule|create)\s+(?:an?\s+event\s+)?(.+?)\s+(today|tomorrow)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s+for\s+([a-zA-Z]+))?/i
  );
  if (evMatch) {
    const offset = evMatch[2].toLowerCase() === 'tomorrow' ? 1 : 0;
    let hr = parseInt(evMatch[3], 10);
    const min = evMatch[4] ? parseInt(evMatch[4], 10) : 0;
    const ampm = evMatch[5]?.toLowerCase();
    if (ampm === 'pm' && hr < 12) hr += 12;
    if (ampm === 'am' && hr === 12) hr = 0;
    const d = new Date();
    d.setDate(d.getDate() + offset);
    d.setHours(hr, min, 0, 0);
    const end = new Date(d.getTime() + 3600_000);
    actions.push({
      type: 'create_event',
      args: {
        title: evMatch[1].trim(),
        startAt: d.toISOString(),
        endAt: end.toISOString(),
        profileNames: evMatch[6] ? [evMatch[6]] : [],
      },
    });
    return { reply: `Scheduled "${evMatch[1].trim()}" for ${evMatch[2]} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`, actions };
  }

  // 12. Weather Query
  if (/\bweather|temperature|forecast|rain\b/.test(lower)) {
    try {
      const w = await getWeatherSummary();
      return {
        reply: `It's currently ${w.temperature}° and ${w.conditionLabel.toLowerCase()} in ${w.locationName}, with a high of ${w.high}° and low of ${w.low}°.`,
        actions: [],
      };
    } catch {
      return { reply: 'I could not reach the weather service right now.', actions: [] };
    }
  }

  // 13. Today's Schedule Query
  if (/\b(schedule|events|what.*today|calendar)\b/.test(lower)) {
    const rows = getDb()
      .prepare('SELECT title, start_at FROM events WHERE start_at >= ? AND start_at <= ? ORDER BY start_at ASC')
      .all(`${todayKey(0)}T00:00:00.000Z`, `${todayKey(0)}T23:59:59.999Z`) as {
      title: string;
      start_at: string;
    }[];
    if (rows.length === 0) {
      return { reply: 'Your schedule is completely clear for today.', actions: [] };
    }
    const list = rows
      .map(
        (r) =>
          `${r.title} at ${new Date(r.start_at).toLocaleTimeString([], {
            hour: 'numeric',
            minute: '2-digit',
          })}`
      )
      .join(', ');
    return { reply: `Today you have: ${list}.`, actions: [] };
  }

  // 14. Sync Calendars
  if (/\bsync\b/.test(lower)) {
    actions.push({ type: 'sync_calendars', args: {} });
    return { reply: 'Syncing all connected calendars now.', actions };
  }

  // 15. Household Broadcast / Announcement
  const announceMatch = prompt.match(/^(?:announce|broadcast|tell everyone|intercom)\s+(.+)$/i);
  if (announceMatch) {
    const message = announceMatch[1].trim();
    actions.push({ type: 'announce_household', args: { message, sender: 'Jules' } });
    return { reply: `Broadcasting "${message}" to all connected family screens.`, actions };
  }

  // 16. Phone Pairing / Wi-Fi / Setup / Devices
  if (/\b(pair|connect)\b.*\b(phone|device|tablet|mobile)\b|\bqr\b/.test(lower)) {
    actions.push({ type: 'open_pairing', args: {} });
    return { reply: 'Opening phone & device pairing with a live 6-digit code and QR.', actions };
  }
  if (/\b(wifi|wi-fi|setup|wizard|onboard)\b/.test(lower)) {
    actions.push({ type: 'open_setup', args: {} });
    return { reply: 'Opening the Wi-Fi & Household Setup Guide.', actions };
  }
  if (/\b(devices|mesh|displays)\b/.test(lower)) {
    actions.push({ type: 'navigate', args: { tab: 'devices' } });
    return { reply: 'Opening the Interconnected Devices Hub.', actions };
  }

  // 17. Greetings & Conversational Queries (backed by live household state)
  if (/^(hi|hello|hey|yo|sup|good morning|good afternoon|good evening)\b/.test(lower)) {
    const db = getDb();
    const s = getHouseholdSettings();
    const evCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM events WHERE start_at >= ? AND start_at <= ?')
        .get(`${todayKey(0)}T00:00:00.000Z`, `${todayKey(0)}T23:59:59.999Z`) as { c: number }
    ).c;
    const hr = new Date().getHours();
    const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    return {
      reply: `${greet}! I'm Jules for ${s.householdName}. You have ${evCount} event${evCount === 1 ? '' : 's'} on today's schedule. What would you like me to do?`,
      actions: [],
    };
  }

  if (/\b(what can (you|u) do|who are you|help|commands)\b/.test(lower)) {
    return {
      reply:
        'I can run anything in FamilyOS: schedule events, manage groceries & to-dos, assign chores & award stars, plan meals, broadcast announcements to every room, pair phones, start timers, switch themes/wallpapers, and navigate any screen.',
      actions: [],
    };
  }

  if (/\b(stars?|leaderboard|points)\b/.test(lower)) {
    const rows = getDb()
      .prepare('SELECT name, star_balance FROM profiles ORDER BY star_balance DESC')
      .all() as { name: string; star_balance: number }[];
    const summary = rows.map((r) => `${r.name}: ${r.star_balance} stars`).join(', ');
    return { reply: `Current star balances — ${summary}.`, actions: [] };
  }

  if (/\b(grocery|groceries|shopping list)\b/.test(lower)) {
    const items = getDb()
      .prepare(
        `SELECT li.text FROM list_items li
         JOIN lists l ON l.id = li.list_id
         WHERE l.kind = 'grocery' AND li.checked = 0
         ORDER BY li.created_at DESC LIMIT 12`
      )
      .all() as { text: string }[];
    if (items.length === 0) {
      return { reply: 'Your grocery list is currently empty.', actions: [] };
    }
    return {
      reply: `On your grocery list: ${items.map((i) => i.text).join(', ')}.`,
      actions: [],
    };
  }

  if (/\b(dinner|lunch|breakfast|meal)\b/.test(lower)) {
    const meals = getDb()
      .prepare('SELECT slot, title FROM meal_plans WHERE date_key = ?')
      .all(todayKey(0)) as { slot: string; title: string }[];
    if (meals.length === 0) {
      return { reply: 'Nothing is planned on the meal board for today yet.', actions: [] };
    }
    return {
      reply: `Today's meals: ${meals.map((m) => `${m.slot}: ${m.title}`).join(', ')}.`,
      actions: [],
    };
  }

  if (prompt.trim().length <= 3) {
    return {
      reply: 'Need something? Try "what\'s on my schedule today?", "add milk to grocery list", or "announce dinner is ready".',
      actions: [],
    };
  }

  return {
    reply:
      'I heard you! Try asking me to add an event, check today\'s schedule, add groceries, award stars, broadcast an announcement, or open any screen.',
    actions: [],
  };
}

function cursorStepForAction(action: AssistantAction, summary: string): JulesCursorStep | null {
  const a = action.args || {};
  switch (action.type) {
    case 'navigate':
      return {
        targetSelector: `[data-jules-target="nav-${String(a.tab || 'hub')}"]`,
        label: summary,
        actionKind: 'click',
      };
    case 'create_event':
    case 'delete_event':
      return {
        targetSelector: '[data-jules-target="nav-calendar"]',
        label: summary,
        actionKind: 'click',
      };
    case 'add_list_items':
    case 'create_list':
      return {
        targetSelector: '[data-jules-target="nav-lists"]',
        label: summary,
        actionKind: 'click',
      };
    case 'add_routine_step':
    case 'add_chore':
      return {
        targetSelector: '[data-jules-target="nav-tasks"]',
        label: summary,
        actionKind: 'click',
      };
    case 'award_stars':
    case 'add_reward':
      return {
        targetSelector: '[data-jules-target="nav-rewards"]',
        label: summary,
        actionKind: 'click',
      };
    case 'plan_meal':
      return {
        targetSelector: '[data-jules-target="nav-meals"]',
        label: summary,
        actionKind: 'click',
      };
    case 'start_timer':
      return {
        targetSelector: '[data-jules-target="dock-timer"]',
        label: summary,
        actionKind: 'click',
      };
    case 'set_screensaver':
      return {
        targetSelector: '[data-jules-target="nav-sleep"]',
        label: summary,
        actionKind: 'click',
      };
    case 'update_appearance':
    case 'add_profile':
    case 'sync_calendars':
      return {
        targetSelector: '[data-jules-target="nav-settings"]',
        label: summary,
        actionKind: 'click',
      };
    case 'announce_household':
    case 'control_device':
      return {
        targetSelector: '[data-jules-target="nav-devices"]',
        label: summary,
        actionKind: 'click',
      };
    case 'open_setup':
      return {
        targetSelector: '[data-jules-target="topbar-setup"]',
        label: summary,
        actionKind: 'click',
      };
    case 'open_pairing':
      return {
        targetSelector: '[data-jules-target="dock-qr"]',
        label: summary,
        actionKind: 'click',
      };
    default:
      return null;
  }
}

export async function runOsAssistantCommand(
  prompt: string,
  history: ChatHistoryTurn[] = []
): Promise<AssistantResponse> {
  const llmPlan = await planWithLlm(prompt, history);
  const plan = llmPlan || (await planDeterministicFallback(prompt, history));

  const clientDirectives: AssistantResponse['clientDirectives'] = { cursorSteps: [] };
  const executedActions: AssistantResponse['executedActions'] = [];

  for (const act of plan.actions || []) {
    const result = await executeAction(act, clientDirectives);
    executedActions.push(result);
    if (result.ok) {
      const step = cursorStepForAction(act, result.summary);
      if (step) {
        clientDirectives.cursorSteps?.push(step);
      }
    }
  }

  return {
    reply: plan.reply || 'Done.',
    executedActions,
    clientDirectives,
  };
}
