import type { GroceryAisle, ParsedIngredient } from './types.js';

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};

const UNIT_ALIASES: Record<string, string> = {
  tbsp: 'tbsp',
  tablespoon: 'tbsp',
  tablespoons: 'tbsp',
  tbs: 'tbsp',
  tsp: 'tsp',
  teaspoon: 'tsp',
  teaspoons: 'tsp',
  c: 'cup',
  cup: 'cup',
  cups: 'cup',
  oz: 'oz',
  ounce: 'oz',
  ounces: 'oz',
  lb: 'lb',
  lbs: 'lb',
  pound: 'lb',
  pounds: 'lb',
  g: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  ml: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  l: 'l',
  liter: 'l',
  liters: 'l',
  clove: 'clove',
  cloves: 'clove',
  can: 'can',
  cans: 'can',
  jar: 'jar',
  jars: 'jar',
  pkg: 'package',
  package: 'package',
  packages: 'package',
  bunch: 'bunch',
  bunches: 'bunch',
  slice: 'slice',
  slices: 'slice',
  pinch: 'pinch',
  stalk: 'stalk',
  stalks: 'stalk',
  head: 'head',
  heads: 'head',
};

const AISLE_KEYWORDS: { aisle: GroceryAisle; words: string[] }[] = [
  {
    aisle: 'Produce',
    words: [
      'onion', 'garlic', 'tomato', 'lettuce', 'spinach', 'kale', 'carrot', 'celery', 'potato',
      'sweet potato', 'avocado', 'lemon', 'lime', 'apple', 'banana', 'berry', 'berries',
      'strawberry', 'blueberry', 'cilantro', 'parsley', 'basil', 'ginger', 'pepper', 'bell pepper',
      'jalapeno', 'cucumber', 'zucchini', 'broccoli', 'cauliflower', 'mushroom', 'scallion',
      'green onion', 'shallot', 'cabbage', 'corn', 'asparagus', 'herbs', 'mint', 'thyme', 'rosemary',
    ],
  },
  {
    aisle: 'Meat & Seafood',
    words: [
      'chicken', 'beef', 'steak', 'pork', 'bacon', 'sausage', 'turkey', 'lamb', 'salmon',
      'shrimp', 'cod', 'tuna', 'tilapia', 'fish', 'ground beef', 'ground turkey', 'ham', 'prosciutto',
    ],
  },
  {
    aisle: 'Dairy & Eggs',
    words: [
      'milk', 'butter', 'egg', 'eggs', 'cheese', 'cheddar', 'mozzarella', 'parmesan', 'feta',
      'yogurt', 'greek yogurt', 'cream', 'heavy cream', 'sour cream', 'cream cheese', 'half and half',
    ],
  },
  {
    aisle: 'Bakery',
    words: [
      'bread', 'tortilla', 'tortillas', 'bun', 'buns', 'bagel', 'pita', 'naan', 'roll', 'rolls', 'croissant',
    ],
  },
  {
    aisle: 'Frozen',
    words: ['frozen', 'ice cream', 'peas', 'tater tots', 'puff pastry'],
  },
  {
    aisle: 'Spices & Condiments',
    words: [
      'salt', 'black pepper', 'cumin', 'paprika', 'chili powder', 'oregano', 'cinnamon', 'nutmeg',
      'turmeric', 'cayenne', 'garlic powder', 'onion powder', 'soy sauce', 'vinegar', 'mustard',
      'ketchup', 'mayo', 'mayonnaise', 'hot sauce', 'sriracha', 'honey', 'maple syrup', 'vanilla',
      'olive oil', 'sesame oil', 'vegetable oil', 'salsa', 'worcestershire', 'fish sauce',
    ],
  },
  {
    aisle: 'Pantry & Dry Goods',
    words: [
      'rice', 'pasta', 'spaghetti', 'noodle', 'noodles', 'flour', 'sugar', 'brown sugar',
      'baking powder', 'baking soda', 'oats', 'quinoa', 'beans', 'black beans', 'chickpeas',
      'lentils', 'broth', 'stock', 'tomato paste', 'diced tomatoes', 'crushed tomatoes',
      'coconut milk', 'peanut butter', 'almond', 'walnut', 'pecan', 'breadcrumbs', 'panko',
    ],
  },
  {
    aisle: 'Beverages',
    words: ['juice', 'coffee', 'tea', 'sparkling water', 'soda', 'wine'],
  },
];

export function classifyAisle(itemText: string): GroceryAisle {
  const lower = itemText.toLowerCase();
  for (const group of AISLE_KEYWORDS) {
    if (group.words.some((w) => lower.includes(w))) {
      return group.aisle;
    }
  }
  return 'Household & Other';
}

function parseNumericToken(token: string): number | null {
  let cleaned = token.trim();
  for (const [glyph, val] of Object.entries(UNICODE_FRACTIONS)) {
    if (cleaned === glyph) return val;
    if (cleaned.endsWith(glyph)) {
      const whole = parseFloat(cleaned.slice(0, -1).trim());
      return Number.isFinite(whole) ? whole + val : val;
    }
  }
  if (/^\d+\s+\d+\/\d+$/.test(cleaned)) {
    const [wholeStr, fracStr] = cleaned.split(/\s+/);
    const [num, den] = fracStr.split('/').map(Number);
    if (den !== 0) return Number(wholeStr) + num / den;
  }
  if (/^\d+\/\d+$/.test(cleaned)) {
    const [num, den] = cleaned.split('/').map(Number);
    if (den !== 0) return num / den;
  }
  if (/^\d+(\.\d+)?-\d+(\.\d+)?$/.test(cleaned)) {
    const [low, high] = cleaned.split('-').map(Number);
    return (low + high) / 2;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseIngredientLine(rawLine: string): ParsedIngredient {
  const raw = rawLine.replace(/^[\s•*\-–]+/, '').trim();
  if (!raw) {
    return { raw: '', quantity: null, unit: '', item: '', aisle: 'Household & Other' };
  }

  // Strip parenthetical weight notes like "(14.5 oz)" only after capturing main tokens
  const qtyMatch = raw.match(
    /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?(?:\s*[¼½¾⅓⅔⅛⅜⅝⅞])?|[¼½¾⅓⅔⅛⅜⅝⅞]|\d+-\d+)\s*(.*)$/
  );

  let quantity: number | null = null;
  let remainder = raw;

  if (qtyMatch) {
    quantity = parseNumericToken(qtyMatch[1]);
    remainder = qtyMatch[2].trim();
  }

  // Check if first word of remainder is a known unit
  let unit = '';
  const unitMatch = remainder.match(/^([a-zA-Z]+)\.?\s+(.*)$/);
  if (unitMatch) {
    const candidate = unitMatch[1].toLowerCase();
    if (UNIT_ALIASES[candidate]) {
      unit = UNIT_ALIASES[candidate];
      remainder = unitMatch[2].trim();
    }
  }

  // Clean trailing prep instructions after comma (e.g. "yellow onion, finely diced")
  const itemClean = remainder
    .replace(/\([^)]*\)/g, '')
    .split(',')[0]
    .replace(/\b(finely|freshly|roughly|thinly|chopped|diced|minced|sliced|grated|peeled|optional|to taste)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const item = itemClean || remainder;
  return {
    raw,
    quantity: quantity !== null ? Math.round(quantity * 100) / 100 : null,
    unit,
    item,
    aisle: classifyAisle(item),
  };
}

export function normalizeItemKey(item: string, unit: string): string {
  const singular = item
    .toLowerCase()
    .trim()
    .replace(/ies$/, 'y')
    .replace(/oes$/, 'o')
    .replace(/s$/, '');
  return `${singular}::${unit.toLowerCase()}`;
}

export function mergeIngredients(
  ingredients: { ingredient: ParsedIngredient; multiplier?: number; sourceTitle?: string }[]
): (ParsedIngredient & { sources: string[] })[] {
  const map = new Map<string, ParsedIngredient & { sources: string[] }>();

  for (const entry of ingredients) {
    const mult = entry.multiplier ?? 1;
    const ing = entry.ingredient;
    if (!ing.item) continue;
    const key = normalizeItemKey(ing.item, ing.unit);
    const scaledQty = ing.quantity !== null ? Math.round(ing.quantity * mult * 100) / 100 : null;
    const existing = map.get(key);
    if (existing) {
      if (existing.quantity !== null && scaledQty !== null) {
        existing.quantity = Math.round((existing.quantity + scaledQty) * 100) / 100;
      } else if (scaledQty !== null) {
        existing.quantity = scaledQty;
      }
      if (entry.sourceTitle && !existing.sources.includes(entry.sourceTitle)) {
        existing.sources.push(entry.sourceTitle);
      }
    } else {
      map.set(key, {
        ...ing,
        quantity: scaledQty,
        sources: entry.sourceTitle ? [entry.sourceTitle] : [],
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.aisle.localeCompare(b.aisle) || a.item.localeCompare(b.item));
}
