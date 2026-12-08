export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: '001_initial_family_os_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        color TEXT NOT NULL DEFAULT '#38bdf8',
        avatar TEXT NOT NULL DEFAULT '🙂',
        star_balance INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS calendar_accounts (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        display_name TEXT NOT NULL,
        account_identifier TEXT NOT NULL,
        calendar_url TEXT,
        credentials_enc TEXT,
        sync_token TEXT,
        color TEXT NOT NULL DEFAULT '#38bdf8',
        default_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        read_only INTEGER NOT NULL DEFAULT 0,
        last_synced_at TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        account_id TEXT REFERENCES calendar_accounts(id) ON DELETE CASCADE,
        external_id TEXT,
        etag TEXT,
        remote_url TEXT,
        uid TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        all_day INTEGER NOT NULL DEFAULT 0,
        rrule TEXT,
        color TEXT,
        profile_ids_json TEXT NOT NULL DEFAULT '[]',
        category TEXT NOT NULL DEFAULT 'general',
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_start_end ON events(start_at, end_at);
      CREATE INDEX IF NOT EXISTS idx_events_account_ext ON events(account_id, external_id);

      CREATE TABLE IF NOT EXISTS routines (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        period TEXT NOT NULL DEFAULT 'morning',
        active_days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS routine_steps (
        id TEXT PRIMARY KEY,
        routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT '✨',
        timer_seconds INTEGER,
        star_value INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS routine_step_completions (
        step_id TEXT NOT NULL REFERENCES routine_steps(id) ON DELETE CASCADE,
        date_key TEXT NOT NULL,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        completed_at TEXT NOT NULL,
        PRIMARY KEY (step_id, date_key)
      );

      CREATE TABLE IF NOT EXISTS chores (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '🧹',
        frequency TEXT NOT NULL DEFAULT 'daily',
        days_of_week_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
        assigned_profile_ids_json TEXT NOT NULL DEFAULT '[]',
        current_rotation_index INTEGER NOT NULL DEFAULT 0,
        star_value INTEGER NOT NULL DEFAULT 2,
        requires_approval INTEGER NOT NULL DEFAULT 0,
        due_time TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chore_completions (
        id TEXT PRIMARY KEY,
        chore_id TEXT NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        date_key TEXT NOT NULL,
        star_value INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'approved',
        completed_at TEXT NOT NULL,
        UNIQUE(chore_id, profile_id, date_key)
      );

      CREATE TABLE IF NOT EXISTS rewards (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '🎁',
        star_cost INTEGER NOT NULL DEFAULT 10,
        requires_approval INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reward_redemptions (
        id TEXT PRIMARY KEY,
        reward_id TEXT NOT NULL REFERENCES rewards(id) ON DELETE CASCADE,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        star_cost INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS star_ledger (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        delta INTEGER NOT NULL,
        reason TEXT NOT NULL,
        source_type TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS recipes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        source_url TEXT,
        image_url TEXT,
        prep_mins INTEGER,
        cook_mins INTEGER,
        servings INTEGER NOT NULL DEFAULT 4,
        tags_json TEXT NOT NULL DEFAULT '[]',
        ingredients_json TEXT NOT NULL DEFAULT '[]',
        instructions_json TEXT NOT NULL DEFAULT '[]',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS meal_plans (
        id TEXT PRIMARY KEY,
        date_key TEXT NOT NULL,
        slot TEXT NOT NULL,
        recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
        custom_title TEXT,
        notes TEXT NOT NULL DEFAULT '',
        servings INTEGER NOT NULL DEFAULT 4,
        UNIQUE(date_key, slot)
      );

      CREATE TABLE IF NOT EXISTS lists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'custom',
        icon TEXT NOT NULL DEFAULT '📝',
        color TEXT NOT NULL DEFAULT '#38bdf8',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS list_items (
        id TEXT PRIMARY KEY,
        list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        quantity REAL,
        unit TEXT NOT NULL DEFAULT '',
        aisle TEXT,
        checked INTEGER NOT NULL DEFAULT 0,
        assigned_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
        source_note TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sticky_notes (
        id TEXT PRIMARY KEY,
        author_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
        content TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#fbbf24',
        pinned INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS countdowns (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        target_date TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT '🎉',
        is_annual_birthday INTEGER NOT NULL DEFAULT 0,
        birth_year INTEGER,
        color TEXT NOT NULL DEFAULT '#a78bfa'
      );

      CREATE TABLE IF NOT EXISTS media_items (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL DEFAULT 'upload',
        media_type TEXT NOT NULL DEFAULT 'photo',
        file_path TEXT NOT NULL UNIQUE,
        caption TEXT NOT NULL DEFAULT '',
        favorite INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS magic_imports (
        id TEXT PRIMARY KEY,
        source_type TEXT NOT NULL,
        title TEXT NOT NULL,
        raw_text TEXT NOT NULL DEFAULT '',
        image_path TEXT,
        extraction_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: '002_interconnected_devices',
    sql: `
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        device_type TEXT NOT NULL DEFAULT 'wall_display',
        room TEXT NOT NULL DEFAULT 'Household',
        user_agent TEXT NOT NULL DEFAULT '',
        online INTEGER NOT NULL DEFAULT 1,
        last_seen_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pairing_codes (
        code TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT
      );
    `,
  },
  {
    version: 3,
    name: '003_default_jules_cloud_ai',
    sql: `
      UPDATE settings SET value = 'jules_cloud' WHERE key = 'ai_provider' AND value = 'ollama';
      INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('ai_provider', 'jules_cloud', datetime('now'));
    `,
  },
  {
    version: 4,
    name: '004_adsterra_default_key',
    sql: `
      INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('adsterra_key', '7ce63db663421570602f2137dce34ffc', datetime('now'));
      INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('ads_enabled', 'true', datetime('now'));
    `,
  },
  {
    version: 5,
    name: '005_adsterra_familyosubg_key',
    sql: `
      INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('adsterra_key', '7619356db5566a575d8ecd616a2a494c', datetime('now'));
    `,
  },
  {
    version: 6,
    name: '006_stripe_live_links',
    sql: `
      INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('pro_checkout_url', 'https://buy.stripe.com/14AfZg2Mhbd11tW2Si1wY02', datetime('now'));
      INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('donation_url', 'https://donate.stripe.com/5kQ6oG9aF80P2y08cC1wY03', datetime('now'));
      INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('donation_label', 'Support FamilyOS', datetime('now'));
    `,
  },
  {
    version: 7,
    name: '007_default_warm_daylight',
    sql: `
      INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('theme_mode', 'light', datetime('now'));
    `,
  },
  {
    version: 8,
    name: '008_clean_test_seed_data',
    sql: `
      DELETE FROM list_items WHERE text IN ('1 can of beans', '1 beans', 'Beans', 'oranges', 'milk', 'eggs', 'avocados', 'salsa', 'avocado', 'tortillas', 'beans');
      DELETE FROM meal_plans WHERE custom_title = 'Tacos';
      DELETE FROM profiles WHERE LOWER(name) = 'everyone' AND (SELECT COUNT(*) FROM profiles) > 1;
    `,
  },
  {
    version: 9,
    name: '009_clear_preset_imap_creds',
    sql: `
      DELETE FROM settings WHERE key IN ('imap_user', 'imap_pass', 'imap_host', 'imap_enabled');
    `,
  },
  {
    version: 10,
    name: '010_disable_adsterra',
    sql: `
      INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('ads_enabled', 'false', datetime('now'));
      DELETE FROM settings WHERE key = 'adsterra_key';
    `,
  },
];
