import fs from 'node:fs';
import path from 'node:path';
import type { MediaItem } from '@family-os/shared';
import { getDb, getHouseholdSettings, newId, nowIso } from '../db/database.js';
import { broadcastInvalidate } from '../ws.js';

const PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov']);

export function getMimeByPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
  };
  return map[ext] || 'application/octet-stream';
}

export function scanLocalMediaFolder(): { indexed: number; removed: number } {
  const folder = getHouseholdSettings().localMediaFolder.trim();
  const db = getDb();

  if (!folder || !fs.existsSync(folder)) {
    return { indexed: 0, removed: 0 };
  }

  const discovered = new Set<string>();
  const walk = (dir: string, depth: number) => {
    if (depth > 3 || discovered.size >= 500) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (discovered.size >= 500) break;
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (PHOTO_EXTS.has(ext) || VIDEO_EXTS.has(ext)) {
          discovered.add(full);
        }
      }
    }
  };

  walk(folder, 0);

  const existingRows = db
    .prepare("SELECT id, file_path FROM media_items WHERE source = 'local_folder'")
    .all() as { id: string; file_path: string }[];
  const existingPaths = new Set(existingRows.map((r) => r.file_path));

  let indexed = 0;
  let removed = 0;

  db.exec('BEGIN');
  try {
    const insertStmt = db.prepare(
      `INSERT OR IGNORE INTO media_items (id, source, media_type, file_path, caption, favorite, created_at)
       VALUES (?, 'local_folder', ?, ?, ?, 0, ?)`
    );
    for (const filePath of discovered) {
      if (!existingPaths.has(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        const mediaType = VIDEO_EXTS.has(ext) ? 'video' : 'photo';
        const baseCaption = path.basename(filePath, ext).replace(/[_-]+/g, ' ');
        insertStmt.run(newId(), mediaType, filePath, baseCaption, nowIso());
        indexed++;
      }
    }

    for (const row of existingRows) {
      if (!discovered.has(row.file_path)) {
        db.prepare('DELETE FROM media_items WHERE id = ?').run(row.id);
        removed++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  if (indexed > 0 || removed > 0) {
    broadcastInvalidate(['media']);
  }
  return { indexed, removed };
}

export function listMediaItems(): MediaItem[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, source, media_type, caption, favorite, created_at FROM media_items ORDER BY favorite DESC, created_at DESC')
    .all() as {
    id: string;
    source: 'upload' | 'local_folder' | 'immich';
    media_type: 'photo' | 'video';
    caption: string;
    favorite: number;
    created_at: string;
  }[];

  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    mediaType: r.media_type,
    url: `/api/media/file/${r.id}`,
    caption: r.caption,
    favorite: Boolean(r.favorite),
    createdAt: r.created_at,
  }));
}
