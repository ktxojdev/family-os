import { getDb, newId, nowIso } from '../../db/database.js';

export function normalizeEventTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, ' ') // strip optional [Member] prefix
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeStartBucket(startAt: string, allDay: boolean): string {
  const d = new Date(startAt);
  if (Number.isNaN(d.getTime())) return startAt.trim();
  if (allDay) {
    return d.toISOString().slice(0, 10);
  }
  // Minute-level bucket (YYYY-MM-DDTHH:MM)
  return d.toISOString().slice(0, 16);
}

function profilesOverlapOrMatch(a: string[], b: string[]): boolean {
  if (a.length === 0 && b.length === 0) return true;
  if (a.length === 0 || b.length === 0) return true; // unassigned matches tagged
  return a.some((id) => b.includes(id));
}

export interface MergeEventInput {
  accountId?: string | null;
  externalId?: string | null;
  etag?: string | null;
  remoteUrl?: string | null;
  uid?: string | null;
  title: string;
  description?: string;
  location?: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  rrule?: string | null;
  color?: string | null;
  profileIds?: string[];
  category?: string;
}

/**
 * Deduplication & Merge Engine:
 * Matches on normalized Title + StartTime (minute or day bucket) + MemberTag (profileIds).
 * Prevents duplicate entries across .ics attachments, email extraction, and shared calendar sync.
 */
export function upsertMergedEvent(input: MergeEventInput): { id: string; merged: boolean } {
  const db = getDb();
  const targetTitle = normalizeEventTitle(input.title);
  const targetStart = normalizeStartBucket(input.startAt, input.allDay);
  const incomingProfiles = Array.from(new Set(input.profileIds ?? []));
  const startIso = new Date(input.startAt).toISOString();
  const endIso = new Date(input.endAt).toISOString();

  // Narrow DB query to events starting on the same UTC date (+/- 1 day window for TZ safety)
  const dayStart = new Date(new Date(startIso).getTime() - 86400_000).toISOString();
  const dayEnd = new Date(new Date(startIso).getTime() + 86400_000).toISOString();

  const candidates = db
    .prepare(
      `SELECT id, account_id, title, description, location, start_at, all_day, profile_ids_json
       FROM events
       WHERE start_at >= ? AND start_at <= ?`
    )
    .all(dayStart, dayEnd) as {
    id: string;
    account_id: string | null;
    title: string;
    description: string;
    location: string;
    start_at: string;
    all_day: number;
    profile_ids_json: string;
  }[];

  for (const row of candidates) {
    if (normalizeEventTitle(row.title) !== targetTitle) continue;
    if (normalizeStartBucket(row.start_at, Boolean(row.all_day)) !== targetStart) continue;
    const existingProfiles: string[] = JSON.parse(row.profile_ids_json || '[]');
    if (!profilesOverlapOrMatch(existingProfiles, incomingProfiles)) continue;

    // Merge metadata & union member tags
    const mergedProfiles = Array.from(new Set([...existingProfiles, ...incomingProfiles]));
    const nextDescription = row.description?.trim() ? row.description : (input.description || '');
    const nextLocation = row.location?.trim() ? row.location : (input.location || '');

    db.prepare(
      `UPDATE events
       SET description = ?, location = ?, profile_ids_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextDescription, nextLocation, JSON.stringify(mergedProfiles), nowIso(), row.id);

    return { id: row.id, merged: true };
  }

  const id = newId();
  db.prepare(
    `INSERT INTO events
     (id, account_id, external_id, etag, remote_url, uid, title, description, location, start_at, end_at, all_day, rrule, color, profile_ids_json, category, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.accountId ?? null,
    input.externalId ?? null,
    input.etag ?? null,
    input.remoteUrl ?? null,
    input.uid || `${id}@family-os.local`,
    input.title,
    input.description || '',
    input.location || '',
    startIso,
    endIso,
    input.allDay ? 1 : 0,
    input.rrule ?? null,
    input.color ?? null,
    JSON.stringify(incomingProfiles),
    input.category || 'local',
    nowIso()
  );

  return { id, merged: false };
}
