import { z } from 'zod';
import { db } from '../data/db';
import { FOODS } from '../data/foods';
import type { FoodItem } from '../data/foodTypes';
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
});

const logSchema = z.object({
  meal: z.enum(MEALS),
  name: z.string().trim().min(1, 'Name is required').max(120),
  quantity: z.number().positive().max(100),
  unitLabel: z.string().trim().min(1).max(60),
  nutrients: nutrientsSchema,
  source: z.enum(['photo', 'search', 'barcode', 'quick', 'saved']),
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
export function logFromFood(food: FoodItem, servings: number, meal: Meal, date = toLocalDate()) {
  return addFoodLog({ meal, name: food.name, quantity: servings, unitLabel: food.serving.label, nutrients: scaleNutrients(food.per, servings), source: 'search' }, date);
}

export function logQuick(meal: Meal, name: string, kcal: number, protein: number, carbs = 0, fat = 0, date = toLocalDate()) {
  return addFoodLog({ meal, name: name || 'Quick add', quantity: 1, unitLabel: 'entry', nutrients: { ...ZERO, kcal, protein, carbs, fat }, source: 'quick' }, date);
}

export async function allFoods(): Promise<FoodItem[]> {
  const mine = await db.customFoods.toArray();
  const overridden = new Set(mine.map((m) => m.id));
  return [...mine, ...FOODS.filter((f) => !overridden.has(f.id))];
}

export async function saveCustomFood(food: Omit<FoodItem, 'id' | 'category'> & { id?: string }) {
  const name = z.string().trim().min(1).max(80).parse(food.name);
  const row: FoodItem = { ...food, name, id: food.id ?? `mine-${crypto.randomUUID()}`, category: 'mine', per: nutrientsSchema.parse(food.per) };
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

/** First launch: saved meals matching Subinesh's food preferences. Idempotent. */
export async function seedDefaults() {
  const done = await db.settings.get('seeded');
  if (done) return;
  const byId = (id: string) => FOODS.find((f) => f.id === id)!;
  const item = (id: string, qty: number): SavedMealItem => {
    const f = byId(id);
    return { name: f.name, quantity: qty, unitLabel: f.serving.label, nutrients: scaleNutrients(f.per, qty) };
  };
  await db.transaction('rw', db.savedMeals, db.settings, async () => {
    await db.savedMeals.bulkAdd([
      { id: crypto.randomUUID(), name: '2 boiled eggs', items: [item('boiled-egg', 2)], createdAt: now() },
      { id: crypto.randomUUID(), name: 'Protein balls × 2', items: [item('protein-ball-homemade', 2)], createdAt: now() },
      { id: crypto.randomUUID(), name: 'Hostel thali', items: [item('hostel-thali-rice-dal-poriyal-curd', 1)], createdAt: now() },
      { id: crypto.randomUUID(), name: 'Chapati × 3 + dal', items: [item('chapati', 3), item('dal-toor', 1)], createdAt: now() },
    ]);
    await db.settings.put({ key: 'seeded', value: true });
  });
}
