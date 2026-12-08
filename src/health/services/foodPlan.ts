import { z } from 'zod';
import { db } from '../data/db';
import { FOODS } from '../data/foods';
import type { FoodItem } from '../data/foodTypes';
import { toLocalDate } from '../domain/dates';
import { addNutrients, fromPer100, sanitizePer100, scaleNutrients } from '../domain/nutrition';
import { searchFoods } from '../domain/search';
import { MEALS, ZERO, type Meal, type Nutrients } from '../domain/types';
import { addFoodLogs, allFoods } from './food';
import { askGemini, toNutrients, VisionError, type AnalyzeOptions } from './vision';

// ---------------------------------------------------------------- model

export interface PlanItem {
  name: string;
  /** As written in the plan, e.g. "3 idli", "1 cup". */
  amount: string;
  grams: number;
  nutrients: Nutrients;
  /** How the numbers were found: our recipe-calculated food list, or Gemini's per-100 g values. */
  basis: 'food-list' | 'gemini';
  foodName?: string;
}
export interface PlanMeal { meal: Meal; time?: string; items: PlanItem[] }
export interface PlanDay {
  label: string;
  /** 1 = Monday … 7 = Sunday. Empty = every day. */
  weekdays: number[];
  meals: PlanMeal[];
}
export interface FoodPlan { name: string; notes?: string; importedAt: string; days: PlanDay[] }

export const PLAN_KEY = 'foodPlan';

const nutr = z.record(z.string(), z.number()).transform((r) => ({ ...ZERO, ...r }) as Nutrients);
const planSchema = z.object({
  name: z.string().min(1).max(80),
  notes: z.string().max(1000).optional(),
  importedAt: z.string(),
  days: z
    .array(
      z.object({
        label: z.string().min(1).max(40),
        weekdays: z.array(z.number().int().min(1).max(7)).max(7),
        meals: z.array(
          z.object({
            meal: z.enum(MEALS),
            time: z.string().max(20).optional(),
            items: z.array(
              z.object({
                name: z.string().min(1).max(100),
                amount: z.string().max(60),
                grams: z.number().min(0).max(3000),
                nutrients: nutr,
                basis: z.enum(['food-list', 'gemini']),
                foodName: z.string().max(100).optional(),
              }),
            ).max(30),
          }),
        ).max(12),
      }),
    )
    .min(1)
    .max(14),
});

export async function getPlan(): Promise<FoodPlan | null> {
  const row = await db.settings.get(PLAN_KEY);
  if (!row?.value) return null;
  const p = planSchema.safeParse(row.value);
  return p.success ? (p.data as FoodPlan) : null;
}
export async function savePlan(plan: FoodPlan) {
  await db.settings.put({ key: PLAN_KEY, value: planSchema.parse(plan) });
}
export async function removePlan() {
  await db.settings.delete(PLAN_KEY);
}

/** The plan day that applies to a date: a day listing that weekday, else an every-day entry, else day 1. */
export function planDayForDate(plan: FoodPlan, weekday: number): PlanDay | undefined {
  return plan.days.find((d) => d.weekdays.includes(weekday)) ?? plan.days.find((d) => d.weekdays.length === 0) ?? (plan.days.length === 1 ? plan.days[0] : undefined);
}

export const mealTotal = (m: PlanMeal) => m.items.reduce((a, i) => addNutrients(a, i.nutrients), { ...ZERO });
export const dayTotal = (d: PlanDay) => d.meals.reduce((a, m) => addNutrients(a, mealTotal(m)), { ...ZERO });

export async function logPlannedMeal(m: PlanMeal, date = toLocalDate()) {
  return addFoodLogs(
    m.items.map((i) => ({ meal: m.meal, name: i.name, quantity: 1, unitLabel: i.amount || `${Math.round(i.grams)} g`, nutrients: i.nutrients, source: 'plan' as const })),
    date,
  );
}

// ---------------------------------------------------------------- matching to our food list

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['plain', 'homemade', 'home', 'made', 'fresh', 'cooked', 'boiled', 'a', 'of', 'with', 'the', 'and', 'small', 'medium', 'large', 'cup', 'bowl', 'katori']);
const words = (s: string) => norm(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w));

/**
 * Finds the same food in our recipe-calculated list. Only a confident match counts: every meaningful word
 * of the plan's item must appear in the food's name or aliases (so "egg white" never becomes "boiled egg").
 * Homemade versions win over hotel ones — a diet plan is home food unless it says otherwise.
 */
export function matchFood(name: string, foods: readonly FoodItem[] = FOODS): FoodItem | undefined {
  const singular = (w: string) => (w.length > 3 ? w.replace(/(es|s)$/, '') : w);
  const want = words(name).map(singular);
  if (!want.length) return undefined;
  const pool = new Map<string, FoodItem>();
  for (const q of [name, want.join(' ')]) for (const f of searchFoods(foods, q, 'all', 15)) pool.set(f.id, f);
  const covers = (f: FoodItem) => {
    const hay = new Set([...words(f.name), ...f.aliases.flatMap(words)].map(singular));
    return want.every((w) => hay.has(w));
  };
  const hits = [...pool.values()].filter(covers);
  // Exact name first ("Curd" → Curd, not Curd rice), then homemade, then basics.
  const key = want.join(' ');
  const same = (s: string) => words(s).map(singular).join(' ') === key;
  const exact = hits.filter((f) => same(f.name) || f.aliases.some(same));
  // Otherwise the closest name (fewest extra words: "rice" → Steamed rice, never Curd rice by chance).
  const extra = (f: FoodItem) => words(f.name).length - want.length;
  const rank = (l: FoodItem[]) => {
    const best = Math.min(...l.map(extra));
    const top = l.filter((f) => extra(f) === best);
    return top.find((f) => f.category === 'home') ?? top.find((f) => f.category === 'basic') ?? top[0];
  };
  return exact.length ? rank(exact) : hits.length ? rank(hits) : undefined;
}

/** Nutrients for `grams` of a food from our list (its values are per serving). */
export function nutrientsFor(food: FoodItem, grams: number, count?: number): { grams: number; nutrients: Nutrients } {
  if (count && count > 0 && (!grams || grams <= 0)) return { grams: food.serving.grams * count, nutrients: scaleNutrients(food.per, count) };
  if (food.serving.grams > 0 && grams > 0) return { grams, nutrients: scaleNutrients(food.per, grams / food.serving.grams) };
  return { grams: food.serving.grams, nutrients: food.per };
}

// ---------------------------------------------------------------- reading a plan with Gemini

const NUTR_JSON = '{"kcal":0,"protein":0,"carbs":0,"fat":0,"fiber":0,"sugar":0,"saturated_fat":0,"sodium_mg":0,"potassium_mg":0,"calcium_mg":0,"iron_mg":0,"magnesium_mg":0,"zinc_mg":0,"vitamin_a_ug":0,"vitamin_c_mg":0,"vitamin_d_ug":0,"vitamin_b12_ug":0,"folate_ug":0}';

export const PLAN_PROMPT = `You read diet / meal plans (often from a dietitian or coach, often Indian food).
Extract the plan exactly as written. Rules:
- "days": one entry per distinct day in the plan. If the same menu is for every day, return ONE day with "weekdays": [].
  Otherwise set "weekdays" with 1=Monday … 7=Sunday (e.g. "Mon/Thu" → [1,4]). "label" is a short name ("Monday", "Day 1", "Training day").
- Map every meal slot to one of: "breakfast", "lunch", "snack", "dinner". Early morning, mid-morning, evening, pre-workout, post-workout and bedtime are "snack". Keep the plan's time if given.
- For each item: "name" (the food, e.g. "Idli", "Toor dal", "Boiled egg"), "amount" as written ("3 pieces", "1 cup", "150 g"),
  "grams": the weight as eaten (convert cups/bowls/pieces using typical Indian sizes: 1 idli ≈ 40 g, 1 chapati ≈ 40 g, 1 cup cooked rice ≈ 160 g, 1 katori dal ≈ 150 g, 1 egg ≈ 50 g, 1 glass ≈ 250 ml),
  "count" when the amount is a number of pieces (else 0), and "per_100g": nutrients per 100 g as eaten (home cooking, including oil and salt), from IFCT 2017 / USDA. Vitamin A as µg RAE, folate as µg DFE.
- If the plan offers alternatives ("A or B"), use the first and mention the others in "notes". Skip water, plain tea/coffee without sugar and milk only if they are listed as optional.
- Calories must agree with the macros (4 kcal/g protein and carbs, 9 kcal/g fat).
Respond ONLY with JSON:
{"name":"short plan title","notes":"","days":[{"label":"","weekdays":[],"meals":[{"meal":"breakfast","time":"","items":[{"name":"","amount":"","grams":0,"count":0,"per_100g":${NUTR_JSON}}]}]}]}
If this is not a food plan, return {"days":[]}.`;

const num = z.coerce.number().min(0).max(100000).catch(0);
const rawItem = z.object({ name: z.string().trim().min(1).max(100), amount: z.string().max(60).catch(''), grams: num, count: num.optional(), per_100g: z.record(z.string(), z.unknown()).catch({}) });
const rawMeal = z.object({ meal: z.string().catch('snack'), time: z.string().max(20).optional().catch(undefined), items: z.array(z.unknown()).max(40).catch([]) });
const rawDay = z.object({ label: z.string().max(40).catch('Day'), weekdays: z.array(num).catch([]), meals: z.array(z.unknown()).max(20).catch([]) });
const rawPlan = z.object({ name: z.string().max(80).optional().catch(undefined), notes: z.string().max(1000).optional().catch(undefined), days: z.array(z.unknown()).max(14) });

const MEAL_ALIAS: [RegExp, Meal][] = [
  [/break ?fast|morning meal|tiffin/i, 'breakfast'],
  [/lunch|afternoon meal/i, 'lunch'],
  [/dinner|supper|night meal/i, 'dinner'],
];
export function toMeal(s: string): Meal {
  const v = s.toLowerCase().trim();
  if ((MEALS as readonly string[]).includes(v)) return v as Meal;
  return MEAL_ALIAS.find(([re]) => re.test(v))?.[1] ?? 'snack';
}

/**
 * Turns Gemini's reply into a plan. For every item, the recipe-calculated value from our food list is used
 * when there is a confident match; otherwise Gemini's per-100 g values (after the same sanity checks as photos) × grams.
 */
export function parsePlanReply(text: string, foods: readonly FoodItem[] = FOODS): FoodPlan {
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  let raw: unknown;
  try {
    raw = JSON.parse(cleaned);
  } catch {
    throw new VisionError('The AI reply was not readable. Try again.', 'parse');
  }
  const p = rawPlan.safeParse(raw);
  if (!p.success) throw new VisionError('The AI reply was incomplete. Try again.', 'parse');
  const days: PlanDay[] = [];
  for (const d0 of p.data.days) {
    const d = rawDay.safeParse(d0);
    if (!d.success) continue;
    const meals: PlanMeal[] = [];
    for (const m0 of d.data.meals) {
      const m = rawMeal.safeParse(m0);
      if (!m.success) continue;
      const items: PlanItem[] = [];
      for (const i0 of m.data.items) {
        const i = rawItem.safeParse(i0);
        if (!i.success) continue;
        const item = buildItem(i.data.name, i.data.amount, Math.min(3000, i.data.grams), i.data.count ?? 0, i.data.per_100g, foods);
        if (item) items.push(item);
      }
      if (!items.length) continue;
      const meal = toMeal(m.data.meal);
      const same = meals.find((x) => x.meal === meal);
      if (same) same.items.push(...items); // e.g. mid-morning + evening snacks → one Snacks list
      else meals.push({ meal, time: m.data.time || undefined, items });
    }
    if (!meals.length) continue;
    meals.sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
    const weekdays = [...new Set(d.data.weekdays.map(Math.round).filter((w) => w >= 1 && w <= 7))].sort();
    days.push({ label: d.data.label.trim() || `Day ${days.length + 1}`, weekdays: weekdays.length === 7 ? [] : weekdays, meals });
  }
  if (!days.length) throw new VisionError('No meals found. Is this a food plan? Try a clearer photo or paste the text.', 'parse');
  return { name: p.data.name?.trim() || 'My food plan', notes: p.data.notes?.trim() || undefined, importedAt: new Date().toISOString(), days };
}

function buildItem(name: string, amount: string, grams: number, count: number, per100Raw: Record<string, unknown>, foods: readonly FoodItem[]): PlanItem | null {
  const food = matchFood(name, foods);
  if (food) {
    const r = nutrientsFor(food, grams, count);
    return { name, amount, grams: r.grams, nutrients: r.nutrients, basis: 'food-list', foodName: food.name };
  }
  const p100 = toNutrients(Object.fromEntries(Object.entries(per100Raw).map(([k, v]) => [k, Number(v) || 0])));
  const { per100 } = sanitizePer100(p100);
  if (grams <= 0 || per100.kcal <= 0) return null;
  return { name, amount, grams, nutrients: fromPer100(per100, grams), basis: 'gemini' };
}

/** Reads a plan from a PDF, a photo, or pasted text. */
export async function readPlanWithGemini(input: { text?: string; file?: { base64: string; mimeType: string } }, apiKey: string, model: string, opts: AnalyzeOptions = {}): Promise<FoodPlan> {
  const parts: unknown[] = [{ text: PLAN_PROMPT }];
  if (input.file) parts.push({ inline_data: { mime_type: input.file.mimeType, data: input.file.base64 } });
  if (input.text?.trim()) parts.push({ text: `The plan:\n${input.text.trim().slice(0, 12000)}` });
  const r = await askGemini(parts, apiKey, model, { timeoutMs: 60_000, totalBudgetMs: 100_000, ...opts });
  return parsePlanReply(r.text, await allFoods());
}

// ---------------------------------------------------------------- offline: typed plan

const UNIT_G: Record<string, number> = { g: 1, gm: 1, gms: 1, gram: 1, grams: 1, ml: 1, kg: 1000, l: 1000 };
const DAY_NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export interface TypedPlanResult { plan: FoodPlan | null; notFound: string[] }

/**
 * Works without internet or a Gemini key. Write the plan as lines, e.g.
 *   Breakfast: 3 idli, sambar, 2 boiled eggs
 *   Lunch: 1 cup rice, dal, 150 g curd
 * Optional day headers ("Monday:", "Mon/Thu:", "Day 1") start a new day. Foods must be in the app's list (or My foods).
 */
export function parseTypedPlan(text: string, foods: readonly FoodItem[] = FOODS): TypedPlanResult {
  const notFound: string[] = [];
  const days: PlanDay[] = [];
  let day: PlanDay | null = null;
  let meal: Meal = 'breakfast';
  const ensureDay = () => (day ??= (days.push({ label: 'Every day', weekdays: [], meals: [] }), days[days.length - 1]!));
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/^[\s\-•*·\d.)]+(?=[a-z])/i, '').trim();
    if (!line) continue;
    const [head, ...restParts] = line.split(/[:–—-]\s+|:/);
    const rest = restParts.join(':').trim();
    const h = (head ?? '').toLowerCase().trim();
    const dayMatch = h.match(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*((\s*[/,&]\s*|\s+and\s+)(mon|tue|wed|thu|fri|sat|sun)[a-z]*)*$/) || h.match(/^day\s*\d+$/);
    if (dayMatch) {
      const weekdays = DAY_NAMES.map((d, i) => (new RegExp(`\\b${d}`).test(h) ? i + 1 : 0)).filter(Boolean);
      day = { label: head!.trim(), weekdays, meals: [] };
      days.push(day);
      if (!rest) continue;
    }
    let itemsText = line;
    const mealWord = /break ?fast|lunch|dinner|supper|snack|morning|evening|pre.?workout|post.?workout|bed ?time|tiffin/i;
    if (!dayMatch && rest && mealWord.test(h)) {
      meal = toMeal(h);
      itemsText = rest;
    } else if (dayMatch) itemsText = rest;
    else if (mealWord.test(line) && !/[,+]/.test(line) && line.split(' ').length <= 3) {
      meal = toMeal(line);
      continue;
    }
    const d = ensureDay();
    for (const piece of itemsText.split(/,|\+|&|\band\b|;/i).map((x) => x.trim()).filter(Boolean)) {
      const m = piece.match(/^(\d+(?:\.\d+)?|½|half)\s*([a-z]+)?\s*(?:of\s+)?(.*)$/i);
      let qty = 0;
      let unit = '';
      let name = piece;
      if (m) {
        qty = m[1] === '½' || m[1]?.toLowerCase() === 'half' ? 0.5 : Number(m[1]);
        unit = (m[2] ?? '').toLowerCase();
        name = m[3]?.trim() || (UNIT_G[unit] ? '' : unit);
        if (!m[3]?.trim() && !UNIT_G[unit]) unit = '';
      }
      const food = name ? matchFood(name, foods) : undefined;
      if (!food) {
        notFound.push(piece);
        continue;
      }
      const grams = UNIT_G[unit] ? qty * UNIT_G[unit]! : 0;
      const count = grams ? 0 : qty || 1;
      const r = nutrientsFor(food, grams, count);
      const item: PlanItem = { name: food.name, amount: piece, grams: r.grams, nutrients: r.nutrients, basis: 'food-list', foodName: food.name };
      const pm = d.meals.find((x) => x.meal === meal);
      if (pm) pm.items.push(item);
      else d.meals.push({ meal, items: [item] });
    }
  }
  const kept = days.filter((d) => d.meals.length).map((d) => ({ ...d, meals: d.meals.sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal)) }));
  return { plan: kept.length ? { name: 'My food plan', importedAt: new Date().toISOString(), days: kept } : null, notFound };
}

/** Reads a PDF as base64 (no resizing). */
export async function pdfToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  // Google accepts up to 20 MB per request; base64 adds a third, so keep PDFs under ~12 MB.
  if (file.size > 12 * 1024 * 1024) throw new VisionError('That PDF is over 12 MB. Send a smaller one, or screenshots of the pages.', 'parse');
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { base64: btoa(bin), mimeType: 'application/pdf' };
}
