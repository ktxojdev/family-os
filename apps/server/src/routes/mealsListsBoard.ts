import { Router } from 'express';
import {
  classifyAisle,
  parseIngredientLine,
  type CountdownEvent,
  type MealPlanEntry,
  type Recipe,
  type StickyNote,
  type TaskList,
  type TaskListItem,
} from '@family-os/shared';
import { getDb, newId, nowIso } from '../db/database.js';
import {
  generateGroceryItemsFromMealRange,
  parseRecipeFromText,
  scrapeRecipeFromUrl,
} from '../services/recipes.js';
import { broadcastInvalidate } from '../ws.js';

export const mealsListsBoardRouter = Router();

// ---- RECIPES ----
mealsListsBoardRouter.get('/recipes', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM recipes ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];
  const recipes: Recipe[] = rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    sourceUrl: (r.source_url as string) || null,
    imageUrl: (r.image_url as string) || null,
    prepMins: r.prep_mins !== null ? Number(r.prep_mins) : null,
    cookMins: r.cook_mins !== null ? Number(r.cook_mins) : null,
    servings: Number(r.servings || 4),
    tags: JSON.parse(String(r.tags_json || '[]')),
    ingredients: JSON.parse(String(r.ingredients_json || '[]')),
    instructions: JSON.parse(String(r.instructions_json || '[]')),
    notes: String(r.notes || ''),
    createdAt: String(r.created_at),
  }));
  res.json(recipes);
});

mealsListsBoardRouter.post('/recipes/scrape', async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    if (!url) {
      res.status(400).json({ error: 'Recipe URL is required' });
      return;
    }
    const scraped = await scrapeRecipeFromUrl(url);
    const id = newId();
    getDb()
      .prepare(
        `INSERT INTO recipes
         (id, title, source_url, image_url, prep_mins, cook_mins, servings, tags_json, ingredients_json, instructions_json, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)`
      )
      .run(
        id,
        scraped.title,
        scraped.sourceUrl,
        scraped.imageUrl,
        scraped.prepMins,
        scraped.cookMins,
        scraped.servings,
        JSON.stringify(scraped.tags),
        JSON.stringify(scraped.ingredients),
        JSON.stringify(scraped.instructions),
        nowIso()
      );
    broadcastInvalidate(['recipes']);
    res.json({ id, ...scraped });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

mealsListsBoardRouter.post('/recipes/parse-text', (req, res) => {
  const rawText = String(req.body?.text || '').trim();
  const explicitTitle = String(req.body?.title || '').trim();
  if (!rawText) {
    res.status(400).json({ error: 'Recipe text is required' });
    return;
  }
  const parsed = parseRecipeFromText(rawText, explicitTitle);
  const id = newId();
  getDb()
    .prepare(
      `INSERT INTO recipes
       (id, title, servings, tags_json, ingredients_json, instructions_json, notes, created_at)
       VALUES (?, ?, ?, '[]', ?, ?, '', ?)`
    )
    .run(
      id,
      parsed.title,
      parsed.servings,
      JSON.stringify(parsed.ingredients),
      JSON.stringify(parsed.instructions),
      nowIso()
    );
  broadcastInvalidate(['recipes']);
  res.json({ id, ...parsed });
});

mealsListsBoardRouter.post('/recipes', (req, res) => {
  const {
    title,
    sourceUrl = null,
    imageUrl = null,
    prepMins = null,
    cookMins = null,
    servings = 4,
    tags = [],
    ingredientLines = [],
    ingredients,
    instructions = [],
    notes = '',
  } = req.body ?? {};
  if (!title?.trim()) {
    res.status(400).json({ error: 'Recipe title required' });
    return;
  }
  const parsedIngredients = Array.isArray(ingredients)
    ? ingredients
    : (Array.isArray(ingredientLines) ? ingredientLines : [])
        .map((l: string) => parseIngredientLine(String(l)))
        .filter((i) => i.item);

  const id = newId();
  getDb()
    .prepare(
      `INSERT INTO recipes
       (id, title, source_url, image_url, prep_mins, cook_mins, servings, tags_json, ingredients_json, instructions_json, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      title.trim(),
      sourceUrl,
      imageUrl,
      prepMins ? Number(prepMins) : null,
      cookMins ? Number(cookMins) : null,
      Number(servings) || 4,
      JSON.stringify(tags),
      JSON.stringify(parsedIngredients),
      JSON.stringify(instructions),
      notes,
      nowIso()
    );
  broadcastInvalidate(['recipes']);
  res.json({ id });
});

mealsListsBoardRouter.delete('/recipes/:id', (req, res) => {
  getDb().prepare('DELETE FROM recipes WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['recipes', 'meals']);
  res.json({ ok: true });
});

// ---- MEAL PLANNER ----
mealsListsBoardRouter.get('/meals', (req, res) => {
  const start = String(req.query.start || '2000-01-01');
  const end = String(req.query.end || '2099-12-31');
  const rows = getDb()
    .prepare(
      `SELECT mp.*, r.title as recipe_title, r.image_url as recipe_image_url
       FROM meal_plans mp
       LEFT JOIN recipes r ON r.id = mp.recipe_id
       WHERE mp.date_key >= ? AND mp.date_key <= ?
       ORDER BY mp.date_key ASC`
    )
    .all(start, end) as Record<string, unknown>[];

  const entries: MealPlanEntry[] = rows.map((r) => ({
    id: String(r.id),
    dateKey: String(r.date_key),
    slot: r.slot as MealPlanEntry['slot'],
    recipeId: (r.recipe_id as string) || null,
    customTitle: (r.custom_title as string) || null,
    recipeTitle: (r.recipe_title as string) || null,
    recipeImageUrl: (r.recipe_image_url as string) || null,
    notes: String(r.notes || ''),
    servings: Number(r.servings || 4),
  }));
  res.json(entries);
});

mealsListsBoardRouter.post('/meals', (req, res) => {
  const { dateKey, slot, recipeId = null, customTitle = null, notes = '', servings = 4 } = req.body ?? {};
  if (!dateKey || !slot || (!recipeId && !customTitle?.trim())) {
    res.status(400).json({ error: 'dateKey, slot, and either recipeId or customTitle required' });
    return;
  }
  const id = newId();
  getDb()
    .prepare(
      `INSERT INTO meal_plans (id, date_key, slot, recipe_id, custom_title, notes, servings)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(date_key, slot) DO UPDATE SET
         recipe_id = excluded.recipe_id,
         custom_title = excluded.custom_title,
         notes = excluded.notes,
         servings = excluded.servings`
    )
    .run(id, dateKey, slot, recipeId || null, customTitle?.trim() || null, notes, Number(servings) || 4);
  broadcastInvalidate(['meals']);
  res.json({ ok: true });
});

mealsListsBoardRouter.delete('/meals/:id', (req, res) => {
  getDb().prepare('DELETE FROM meal_plans WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['meals']);
  res.json({ ok: true });
});

mealsListsBoardRouter.post('/meals/generate-groceries', (req, res) => {
  const { startDateKey, endDateKey } = req.body ?? {};
  if (!startDateKey || !endDateKey) {
    res.status(400).json({ error: 'startDateKey and endDateKey required' });
    return;
  }
  const result = generateGroceryItemsFromMealRange(startDateKey, endDateKey);
  res.json(result);
});

// ---- LISTS & GROCERIES ----
mealsListsBoardRouter.get('/lists', (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT l.*,
              COUNT(li.id) as item_count,
              SUM(CASE WHEN li.checked = 0 AND li.id IS NOT NULL THEN 1 ELSE 0 END) as unchecked_count
       FROM lists l
       LEFT JOIN list_items li ON li.list_id = l.id
       GROUP BY l.id
       ORDER BY CASE WHEN l.kind = 'grocery' THEN 0 WHEN l.kind = 'todo' THEN 1 ELSE 2 END, l.created_at ASC`
    )
    .all() as Record<string, unknown>[];

  const lists: TaskList[] = rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    kind: r.kind as TaskList['kind'],
    icon: String(r.icon),
    color: String(r.color),
    itemCount: Number(r.item_count || 0),
    uncheckedCount: Number(r.unchecked_count || 0),
    createdAt: String(r.created_at),
  }));
  res.json(lists);
});

mealsListsBoardRouter.post('/lists', (req, res) => {
  const { name, kind = 'custom', icon = '📝', color = '#38bdf8' } = req.body ?? {};
  if (!name?.trim()) {
    res.status(400).json({ error: 'List name required' });
    return;
  }
  const id = newId();
  getDb()
    .prepare('INSERT INTO lists (id, name, kind, icon, color, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, name.trim(), kind, icon, color, nowIso());
  broadcastInvalidate(['lists']);
  res.json({ id });
});

mealsListsBoardRouter.delete('/lists/:id', (req, res) => {
  getDb().prepare('DELETE FROM lists WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['lists']);
  res.json({ ok: true });
});

mealsListsBoardRouter.get('/lists/:id/items', (req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM list_items WHERE list_id = ? ORDER BY checked ASC, created_at DESC')
    .all(req.params.id) as Record<string, unknown>[];
  const items: TaskListItem[] = rows.map((r) => ({
    id: String(r.id),
    listId: String(r.list_id),
    text: String(r.text),
    quantity: r.quantity !== null ? Number(r.quantity) : null,
    unit: String(r.unit || ''),
    aisle: (r.aisle as TaskListItem['aisle']) || null,
    checked: Boolean(r.checked),
    assignedProfileId: (r.assigned_profile_id as string) || null,
    sourceNote: (r.source_note as string) || null,
    createdAt: String(r.created_at),
  }));
  res.json(items);
});

mealsListsBoardRouter.post('/lists/:id/items', (req, res) => {
  const { text, assignedProfileId = null } = req.body ?? {};
  if (!text?.trim()) {
    res.status(400).json({ error: 'Item text required' });
    return;
  }
  const db = getDb();
  const list = db.prepare('SELECT kind FROM lists WHERE id = ?').get(req.params.id) as
    | { kind: string }
    | undefined;
  if (!list) {
    res.status(404).json({ error: 'List not found' });
    return;
  }

  let itemText = text.trim();
  let quantity: number | null = null;
  let unit = '';
  let aisle: string | null = null;

  if (list.kind === 'grocery') {
    const parsed = parseIngredientLine(itemText);
    itemText = parsed.item || itemText;
    quantity = parsed.quantity;
    unit = parsed.unit;
    aisle = req.body?.aisle || parsed.aisle || classifyAisle(itemText);
  }

  const id = newId();
  db.prepare(
    `INSERT INTO list_items (id, list_id, text, quantity, unit, aisle, checked, assigned_profile_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(id, req.params.id, itemText, quantity, unit, aisle, assignedProfileId, nowIso());
  broadcastInvalidate(['lists']);
  res.json({ id });
});

mealsListsBoardRouter.patch('/lists/items/:itemId', (req, res) => {
  const { checked, text } = req.body ?? {};
  const db = getDb();
  const row = db.prepare('SELECT checked, text FROM list_items WHERE id = ?').get(req.params.itemId) as
    | { checked: number; text: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  db.prepare('UPDATE list_items SET checked = ?, text = ? WHERE id = ?').run(
    checked !== undefined ? (checked ? 1 : 0) : row.checked,
    String(text?.trim() || row.text),
    req.params.itemId
  );
  broadcastInvalidate(['lists']);
  res.json({ ok: true });
});

mealsListsBoardRouter.delete('/lists/items/:itemId', (req, res) => {
  getDb().prepare('DELETE FROM list_items WHERE id = ?').run(req.params.itemId);
  broadcastInvalidate(['lists']);
  res.json({ ok: true });
});

mealsListsBoardRouter.post('/lists/:id/clear-checked', (req, res) => {
  getDb().prepare('DELETE FROM list_items WHERE list_id = ? AND checked = 1').run(req.params.id);
  broadcastInvalidate(['lists']);
  res.json({ ok: true });
});

// ---- STICKY NOTES & COUNTDOWNS ----
mealsListsBoardRouter.get('/notes', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM sticky_notes ORDER BY pinned DESC, updated_at DESC')
    .all() as Record<string, unknown>[];
  const notes: StickyNote[] = rows.map((r) => ({
    id: String(r.id),
    authorProfileId: (r.author_profile_id as string) || null,
    content: String(r.content),
    color: String(r.color),
    pinned: Boolean(r.pinned),
    updatedAt: String(r.updated_at),
  }));
  res.json(notes);
});

mealsListsBoardRouter.post('/notes', (req, res) => {
  const { content, color = '#fbbf24', authorProfileId = null, pinned = false } = req.body ?? {};
  if (!content?.trim()) {
    res.status(400).json({ error: 'Note content required' });
    return;
  }
  const id = newId();
  getDb()
    .prepare(
      'INSERT INTO sticky_notes (id, author_profile_id, content, color, pinned, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(id, authorProfileId, content.trim(), color, pinned ? 1 : 0, nowIso());
  broadcastInvalidate(['notes']);
  res.json({ id });
});

mealsListsBoardRouter.delete('/notes/:id', (req, res) => {
  getDb().prepare('DELETE FROM sticky_notes WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['notes']);
  res.json({ ok: true });
});

mealsListsBoardRouter.get('/countdowns', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM countdowns ORDER BY target_date ASC')
    .all() as Record<string, unknown>[];
  const list: CountdownEvent[] = rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    targetDate: String(r.target_date),
    icon: String(r.icon),
    isAnnualBirthday: Boolean(r.is_annual_birthday),
    birthYear: r.birth_year !== null ? Number(r.birth_year) : null,
    color: String(r.color),
  }));
  res.json(list);
});

mealsListsBoardRouter.post('/countdowns', (req, res) => {
  const {
    title,
    targetDate,
    icon = '🎉',
    isAnnualBirthday = false,
    birthYear = null,
    color = '#a78bfa',
  } = req.body ?? {};
  if (!title?.trim() || !targetDate) {
    res.status(400).json({ error: 'title and targetDate required' });
    return;
  }
  const id = newId();
  getDb()
    .prepare(
      'INSERT INTO countdowns (id, title, target_date, icon, is_annual_birthday, birth_year, color) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      id,
      title.trim(),
      targetDate,
      icon,
      isAnnualBirthday ? 1 : 0,
      birthYear ? Number(birthYear) : null,
      color
    );
  broadcastInvalidate(['countdowns']);
  res.json({ id });
});

mealsListsBoardRouter.delete('/countdowns/:id', (req, res) => {
  getDb().prepare('DELETE FROM countdowns WHERE id = ?').run(req.params.id);
  broadcastInvalidate(['countdowns']);
  res.json({ ok: true });
});
