import { z } from 'zod';
import { db } from '../data/db';
import { clearOldPersonalDefaults } from './settings';
import { FOODS } from '../data/foods';
import { normalizeFood, type FoodItem } from '../data/foodTypes';
import { toLocalDate } from '../domain/dates';
import { addNutrients, scaleNutrients } from '../domain/nutrition';
import { MEALS, ZERO, type FoodLog, type FoodSource, type Meal, type Nutrients, type SavedMeal, type SavedMealItem } from '../domain/types';

const now = () => new Date().toISOString();

export const nutrientsSchema = z.object({
  kcal: z.number().min(0).max(10000),
  protein: z.number().min(0).max(500),
  carbs: z.number().min(0).max(1500),
  fat: z.number().min(0).max(500),
  fiber: z.number().min(0).max(200),
  sugar: z.number().min(0).max(800),
  satFat: z.number().min(0).max(300),
  sodium: z.number().min(0).max(30000),
  iron: z.number().min(0).max(500),
  calcium: z.number().min(0).max(10000),
  potassium: z.number().min(0).max(20000),
  vitC: z.number().min(0).max(5000),
  // Newer micronutrients: older entries / backups may not have them.
  magnesium: z.number().min(0).max(10000).default(0),
  zinc: z.number().min(0).max(500).default(0),
  vitA: z.number().min(0).max(100000).default(0),
  folate: z.number().min(0).max(20000).default(0),
  vitB12: z.number().min(0).max(1000).default(0),
  vitD: z.number().min(0).max(1000).default(0),
});

const logSchema = z.object({
  meal: z.enum(MEALS),
  name: z.string().trim().min(1, 'Name is required').max(120),
  quantity: z.number().positive().max(100),
  unitLabel: z.string().trim().min(1).max(60),
  nutrients: nutrientsSchema,
  source: z.enum(['photo', 'search', 'barcode', 'quick', 'saved', 'plan']),
  kcalRange: z.object({ low: z.number().min(0), high: z.number().min(0) }).optional(),
});
export type NewLog = z.input<typeof logSchema>;

export async function addFoodLog(input: NewLog, date = toLocalDate()): Promise<FoodLog> {
  const p = logSchema.parse(input);
  const row: FoodLog = { id: crypto.randomUUID(), date, createdAt: now(), ...p };
  await db.foodLogs.add(row);
  return row;
}

export async function addFoodLogs(inputs: NewLog[], date = toLocalDate()): Promise<FoodLog[]> {
  const rows = inputs.map((i) => ({ id: crypto.randomUUID(), date, createdAt: now(), ...logSchema.parse(i) }) as FoodLog);
  await db.foodLogs.bulkAdd(rows);
  return rows;
}

export const deleteFoodLog = (id: string) => db.foodLogs.delete(id);

/** Corrects an entry's calories (e.g. to match its macros). */
export async function updateFoodLogKcal(id: string, kcal: number) {
  const row = await db.foodLogs.get(id);
  if (!row) throw new Error('Not found');
  if (!(kcal >= 0 && kcal <= 10000)) throw new Error('Calories out of range');
  await db.foodLogs.update(id, { nutrients: { ...row.nutrients, kcal }, kcalRange: undefined });
}

export async function updateFoodLogQuantity(id: string, quantity: number) {
  const row = await db.foodLogs.get(id);
  if (!row) throw new Error('Not found');
  if (!(quantity > 0 && quantity <= 100)) throw new Error('Quantity must be between 0 and 100');
  const factor = quantity / row.quantity;
  await db.foodLogs.update(id, {
    quantity,
    nutrients: scaleNutrients(row.nutrients, factor),
    kcalRange: row.kcalRange ? { low: Math.round(row.kcalRange.low * factor), high: Math.round(row.kcalRange.high * factor) } : undefined,
  });
}

/** Log `servings` of a database food. */
/**
 * Logs `servings` of a food (a fraction when logging by grams: grams ÷ serving grams).
 * When `gramsLabel` is given the entry is stored as 1 × "150 g" so later edits stay in grams.
 */
export function logFromFood(food: FoodItem, servings: number, meal: Meal, date = toLocalDate(), gramsLabel?: string) {
  const nutrients = scaleNutrients(food.per, servings);
  if (gramsLabel) return addFoodLog({ meal, name: food.name, quantity: 1, unitLabel: gramsLabel, nutrients, source: 'search' }, date);
  return addFoodLog({ meal, name: food.name, quantity: servings, unitLabel: food.serving.label, nutrients, source: 'search' }, date);
}

export function logQuick(meal: Meal, name: string, kcal: number, protein: number, carbs = 0, fat = 0, date = toLocalDate()) {
  return addFoodLog({ meal, name: name || 'Quick add', quantity: 1, unitLabel: 'entry', nutrients: { ...ZERO, kcal, protein, carbs, fat }, source: 'quick' }, date);
}

export async function allFoods(): Promise<FoodItem[]> {
  const mine = (await db.customFoods.toArray()).map((f) => ({ ...normalizeFood(f), mine: true }));
  const overridden = new Set(mine.map((m) => m.id));
  return [...mine, ...FOODS.filter((f) => !overridden.has(f.id))];
}

export async function saveCustomFood(food: Omit<FoodItem, 'id' | 'category'> & { id?: string; category?: FoodItem['category'] }) {
  const name = z.string().trim().min(1).max(80).parse(food.name);
  const { ai: _ai, ...rest } = food;
  void _ai;
  const row: FoodItem = { ...rest, name, id: food.id ?? `mine-${crypto.randomUUID()}`, category: food.category ?? 'home', mine: true, per: nutrientsSchema.parse(food.per) };
  await db.customFoods.put(row);
  return row;
}

/* ---------- saved meals ---------- */
export function mealTotals(m: Pick<SavedMeal, 'items'>): Nutrients {
  return m.items.reduce((acc, i) => addNutrients(acc, i.nutrients), { ...ZERO });
}

export async function saveMeal(name: string, items: SavedMealItem[]): Promise<SavedMeal> {
  const n = z.string().trim().min(1, 'Give the meal a name').max(60).parse(name);
  if (!items.length) throw new Error('A saved meal needs at least one item');
  const row: SavedMeal = { id: crypto.randomUUID(), name: n, items, createdAt: now() };
  await db.savedMeals.add(row);
  return row;
}

export function logSavedMeal(m: SavedMeal, meal: Meal, date = toLocalDate()) {
  const source: FoodSource = 'saved';
  return addFoodLogs(m.items.map((i) => ({ meal, name: i.name, quantity: i.quantity, unitLabel: i.unitLabel, nutrients: i.nutrients, source })), date);
}

const SEED_VERSION = 2;
const SEED_MEALS: { name: string; items: [string, number][] }[] = [
  { name: '2 boiled eggs', items: [['boiled-egg', 2]] },
  { name: 'Protein balls × 2', items: [['protein-ball-homemade', 2]] },
  { name: 'Hostel thali', items: [['hostel-thali-rice-sambar-poriyal-rasam-curd', 1]] },
  { name: 'Chapati × 3 + dal', items: [['chapati-homemade', 3], ['dal-toor-homemade', 1]] },
];

function seedMealItems(items: [string, number][]): SavedMealItem[] {
  return items.map(([id, qty]) => {
    const f = FOODS.find((x) => x.id === id);
    if (!f) throw new Error(`Seed food missing: ${id}`);
    return { name: f.name, quantity: qty, unitLabel: f.serving.label, nutrients: scaleNutrients(f.per, qty) };
  });
}

/**
 * Fresh installs start with no saved meals (everything is the user's own).
 * On upgrade (new SEED_VERSION) the default meals are recalculated with the corrected food values;
 * meals the user created are never touched. Idempotent.
 */
export async function seedDefaults() {
  const row = await db.settings.get('seeded');
  const version = row?.value === true ? 1 : typeof row?.value === 'number' ? row.value : 0;
  await clearOldPersonalDefaults();
  if (version >= SEED_VERSION) return;
  if (version === 0) {
    await db.settings.put({ key: 'seeded', value: SEED_VERSION });
    return;
  }
  await db.transaction('rw', db.savedMeals, db.settings, async () => {
    for (const m of SEED_MEALS) {
      const existing = await db.savedMeals.where('name').equals(m.name).first();
      if (!existing) continue; // only recalculates meals from older versions; never adds new ones
      await db.savedMeals.put({ id: existing?.id ?? crypto.randomUUID(), name: m.name, items: seedMealItems(m.items), createdAt: existing?.createdAt ?? now() });
    }
    await db.settings.put({ key: 'seeded', value: SEED_VERSION });
  });
}
