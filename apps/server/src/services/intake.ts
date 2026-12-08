import type { MagicImportExtraction } from '@family-os/shared';
import { getDb, getRawSetting } from '../db/database.js';
import { parseIcsString } from './calendar/icsParser.js';
import { upsertMergedEvent } from './calendar/dedup.js';
import { runMagicExtraction } from './ai.js';

export interface IntakeAttachment {
  filename?: string;
  contentType?: string;
  base64?: string;
  text?: string;
}

export function extractEmailAddress(raw?: string | null): string {
  if (!raw) return '';
  const angleMatch = raw.match(/<([^>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : raw).trim().toLowerCase();
  return candidate.includes('@') ? candidate : '';
}

export function getAllowedIntakeSenders(): string[] {
  const raw = getRawSetting('intake_allowed_senders') || '';
  return raw
    .split(/[\s,;]+/)
    .map((s) => extractEmailAddress(s) || s.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedIntakeSender(fromRaw?: string | null, forwardedByRaw?: string | null): boolean {
  const allowlist = getAllowedIntakeSenders();
  if (allowlist.length === 0) return true; // open until household configures allowlist
  const fromEmail = extractEmailAddress(fromRaw);
  const fwdEmail = extractEmailAddress(forwardedByRaw);
  return (Boolean(fromEmail) && allowlist.includes(fromEmail)) || (Boolean(fwdEmail) && allowlist.includes(fwdEmail));
}

export function extractPlusTag(recipientRaw?: string | null): string | null {
  if (!recipientRaw) return null;
  const match = recipientRaw.match(/\+([a-z0-9_-]+)@/i);
  return match ? match[1].toLowerCase() : null;
}

export function resolveMemberProfileIds(params: {
  to?: string | null;
  deliveredTo?: string | null;
  memberTag?: string | null;
  suggestedProfileNames?: string[];
}): string[] {
  const db = getDb();
  const profiles = db.prepare('SELECT id, name FROM profiles').all() as { id: string; name: string }[];
  const byLowerName = new Map(profiles.map((p) => [p.name.trim().toLowerCase(), p.id]));

  const tag =
    params.memberTag?.trim().toLowerCase() ||
    extractPlusTag(params.deliveredTo) ||
    extractPlusTag(params.to);

  if (tag && byLowerName.has(tag)) {
    return [byLowerName.get(tag)!];
  }

  const matched: string[] = [];
  for (const name of params.suggestedProfileNames ?? []) {
    const id = byLowerName.get(name.trim().toLowerCase());
    if (id && !matched.includes(id)) matched.push(id);
  }
  return matched;
}

export async function extractWithAttachments(params: {
  rawText: string;
  attachments?: IntakeAttachment[];
}): Promise<MagicImportExtraction> {
  const icsEvents: MagicImportExtraction['events'] = [];
  const pdfParts: { mimeType: string; data: string }[] = [];

  for (const att of params.attachments ?? []) {
    const name = (att.filename || '').toLowerCase();
    const mime = (att.contentType || '').toLowerCase();

    if (mime.includes('text/calendar') || name.endsWith('.ics')) {
      const icsText =
        att.text ||
        (att.base64 ? Buffer.from(att.base64, 'base64').toString('utf8') : '');
      if (icsText.trim()) {
        for (const ev of parseIcsString(icsText)) {
          icsEvents.push({
            title: ev.title,
            startAt: ev.startAt,
            endAt: ev.endAt,
            allDay: ev.allDay,
            location: ev.location,
            description: ev.description,
            suggestedProfileNames: [],
          });
        }
      }
      continue;
    }

    if ((mime.includes('application/pdf') || name.endsWith('.pdf')) && att.base64) {
      pdfParts.push({ mimeType: 'application/pdf', data: att.base64 });
    }
  }

  const aiResult =
    params.rawText.trim() || pdfParts.length > 0
      ? await runMagicExtraction({ rawText: params.rawText, extraInlineParts: pdfParts })
      : { summary: 'Parsed calendar attachment(s)', events: [], tasks: [], meals: [] };

  // Combine ICS events (exact) + AI-extracted events, letting Deduplication & Merge Engine unify them later
  return {
    summary: aiResult.summary,
    events: [...icsEvents, ...aiResult.events],
    tasks: aiResult.tasks,
    meals: aiResult.meals,
  };
}

export function commitExtractedEventsWithDedup(params: {
  events: MagicImportExtraction['events'];
  baseProfileIds: string[];
  category?: string;
}): { eventsAdded: number; eventsMerged: number } {
  let eventsAdded = 0;
  let eventsMerged = 0;

  for (const ev of params.events) {
    const resolvedProfiles =
      params.baseProfileIds.length > 0
        ? params.baseProfileIds
        : resolveMemberProfileIds({ suggestedProfileNames: ev.suggestedProfileNames });

    const res = upsertMergedEvent({
      title: ev.title,
      description: ev.description || '',
      location: ev.location || '',
      startAt: ev.startAt,
      endAt: ev.endAt,
      allDay: Boolean(ev.allDay),
      profileIds: resolvedProfiles,
      category: params.category || 'school',
    });
    if (res.merged) eventsMerged++;
    else eventsAdded++;
  }

  return { eventsAdded, eventsMerged };
}
