import fs from 'node:fs';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import {
  expandEventsForRange,
  type CalendarEvent,
  type MagicImportExtraction,
  type ScheduleConflict,
} from '@family-os/shared';
import {
  getDb,
  getDecryptedSetting,
  getHouseholdSettings,
  newId,
  nowIso,
} from '../db/database.js';
import { broadcastInvalidate } from '../ws.js';
import { getAnyOutlookGraphToken } from './calendar/providers.js';
import { extractWithAttachments, isAllowedIntakeSender, type IntakeAttachment } from './intake.js';

const EXTRACTION_SYSTEM_PROMPT = `You are FamilyOS Sidekick, a precise household assistant.
Given text or an image (flyer, school newsletter, sports schedule, receipt, or brain dump), extract structured items.
Respond ONLY with valid JSON matching this exact shape:
{
  "summary": "Brief 1-sentence summary of what was found",
  "events": [
    {
      "title": "Event title",
      "startAt": "ISO-8601 timestamp e.g. 2026-11-28T16:30:00.000Z",
      "endAt": "ISO-8601 timestamp e.g. 2026-11-28T17:30:00.000Z",
      "allDay": false,
      "location": "Optional location",
      "description": "Optional details",
      "suggestedProfileNames": []
    }
  ],
  "tasks": [
    { "text": "Actionable task or item", "listKind": "todo" }
  ],
  "meals": [
    { "dateKey": "YYYY-MM-DD", "slot": "dinner", "title": "Meal name" }
  ]
}
Use listKind "grocery" for food/shopping items and "todo" for errands/tasks.`;

export async function listOllamaModels(ollamaUrl?: string): Promise<string[]> {
  const base = (ollamaUrl || getHouseholdSettings().ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`Ollama unreachable (${res.status})`);
  const data = (await res.json()) as { models?: { name: string }[] };
  return (data.models ?? []).map((m) => m.name);
}

function deterministicFallbackExtract(rawText: string, now = new Date()): MagicImportExtraction {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const events: MagicImportExtraction['events'] = [];
  const tasks: MagicImportExtraction['tasks'] = [];

  const isoDateTimeRe =
    /\b(\d{4}-\d{2}-\d{2})(?:[T\s]+(\d{1,2}):(\d{2})\s*(am|pm)?)?\b/i;
  const usDateRe =
    /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm))?\b/i;

  for (const line of lines) {
    const isoMatch = line.match(isoDateTimeRe);
    const usMatch = !isoMatch ? line.match(usDateRe) : null;

    if (isoMatch) {
      const datePart = isoMatch[1];
      let hour = isoMatch[2] ? parseInt(isoMatch[2], 10) : 9;
      const min = isoMatch[3] ? parseInt(isoMatch[3], 10) : 0;
      const meridiem = isoMatch[4]?.toLowerCase();
      const allDay = !isoMatch[2];
      if (meridiem === 'pm' && hour < 12) hour += 12;
      if (meridiem === 'am' && hour === 12) hour = 0;

      const start = allDay
        ? new Date(`${datePart}T00:00:00`)
        : new Date(`${datePart}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`);
      const end = new Date(start.getTime() + (allDay ? 86400_000 : 3600_000));
      const cleanTitle = line
        .replace(isoMatch[0], '')
        .replace(/^[\s\-–:•*]+|[\s\-–:]+$/g, '')
        .trim();

      events.push({
        title: cleanTitle || line,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        allDay,
        location: '',
        description: line,
      });
      continue;
    }

    if (usMatch) {
      const month = parseInt(usMatch[1], 10);
      const day = parseInt(usMatch[2], 10);
      let year = usMatch[3] ? parseInt(usMatch[3], 10) : now.getFullYear();
      if (year < 100) year += 2000;
      const allDay = !usMatch[4];
      let hour = usMatch[4] ? parseInt(usMatch[4], 10) : 9;
      const min = usMatch[5] ? parseInt(usMatch[5], 10) : 0;
      const meridiem = usMatch[6]?.toLowerCase();
      if (meridiem === 'pm' && hour < 12) hour += 12;
      if (meridiem === 'am' && hour === 12) hour = 0;

      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const start = new Date(year, month - 1, day, allDay ? 0 : hour, allDay ? 0 : min, 0);
        const end = new Date(start.getTime() + (allDay ? 86400_000 : 3600_000));
        const cleanTitle = line
          .replace(usMatch[0], '')
          .replace(/^[\s\-–:•*]+|[\s\-–:]+$/g, '')
          .trim();

        events.push({
          title: cleanTitle || line,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
          allDay,
          location: '',
          description: line,
        });
        continue;
      }
    }

    if (/^([•*\-–]|\[\s?\]|\d+\.)\s+/.test(line)) {
      const cleaned = line.replace(/^([•*\-–]|\[\s?\]|\d+\.)\s+/, '').trim();
      if (cleaned) {
        const isGrocery = /\b(buy|milk|eggs|bread|chicken|produce|grocery|lb|oz|cups?)\b/i.test(cleaned);
        tasks.push({ text: cleaned, listKind: isGrocery ? 'grocery' : 'todo' });
      }
    }
  }

  return {
    summary:
      events.length || tasks.length
        ? `Parsed ${events.length} event(s) and ${tasks.length} task(s) via built-in date/list parser.`
        : 'No explicit dates or bulleted items detected. Configure Ollama or Gemini in Settings for deep AI flyer/email parsing.',
    events,
    tasks,
    meals: [],
  };
}

export async function runMagicExtraction(params: {
  rawText: string;
  imagePath?: string | null;
  mimeType?: string | null;
  extraInlineParts?: { mimeType: string; data: string }[];
}): Promise<MagicImportExtraction> {
  const s = getHouseholdSettings();
  const profiles = getDb()
    .prepare('SELECT name FROM profiles ORDER BY sort_order ASC')
    .all() as { name: string }[];
  const contextLine = `Today is ${new Date().toISOString()}. Household members: ${profiles.map((p) => p.name).join(', ')}.`;
  const promptText = `${contextLine}\n\nInput content:\n${params.rawText || '(Analyze attached document or image)'}`;

  let imageBase64: string | null = null;
  if (params.imagePath && fs.existsSync(params.imagePath)) {
    imageBase64 = fs.readFileSync(params.imagePath).toString('base64');
  }

  try {
    if (s.aiProvider === 'gemini') {
      const apiKey = getDecryptedSetting('gemini_api_key');
      if (apiKey) {
        const parts: Record<string, unknown>[] = [{ text: `${EXTRACTION_SYSTEM_PROMPT}\n\n${promptText}` }];
        if (imageBase64) {
          parts.push({
            inlineData: {
              mimeType: params.mimeType || 'image/jpeg',
              data: imageBase64,
            },
          });
        }
        for (const extra of params.extraInlineParts ?? []) {
          parts.push({
            inlineData: {
              mimeType: extra.mimeType,
              data: extra.data,
            },
          });
        }
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          s.geminiModel || 'gemini-3.5-flash-lite'
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
          signal: AbortSignal.timeout(45_000),
        });
        if (!res.ok) throw new Error(`Gemini API error (${res.status})`);
        const body = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const jsonText = body.candidates?.[0]?.content?.parts?.[0]?.text;
        if (jsonText) return normalizeExtraction(JSON.parse(jsonText));
      }
    }

    if (s.aiProvider === 'openai') {
      const apiKey = getDecryptedSetting('openai_api_key');
      if (apiKey) {
        const base = (s.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
        const userContent: unknown[] = [{ type: 'text', text: promptText }];
        if (imageBase64) {
          userContent.push({
            type: 'image_url',
            image_url: { url: `data:${params.mimeType || 'image/jpeg'};base64,${imageBase64}` },
          });
        }
        const res = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: s.openaiModel || 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
              { role: 'user', content: userContent },
            ],
            temperature: 0.1,
          }),
          signal: AbortSignal.timeout(45_000),
        });
        if (!res.ok) throw new Error(`OpenAI-compatible API error (${res.status})`);
        const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const jsonText = body.choices?.[0]?.message?.content;
        if (jsonText) return normalizeExtraction(JSON.parse(jsonText));
      }
    }

    if (s.aiProvider === 'ollama') {
      const base = (s.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
      const message: Record<string, unknown> = { role: 'user', content: promptText };
      if (imageBase64) message.images = [imageBase64];

      const res = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: s.ollamaModel || 'llama3.2',
          stream: false,
          format: 'json',
          messages: [{ role: 'system', content: EXTRACTION_SYSTEM_PROMPT }, message],
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) {
        const body = (await res.json()) as { message?: { content?: string } };
        if (body.message?.content) {
          return normalizeExtraction(JSON.parse(body.message.content));
        }
      }
    }
  } catch {
    // Fall through cleanly to deterministic local parser if AI provider isn't running yet
  }

  return deterministicFallbackExtract(params.rawText);
}

function normalizeExtraction(raw: Partial<MagicImportExtraction>): MagicImportExtraction {
  return {
    summary: typeof raw.summary === 'string' ? raw.summary : 'Extracted household items',
    events: Array.isArray(raw.events)
      ? raw.events
          .filter((e) => e && typeof e.title === 'string' && typeof e.startAt === 'string')
          .map((e) => ({
            title: e.title,
            startAt: new Date(e.startAt).toISOString(),
            endAt: e.endAt
              ? new Date(e.endAt).toISOString()
              : new Date(new Date(e.startAt).getTime() + 3600_000).toISOString(),
            allDay: Boolean(e.allDay),
            location: e.location || '',
            description: e.description || '',
            suggestedProfileNames: Array.isArray(e.suggestedProfileNames) ? e.suggestedProfileNames : [],
          }))
      : [],
    tasks: Array.isArray(raw.tasks)
      ? raw.tasks
          .filter((t) => t && typeof t.text === 'string')
          .map((t) => ({
            text: t.text,
            listKind: t.listKind === 'grocery' ? 'grocery' : 'todo',
          }))
      : [],
    meals: Array.isArray(raw.meals)
      ? raw.meals.filter((m) => m && m.dateKey && m.title)
      : [],
  };
}

export function detectScheduleConflicts(daysAhead = 14): ScheduleConflict[] {
  const db = getDb();
  const now = new Date();
  const end = new Date(now.getTime() + daysAhead * 86400_000);

  const rawRows = db.prepare('SELECT * FROM events').all() as {
    id: string;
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
    updated_at: string;
  }[];

  const mapped: CalendarEvent[] = rawRows.map((r) => ({
    id: r.id,
    accountId: r.account_id,
    title: r.title,
    description: r.description,
    location: r.location,
    startAt: r.start_at,
    endAt: r.end_at,
    allDay: Boolean(r.all_day),
    rrule: r.rrule,
    color: r.color,
    profileIds: JSON.parse(r.profile_ids_json || '[]'),
    category: r.category,
    updatedAt: r.updated_at,
  }));

  const expanded = expandEventsForRange(mapped, now.toISOString(), end.toISOString()).filter(
    (e) => !e.allDay
  );

  const conflicts: ScheduleConflict[] = [];
  for (let i = 0; i < expanded.length; i++) {
    for (let j = i + 1; j < expanded.length; j++) {
      const a = expanded[i];
      const b = expanded[j];
      const aStart = new Date(a.startAt).getTime();
      const aEnd = new Date(a.endAt).getTime();
      const bStart = new Date(b.startAt).getTime();
      const bEnd = new Date(b.endAt).getTime();

      if (bStart >= aEnd) break;

      const sharedProfiles = a.profileIds.filter((id) => b.profileIds.includes(id));
      const bothUnassignedOrSame =
        sharedProfiles.length > 0 || (a.profileIds.length === 0 && b.profileIds.length === 0);

      if (bothUnassignedOrSame) {
        const overlapMs = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
        if (overlapMs >= 5 * 60_000) {
          conflicts.push({
            eventA: { id: a.id, title: a.title, startAt: a.startAt, endAt: a.endAt },
            eventB: { id: b.id, title: b.title, startAt: b.startAt, endAt: b.endAt },
            sharedProfileIds: sharedProfiles,
            overlapMinutes: Math.round(overlapMs / 60_000),
          });
        }
      }
    }
  }
  return conflicts.slice(0, 25);
}

const SCHOOL_OR_IMPORTANT_RE =
  /\b(school|newsletter|katy|tays|woodcreek|parentsquare|smore|schedule|practice|game|tournament|appointment|reminder|flyer|pta|pto|homework|field trip|early dismissal|holiday|calendar|important|event|flight|reservation|doctor|dentist|coach|teacher)\b/i;

export async function pollImapMagicInboxOnce(includeRecent = false): Promise<number> {
  let imported = 0;

  // 1. Check connected Microsoft Outlook OAuth inbox (Graph API Mail.Read)
  try {
    const graphToken = await getAnyOutlookGraphToken();
    if (graphToken) {
      const msgRes = await fetch(
        'https://graph.microsoft.com/v1.0/me/messages?$top=15&$select=subject,from,bodyPreview,receivedDateTime',
        { headers: { Authorization: `Bearer ${graphToken}` }, signal: AbortSignal.timeout(15_000) }
      );
      if (msgRes.ok) {
        const data = (await msgRes.json()) as {
          value?: { subject?: string; bodyPreview?: string; from?: { emailAddress?: { address?: string } } }[];
        };
        const db = getDb();
        for (const m of data.value ?? []) {
          const subject = (m.subject || 'Outlook Email').trim();
          const fromAddr = m.from?.emailAddress?.address || '';
          const body = (m.bodyPreview || '').trim();
          const combined = `${subject}\nFrom: ${fromAddr}\n\n${body}`;
          if (!SCHOOL_OR_IMPORTANT_RE.test(combined)) continue;
          const exists = db
            .prepare(`SELECT id FROM magic_imports WHERE source_type = 'email' AND title = ? LIMIT 1`)
            .get(subject);
          if (exists) continue;
          const extraction = await runMagicExtraction({ rawText: combined });
          if (extraction.events.length === 0 && extraction.tasks.length === 0 && extraction.meals.length === 0) {
            continue;
          }
          db.prepare(
            `INSERT INTO magic_imports (id, source_type, title, raw_text, extraction_json, status, created_at)
             VALUES (?, 'email', ?, ?, ?, 'pending', ?)`
          ).run(newId(), subject, body.slice(0, 8000), JSON.stringify(extraction), nowIso());
          imported++;
        }
      }
    }
  } catch {
    // Non-fatal Graph Mail poll error
  }

  // 2. Also check IMAP inbox if configured (Gmail / iCloud / Yahoo)
  const s = getHouseholdSettings();
  const pass = getDecryptedSetting('imap_pass');
  if (!s.imapEnabled || !s.imapHost || !s.imapUser || !pass) {
    if (imported > 0) {
      broadcastInvalidate(['magic_imports'], `Found ${imported} school/important email(s)`);
    }
    return imported;
  }

  const client = new ImapFlow({
    host: s.imapHost,
    port: s.imapPort || 993,
    secure: true,
    auth: { user: s.imapUser, pass },
    logger: false,
  });
  client.on('error', (err: unknown) => {
    console.warn('IMAP client error:', err instanceof Error ? err.message : String(err));
  });

  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const seqs = includeRecent
        ? await client.search({ since: new Date(Date.now() - 14 * 86400_000) })
        : await client.search({ seen: false });
      const targetSeqs = Array.isArray(seqs) ? seqs.slice(-15).reverse() : [];
      const db = getDb();

      for (const seq of targetSeqs) {
        const msg = await client.fetchOne(seq, { source: true });
        if (msg && msg.source) {
          const parsed = await simpleParser(msg.source);
          const subject = (parsed.subject || 'Household Email').trim();
          const fromText = parsed.from?.text || '';
          const toText = Array.isArray(parsed.to) ? parsed.to.map((t) => t.text).join(', ') : (parsed.to?.text || '');
          const textBody = (parsed.text || '').trim();
          const combined = `${subject}\nFrom: ${fromText}${toText ? `\nTo: ${toText}` : ''}\n\n${textBody}`;

          if (!isAllowedIntakeSender(fromText)) continue;

          // Skip if already imported
          const exists = db
            .prepare(`SELECT id FROM magic_imports WHERE source_type = 'email' AND title = ? LIMIT 1`)
            .get(subject);
          if (exists) continue;

          const attachments: IntakeAttachment[] = (parsed.attachments ?? []).map((att) => ({
            filename: att.filename || '',
            contentType: att.contentType || '',
            base64: att.content ? att.content.toString('base64') : undefined,
          }));

          // Focus on school newsletters, schedules, calendar attachments, and important emails
          if (attachments.length === 0 && !SCHOOL_OR_IMPORTANT_RE.test(combined)) continue;

          const extraction = await extractWithAttachments({
            rawText: combined.slice(0, 12000),
            attachments,
          });
          if (
            extraction.events.length === 0 &&
            extraction.tasks.length === 0 &&
            extraction.meals.length === 0
          ) {
            continue;
          }

          db.prepare(
            `INSERT INTO magic_imports (id, source_type, title, raw_text, extraction_json, status, created_at)
             VALUES (?, 'email', ?, ?, ?, 'pending', ?)`
          ).run(newId(), subject, textBody.slice(0, 8000), JSON.stringify(extraction), nowIso());
          if (!includeRecent) {
            await client.messageFlagsAdd(seq, ['\\Seen']).catch(() => undefined);
          }
          imported++;
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }

  if (imported > 0) {
    broadcastInvalidate(['magic_imports'], `Found ${imported} school/important email(s)`);
  }
  return imported;
}
