import * as cheerio from 'cheerio';
import { mergeIngredients, parseIngredientLine, type ParsedIngredient } from '@family-os/shared';
import { getDb, newId, nowIso } from '../db/database.js';
import { broadcastInvalidate } from '../ws.js';

function parseIsoDurationMinutes(iso: unknown): number | null {
  if (typeof iso !== 'string') return null;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!match) return null;
  const hours = match[1] ? parseInt(match[1], 10) : 0;
  const mins = match[2] ? parseInt(match[2], 10) : 0;
  const total = hours * 60 + mins;
  return total > 0 ? total : null;
}

function findRecipeJsonLd(node: unknown): Record<string, unknown> | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRecipeJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const typeVal = obj['@type'];
    const isRecipe =
      typeVal === 'Recipe' ||
      (Array.isArray(typeVal) && typeVal.some((t) => String(t).toLowerCase() === 'recipe'));
    if (isRecipe) return obj;
    if (obj['@graph']) {
      return findRecipeJsonLd(obj['@graph']);
    }
  }
  return null;
}

function extractInstructions(raw: unknown): string[] {
  if (!raw) return [];
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const step of raw) {
      if (typeof step === 'string') {
        out.push(step.trim());
      } else if (step && typeof step === 'object') {
        const obj = step as Record<string, unknown>;
        if (typeof obj.text === 'string') out.push(obj.text.trim());
        else if (Array.isArray(obj.itemListElement)) {
          out.push(...extractInstructions(obj.itemListElement));
        }
      }
    }
    return out.filter(Boolean);
  }
  return [];
}

export async function scrapeRecipeFromUrl(url: string): Promise<{
  title: string;
  sourceUrl: string;
  imageUrl: string | null;
  prepMins: number | null;
  cookMins: number | null;
  servings: number;
  tags: string[];
  ingredients: ParsedIngredient[];
  instructions: string[];
}> {
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    if (res.status === 403 || res.status === 401 || res.status === 429) {
      throw new Error(
        `This website blocks automatic importing (HTTP ${res.status}). Copy the recipe and use the "Paste Text" tab instead.`
      );
    }
    throw new Error(`Could not fetch recipe URL (HTTP ${res.status})`);
  }
  const html = await res.text();
  const $ = cheerio.load(html);

  let foundNode: Record<string, unknown> | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (foundNode) return;
    const rawJson = $(el).contents().text().trim();
    if (!rawJson) return;
    try {
      const parsed = JSON.parse(rawJson);
      foundNode = findRecipeJsonLd(parsed);
    } catch {
      // Ignore non-standard JSON-LD blocks
    }
  });

  const recipeNode = foundNode as Record<string, unknown> | null;
  if (recipeNode) {
    const title = String(recipeNode.name || $('title').text() || 'Imported Recipe').trim();
    let imageUrl: string | null = null;
    if (typeof recipeNode.image === 'string') imageUrl = recipeNode.image;
    else if (Array.isArray(recipeNode.image) && typeof recipeNode.image[0] === 'string') {
      imageUrl = recipeNode.image[0];
    } else if (recipeNode.image && typeof (recipeNode.image as Record<string, unknown>).url === 'string') {
      imageUrl = String((recipeNode.image as Record<string, unknown>).url);
    }

    const yieldRaw = Array.isArray(recipeNode.recipeYield)
      ? String(recipeNode.recipeYield[0] ?? '4')
      : String(recipeNode.recipeYield ?? '4');
    const servingsMatch = yieldRaw.match(/\d+/);
    const servings = servingsMatch ? Math.max(1, parseInt(servingsMatch[0], 10)) : 4;

    const rawIngs = Array.isArray(recipeNode.recipeIngredient)
      ? recipeNode.recipeIngredient.map((x) => String(x))
      : [];
    const ingredients = rawIngs
      .map((line) => cheerio.load(`<span>${line}</span>`).text().trim())
      .filter(Boolean)
      .map(parseIngredientLine);

    const instructions = extractInstructions(recipeNode.recipeInstructions).map((step) =>
      cheerio.load(`<span>${step}</span>`).text().trim()
    );

    const keywordsRaw = typeof recipeNode.keywords === 'string' ? recipeNode.keywords.split(',') : [];
    const categoryRaw = Array.isArray(recipeNode.recipeCategory)
      ? recipeNode.recipeCategory.map(String)
      : recipeNode.recipeCategory
      ? [String(recipeNode.recipeCategory)]
      : [];
    const tags = [...new Set([...categoryRaw, ...keywordsRaw].map((t) => t.trim()).filter(Boolean))].slice(0, 8);

    return {
      title,
      sourceUrl: url,
      imageUrl,
      prepMins: parseIsoDurationMinutes(recipeNode.prepTime),
      cookMins: parseIsoDurationMinutes(recipeNode.cookTime),
      servings,
      tags,
      ingredients,
      instructions,
    };
  }

  // Fallback HTML heuristic extraction for blogs without Schema.org JSON-LD
  const title =
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('h1').first().text().trim() ||
    $('title').text().trim() ||
    'Imported Recipe';
  const imageUrl = $('meta[property="og:image"]').attr('content') || null;
  const fallbackIngs: string[] = [];
  $('li[class*="ingredient" i], .ingredients li, [data-ingredient]').each((_, li) => {
    const txt = $(li).text().replace(/\s+/g, ' ').trim();
    if (txt && txt.length < 180) fallbackIngs.push(txt);
  });
  const fallbackSteps: string[] = [];
  $('li[class*="instruction" i], li[class*="step" i], .instructions li, .directions li').each((_, li) => {
    const txt = $(li).text().replace(/\s+/g, ' ').trim();
    if (txt && txt.length > 10) fallbackSteps.push(txt);
  });

  return {
    title,
    sourceUrl: url,
    imageUrl,
    prepMins: null,
    cookMins: null,
    servings: 4,
    tags: [],
    ingredients: fallbackIngs.map(parseIngredientLine),
    instructions: fallbackSteps,
  };
}

export function parseRecipeFromText(rawText: string, explicitTitle?: string): {
  title: string;
  servings: number;
  ingredients: ParsedIngredient[];
  instructions: string[];
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let title = explicitTitle?.trim() || '';
  const ingredientLines: string[] = [];
  const instructionLines: string[] = [];
  let section: 'auto' | 'ingredients' | 'instructions' = 'auto';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lower = line.toLowerCase();

    if (/^(ingredients?|what you(?:'ll)? need)\s*:?$/i.test(lower)) {
      section = 'ingredients';
      continue;
    }
    if (/^(instructions?|directions?|steps?|method|preparation)\s*:?$/i.test(lower)) {
      section = 'instructions';
      continue;
    }

    if (!title && i === 0 && line.length < 90 && !/^(\d+[\.\)]|[•*\-])/.test(line)) {
      title = line;
      continue;
    }

    if (section === 'ingredients') {
      ingredientLines.push(line);
    } else if (section === 'instructions') {
      instructionLines.push(line.replace(/^\d+[\.\)]\s*/, ''));
    } else {
      // Auto-classify line: starts with fraction/number + unit or short bullet -> ingredient
      const looksLikeStep =
        /^\d+[\.\)]\s+[A-Z]/.test(line) ||
        (line.length > 75 && /\b(mix|stir|bake|cook|heat|whisk|pour|freeze|preheat|combine|add|serve)\b/i.test(line));
      if (looksLikeStep) {
        instructionLines.push(line.replace(/^\d+[\.\)]\s*/, ''));
      } else {
        ingredientLines.push(line);
      }
    }
  }

  return {
    title: title || 'Imported Recipe',
    servings: 4,
    ingredients: ingredientLines.map(parseIngredientLine).filter((x) => x.item),
    instructions: instructionLines,
  };
}

export function generateGroceryItemsFromMealRange(startDateKey: string, endDateKey: string): {
  addedCount: number;
  mergedCount: number;
  groceryListId: string;
} {
  const db = getDb();

  let groceryList = db
    .prepare("SELECT id FROM lists WHERE kind = 'grocery' ORDER BY created_at ASC LIMIT 1")
    .get() as { id: string } | undefined;

  if (!groceryList) {
    const newListId = newId();
    db.prepare('INSERT INTO lists (id, name, kind, icon, color, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      newListId,
      'Grocery List',
      'grocery',
      '🛒',
      '#34d399',
      nowIso()
    );
    groceryList = { id: newListId };
  }

  const plans = db
    .prepare(
      `SELECT mp.servings as plan_servings, r.title, r.servings as recipe_servings, r.ingredients_json
       FROM meal_plans mp
       JOIN recipes r ON r.id = mp.recipe_id
       WHERE mp.date_key >= ? AND mp.date_key <= ?`
    )
    .all(startDateKey, endDateKey) as {
    plan_servings: number;
    title: string;
    recipe_servings: number;
    ingredients_json: string;
  }[];

  const toMerge: { ingredient: ParsedIngredient; multiplier: number; sourceTitle: string }[] = [];
  for (const p of plans) {
    const mult = p.recipe_servings > 0 ? p.plan_servings / p.recipe_servings : 1;
    let parsedList: ParsedIngredient[] = [];
    try {
      parsedList = JSON.parse(p.ingredients_json);
    } catch {
      parsedList = [];
    }
    for (const ing of parsedList) {
      toMerge.push({ ingredient: ing, multiplier: mult, sourceTitle: p.title });
    }
  }

  const merged = mergeIngredients(toMerge);
  let addedCount = 0;
  let mergedCount = 0;

  const existingItems = db
    .prepare('SELECT id, text, quantity, unit FROM list_items WHERE list_id = ? AND checked = 0')
    .all(groceryList.id) as { id: string; text: string; quantity: number | null; unit: string }[];

  db.exec('BEGIN');
  try {
    for (const item of merged) {
      const match = existingItems.find(
        (ex) =>
          ex.text.toLowerCase() === item.item.toLowerCase() &&
          ex.unit.toLowerCase() === item.unit.toLowerCase()
      );
      if (match) {
        const nextQty =
          match.quantity !== null && item.quantity !== null
            ? Math.round((match.quantity + item.quantity) * 100) / 100
            : item.quantity ?? match.quantity;
        db.prepare('UPDATE list_items SET quantity = ?, source_note = ? WHERE id = ?').run(
          nextQty,
          item.sources.join(', '),
          match.id
        );
        mergedCount++;
      } else {
        db.prepare(
          `INSERT INTO list_items (id, list_id, text, quantity, unit, aisle, checked, source_note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
        ).run(
          newId(),
          groceryList.id,
          item.item,
          item.quantity,
          item.unit,
          item.aisle,
          item.sources.join(', '),
          nowIso()
        );
        addedCount++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  broadcastInvalidate(['lists']);
  return { addedCount, mergedCount, groceryListId: groceryList.id };
}
