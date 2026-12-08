import { Router } from 'express';
import type {
  Chore,
  ChoreApprovalItem,
  Reward,
  RewardRedemption,
  Routine,
  StarLedgerEntry,
} from '@family-os/shared';
import { verifyPin } from '../db/crypto.js';
import { getDb, getRawSetting, newId, nowIso } from '../db/database.js';
import { broadcastInvalidate } from '../ws.js';

export const routinesChoresRewardsRouter = Router();

function todayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function checkParentPinIfSet(pin?: string): boolean {
  const storedHash = getRawSetting('parent_pin_hash');
  if (!storedHash) return true;
  return verifyPin(pin || '', storedHash);
}

// ---- ROUTINES ----
routinesChoresRewardsRouter.get('/routines', (req, res) => {
  const dateKey = String(req.query.date || todayDateKey());
  const db = getDb();
  const routineRows = db
    .prepare('SELECT * FROM routines ORDER BY created_at ASC')
    .all() as Record<string, unknown>[];
  const stepRows = db
    .prepare('SELECT * FROM routine_steps ORDER BY sort_order ASC')
    .all() as Record<string, unknown>[];
  const completions = db
    .prepare('SELECT step_id FROM routine_step_completions WHERE date_key = ?')
    .all(dateKey) as { step_id: string }[];
  const doneSet = new Set(completions.map((c) => c.step_id));

  const routines: Routine[] = routineRows.map((r) => {
    const rId = String(r.id);
    const steps = stepRows
      .filter((s) => String(s.routine_id) === rId)
      .map((s) => ({
        id: String(s.id),
        routineId: rId,
        title: String(s.title),
        icon: String(s.icon),
        timerSeconds: s.timer_seconds !== null ? Number(s.timer_seconds) : null,
        starValue: Number(s.star_value),
        sortOrder: Number(s.sort_order),
        completedToday: doneSet.has(String(s.id)),
      }));
    return {
      id: rId,
      profileId: String(r.profile_id),
      title: String(r.title),
      period: r.period as Routine['period'],
      activeDays: JSON.parse(String(r.active_days_json || '[0,1,2,3,4,5,6]')),
      steps,
    };
  });

  res.json(routines);
});

routinesChoresRewardsRouter.post('/routines', (req, res) => {
  const {
    profileId,
    title,
    period = 'morning',
    activeDays = [0, 1, 2, 3, 4, 5, 6],
    steps = [],
  } = req.body ?? {};
  if (!profileId || !title?.trim()) {
    res.status(400).json({ error: 'profileId and title are required' });
    return;
  }
  const db = getDb();
  const id = newId();
  db.exec('BEGIN');
  try {
    db.prepare(
      'INSERT INTO routines (id, profile_id, title, period, active_days_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, profileId, title.trim(), period, JSON.stringify(activeDays), nowIso());

    const stepStmt = db.prepare(
      'INSERT INTO routine_steps (id, routine_id, title, icon, timer_seconds, star_value, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    (Array.isArray(steps) ? steps : []).forEach((s: Record<string, unknown>, idx: number) => {
      if (typeof s.title === 'string' && s.title.trim()) {
        stepStmt.run(
          newId(),
          id,
          s.title.trim(),
          String(s.icon || '✨'),
          s.timerSeconds ? Number(s.timerSeconds) : null,
          s.starValue !== undefined ? Number(s.starValue) : 1,
          idx
        );
      }
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  broadcastInvalidate(['routines']);
  res.json({ id });
});

routinesChoresRewardsRouter.post('/routines/:id/steps', (req, res) => {
  const { title, icon = '✨', timerSeconds = null, starValue = 1 } = req.body ?? {};
  if (!title?.trim()) {
    res.status(400).json({ error: 'Step title required' });
    return;
  }
  const db = getDb();
  const maxOrder = (
    db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM routine_steps WHERE routine_id = ?')
      .get(req.params.id) as { m: number }
  ).m;
  const stepId = newId();
  db.prepare(
    'INSERT INTO routine_steps (id, routine_id, title, icon, timer_seconds, star_value, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    stepId,
    req.params.id,
    title.trim(),
    icon,
    timerSeconds ? Number(timerSeconds) : null,
    Number(starValue),
    maxOrder + 1
  );
  broadcastInvalidate(['routines']);
  res.json({ id: stepId });
});

routinesChoresRewardsRouter.delete('/routines/steps/:stepId', (req, res) => {
  getDb().prepare('DELETE FROM routine_steps WHERE id = ?').run(req.params.stepId);
  broadcastInvalidate(['routines']);
  res.json({ ok: true });
});

routinesChoresRewardsRouter.delete('/routines/:id', (req, res) => {
  getDb().prepare('DELETE FROM routines WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['routines']);
  res.json({ ok: true });
});

routinesChoresRewardsRouter.post('/routines/steps/:stepId/toggle', (req, res) => {
  const dateKey = String(req.body?.date || todayDateKey());
  const db = getDb();
  const step = db
    .prepare(
      `SELECT rs.*, r.profile_id
       FROM routine_steps rs
       JOIN routines r ON r.id = rs.routine_id
       WHERE rs.id = ?`
    )
    .get(req.params.stepId) as
    | { id: string; title: string; star_value: number; profile_id: string }
    | undefined;

  if (!step) {
    res.status(404).json({ error: 'Routine step not found' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM routine_step_completions WHERE step_id = ? AND date_key = ?')
    .get(step.id, dateKey);

  let completed = false;
  db.exec('BEGIN');
  try {
    if (existing) {
      db.prepare('DELETE FROM routine_step_completions WHERE step_id = ? AND date_key = ?').run(
        step.id,
        dateKey
      );
      if (step.star_value > 0) {
        db.prepare('UPDATE profiles SET star_balance = MAX(0, star_balance - ?) WHERE id = ?').run(
          step.star_value,
          step.profile_id
        );
      }
      completed = false;
    } else {
      db.prepare(
        'INSERT INTO routine_step_completions (step_id, date_key, profile_id, completed_at) VALUES (?, ?, ?, ?)'
      ).run(step.id, dateKey, step.profile_id, nowIso());
      if (step.star_value > 0) {
        db.prepare('UPDATE profiles SET star_balance = star_balance + ? WHERE id = ?').run(
          step.star_value,
          step.profile_id
        );
        db.prepare(
          'INSERT INTO star_ledger (id, profile_id, delta, reason, source_type, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(newId(), step.profile_id, step.star_value, `Routine: ${step.title}`, 'routine', nowIso());
      }
      completed = true;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  broadcastInvalidate(['routines', 'profiles', 'stars']);
  res.json({ completed, starsAwarded: completed ? step.star_value : 0 });
});

// ---- CHORES ----
routinesChoresRewardsRouter.get('/chores', (req, res) => {
  const dateKey = String(req.query.date || todayDateKey());
  const db = getDb();
  const rows = db.prepare('SELECT * FROM chores ORDER BY created_at ASC').all() as Record<string, unknown>[];
  const compRows = db
    .prepare("SELECT chore_id, profile_id, status FROM chore_completions WHERE date_key = ? AND status != 'rejected'")
    .all(dateKey) as { chore_id: string; profile_id: string; status: 'pending' | 'approved' }[];

  const chores: Chore[] = rows.map((r) => {
    const id = String(r.id);
    const completedForDate: Record<string, 'pending' | 'approved'> = {};
    for (const c of compRows) {
      if (c.chore_id === id) {
        completedForDate[c.profile_id] = c.status;
      }
    }
    return {
      id,
      title: String(r.title),
      description: String(r.description || ''),
      icon: String(r.icon || '🧹'),
      frequency: r.frequency as Chore['frequency'],
      daysOfWeek: JSON.parse(String(r.days_of_week_json || '[0,1,2,3,4,5,6]')),
      assignedProfileIds: JSON.parse(String(r.assigned_profile_ids_json || '[]')),
      currentRotationIndex: Number(r.current_rotation_index || 0),
      starValue: Number(r.star_value),
      requiresApproval: Boolean(r.requires_approval),
      dueTime: (r.due_time as string) || null,
      completedForDate,
    };
  });

  res.json(chores);
});

routinesChoresRewardsRouter.post('/chores', (req, res) => {
  const {
    title,
    description = '',
    icon = '🧹',
    frequency = 'daily',
    daysOfWeek = [0, 1, 2, 3, 4, 5, 6],
    assignedProfileIds = [],
    starValue = 2,
    requiresApproval = false,
    dueTime = null,
  } = req.body ?? {};
  if (!title?.trim()) {
    res.status(400).json({ error: 'Chore title required' });
    return;
  }
  const id = newId();
  getDb()
    .prepare(
      `INSERT INTO chores
       (id, title, description, icon, frequency, days_of_week_json, assigned_profile_ids_json, current_rotation_index, star_value, requires_approval, due_time, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    )
    .run(
      id,
      title.trim(),
      description,
      icon,
      frequency,
      JSON.stringify(daysOfWeek),
      JSON.stringify(assignedProfileIds),
      Number(starValue),
      requiresApproval ? 1 : 0,
      dueTime || null,
      nowIso()
    );
  broadcastInvalidate(['chores']);
  res.json({ id });
});

routinesChoresRewardsRouter.delete('/chores/:id', (req, res) => {
  getDb().prepare('DELETE FROM chores WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['chores']);
  res.json({ ok: true });
});

routinesChoresRewardsRouter.post('/chores/:id/toggle', (req, res) => {
  const { profileId, date } = req.body ?? {};
  const dateKey = String(date || todayDateKey());
  if (!profileId) {
    res.status(400).json({ error: 'profileId is required' });
    return;
  }

  const db = getDb();
  const chore = db.prepare('SELECT * FROM chores WHERE id = ?').get(req.params.id) as
    | {
        id: string;
        title: string;
        star_value: number;
        requires_approval: number;
        frequency: string;
        assigned_profile_ids_json: string;
        current_rotation_index: number;
      }
    | undefined;
  if (!chore) {
    res.status(404).json({ error: 'Chore not found' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM chore_completions WHERE chore_id = ? AND profile_id = ? AND date_key = ?')
    .get(chore.id, profileId, dateKey) as { id: string; status: string; star_value: number } | undefined;

  let nextStatus: 'none' | 'pending' | 'approved' = 'none';
  db.exec('BEGIN');
  try {
    if (existing) {
      db.prepare('DELETE FROM chore_completions WHERE id = ?').run(existing.id);
      if (existing.status === 'approved' && existing.star_value > 0) {
        db.prepare('UPDATE profiles SET star_balance = MAX(0, star_balance - ?) WHERE id = ?').run(
          existing.star_value,
          profileId
        );
      }
      nextStatus = 'none';
    } else {
      const status = chore.requires_approval ? 'pending' : 'approved';
      db.prepare(
        `INSERT INTO chore_completions (id, chore_id, profile_id, date_key, star_value, status, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(newId(), chore.id, profileId, dateKey, chore.star_value, status, nowIso());

      if (status === 'approved' && chore.star_value > 0) {
        db.prepare('UPDATE profiles SET star_balance = star_balance + ? WHERE id = ?').run(
          chore.star_value,
          profileId
        );
        db.prepare(
          'INSERT INTO star_ledger (id, profile_id, delta, reason, source_type, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(newId(), profileId, chore.star_value, `Chore: ${chore.title}`, 'chore', nowIso());
      }

      if (chore.frequency === 'rotating') {
        const assigned: string[] = JSON.parse(chore.assigned_profile_ids_json || '[]');
        if (assigned.length > 1) {
          db.prepare('UPDATE chores SET current_rotation_index = ? WHERE id = ?').run(
            (chore.current_rotation_index + 1) % assigned.length,
            chore.id
          );
        }
      }
      nextStatus = status;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  broadcastInvalidate(['chores', 'profiles', 'stars', 'approvals']);
  res.json({ status: nextStatus, starValue: chore.star_value });
});

routinesChoresRewardsRouter.get('/chores/approvals', (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT cc.*, c.title as chore_title, p.name as profile_name
       FROM chore_completions cc
       JOIN chores c ON c.id = cc.chore_id
       JOIN profiles p ON p.id = cc.profile_id
       WHERE cc.status = 'pending'
       ORDER BY cc.completed_at DESC`
    )
    .all() as Record<string, unknown>[];

  const items: ChoreApprovalItem[] = rows.map((r) => ({
    id: String(r.id),
    choreId: String(r.chore_id),
    choreTitle: String(r.chore_title),
    profileId: String(r.profile_id),
    profileName: String(r.profile_name),
    dateKey: String(r.date_key),
    starValue: Number(r.star_value),
    status: r.status as ChoreApprovalItem['status'],
    completedAt: String(r.completed_at),
  }));
  res.json(items);
});

routinesChoresRewardsRouter.post('/chores/approvals/:id/decide', (req, res) => {
  const { approve, pin } = req.body ?? {};
  if (!checkParentPinIfSet(pin)) {
    res.status(403).json({ error: 'Invalid Parent PIN' });
    return;
  }
  const db = getDb();
  const comp = db
    .prepare(
      `SELECT cc.*, c.title as chore_title
       FROM chore_completions cc
       JOIN chores c ON c.id = cc.chore_id
       WHERE cc.id = ?`
    )
    .get(req.params.id) as
    | { id: string; profile_id: string; star_value: number; status: string; chore_title: string }
    | undefined;

  if (!comp || comp.status !== 'pending') {
    res.status(404).json({ error: 'Pending approval not found' });
    return;
  }

  if (approve) {
    db.prepare("UPDATE chore_completions SET status = 'approved' WHERE id = ?").run(comp.id);
    db.prepare('UPDATE profiles SET star_balance = star_balance + ? WHERE id = ?').run(
      comp.star_value,
      comp.profile_id
    );
    db.prepare(
      'INSERT INTO star_ledger (id, profile_id, delta, reason, source_type, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(newId(), comp.profile_id, comp.star_value, `Approved Chore: ${comp.chore_title}`, 'chore', nowIso());
  } else {
    db.prepare('DELETE FROM chore_completions WHERE id = ?').run(comp.id);
  }

  broadcastInvalidate(['chores', 'profiles', 'stars', 'approvals']);
  res.json({ ok: true });
});

// ---- REWARDS & STAR STORE ----
routinesChoresRewardsRouter.get('/rewards', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM rewards ORDER BY star_cost ASC, created_at ASC')
    .all() as Record<string, unknown>[];
  const rewards: Reward[] = rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    description: String(r.description || ''),
    icon: String(r.icon || '🎁'),
    starCost: Number(r.star_cost),
    requiresApproval: Boolean(r.requires_approval),
    createdAt: String(r.created_at),
  }));
  res.json(rewards);
});

routinesChoresRewardsRouter.post('/rewards', (req, res) => {
  const { title, description = '', icon = '🎁', starCost = 15, requiresApproval = true } = req.body ?? {};
  if (!title?.trim()) {
    res.status(400).json({ error: 'Reward title required' });
    return;
  }
  const id = newId();
  getDb()
    .prepare(
      'INSERT INTO rewards (id, title, description, icon, star_cost, requires_approval, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(id, title.trim(), description, icon, Math.max(1, Number(starCost)), requiresApproval ? 1 : 0, nowIso());
  broadcastInvalidate(['rewards']);
  res.json({ id });
});

routinesChoresRewardsRouter.delete('/rewards/:id', (req, res) => {
  getDb().prepare('DELETE FROM rewards WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['rewards']);
  res.json({ ok: true });
});

routinesChoresRewardsRouter.post('/rewards/:id/redeem', (req, res) => {
  const { profileId } = req.body ?? {};
  const db = getDb();
  const reward = db.prepare('SELECT * FROM rewards WHERE id = ?').get(req.params.id) as
    | { id: string; title: string; star_cost: number; requires_approval: number }
    | undefined;
  const profile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(profileId) as
    | { id: string; star_balance: number }
    | undefined;

  if (!reward || !profile) {
    res.status(404).json({ error: 'Reward or profile not found' });
    return;
  }
  if (profile.star_balance < reward.star_cost) {
    res.status(400).json({ error: 'Not enough stars yet!' });
    return;
  }

  const status = reward.requires_approval ? 'pending' : 'approved';
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE profiles SET star_balance = star_balance - ? WHERE id = ?').run(
      reward.star_cost,
      profile.id
    );
    db.prepare(
      'INSERT INTO reward_redemptions (id, reward_id, profile_id, star_cost, status, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(newId(), reward.id, profile.id, reward.star_cost, status, nowIso());
    db.prepare(
      'INSERT INTO star_ledger (id, profile_id, delta, reason, source_type, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(newId(), profile.id, -reward.star_cost, `Redeemed: ${reward.title}`, 'reward', nowIso());
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  broadcastInvalidate(['profiles', 'rewards', 'stars', 'approvals']);
  res.json({ status });
});

routinesChoresRewardsRouter.get('/rewards/redemptions', (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT rr.*, r.title as reward_title, p.name as profile_name
       FROM reward_redemptions rr
       JOIN rewards r ON r.id = rr.reward_id
       JOIN profiles p ON p.id = rr.profile_id
       ORDER BY rr.created_at DESC LIMIT 30`
    )
    .all() as Record<string, unknown>[];

  const list: RewardRedemption[] = rows.map((r) => ({
    id: String(r.id),
    rewardId: String(r.reward_id),
    rewardTitle: String(r.reward_title),
    profileId: String(r.profile_id),
    profileName: String(r.profile_name),
    starCost: Number(r.star_cost),
    status: r.status as RewardRedemption['status'],
    createdAt: String(r.created_at),
  }));
  res.json(list);
});

routinesChoresRewardsRouter.post('/rewards/redemptions/:id/decide', (req, res) => {
  const { approve, pin } = req.body ?? {};
  if (!checkParentPinIfSet(pin)) {
    res.status(403).json({ error: 'Invalid Parent PIN' });
    return;
  }
  const db = getDb();
  const redemption = db
    .prepare('SELECT * FROM reward_redemptions WHERE id = ?')
    .get(req.params.id) as
    | { id: string; profile_id: string; star_cost: number; status: string }
    | undefined;
  if (!redemption || redemption.status !== 'pending') {
    res.status(404).json({ error: 'Pending redemption not found' });
    return;
  }

  if (approve) {
    db.prepare("UPDATE reward_redemptions SET status = 'approved' WHERE id = ?").run(redemption.id);
  } else {
    db.prepare("UPDATE reward_redemptions SET status = 'rejected' WHERE id = ?").run(redemption.id);
    db.prepare('UPDATE profiles SET star_balance = star_balance + ? WHERE id = ?').run(
      redemption.star_cost,
      redemption.profile_id
    );
    db.prepare(
      'INSERT INTO star_ledger (id, profile_id, delta, reason, source_type, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(newId(), redemption.profile_id, redemption.star_cost, 'Refunded reward request', 'reward', nowIso());
  }

  broadcastInvalidate(['profiles', 'rewards', 'stars', 'approvals']);
  res.json({ ok: true });
});

routinesChoresRewardsRouter.get('/stars/ledger', (req, res) => {
  const profileId = req.query.profileId ? String(req.query.profileId) : null;
  const rows = profileId
    ? (getDb()
        .prepare('SELECT * FROM star_ledger WHERE profile_id = ? ORDER BY created_at DESC LIMIT 50')
        .all(profileId) as Record<string, unknown>[])
    : (getDb()
        .prepare('SELECT * FROM star_ledger ORDER BY created_at DESC LIMIT 50')
        .all() as Record<string, unknown>[]);

  const entries: StarLedgerEntry[] = rows.map((r) => ({
    id: String(r.id),
    profileId: String(r.profile_id),
    delta: Number(r.delta),
    reason: String(r.reason),
    sourceType: r.source_type as StarLedgerEntry['sourceType'],
    createdAt: String(r.created_at),
  }));
  res.json(entries);
});
