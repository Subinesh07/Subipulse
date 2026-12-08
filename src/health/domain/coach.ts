// SubiPulse coach — turns logged data into guidance. Pure functions, no UI.
// Principles: only numbers the app actually calculated; pace advice by time of day (no nagging at 9 am);
// say nothing about a day or week that is not logged well enough to judge.
import type { FoodItem } from '../data/foodTypes';
import { addDays, lastNDates } from './dates';
import { atwaterKcal, fmt, fmtAmount, sumLogs } from './nutrition';
import { MICROS, type FoodLog, type LocalDate, type Meal, type NutrientKey, type SleepLog, type Targets, type WeightLog } from './types';

export type CoachLevel = 'fix' | 'warn' | 'tip' | 'good';
export type CoachAction =
  | { kind: 'add-foods'; meal: Meal; items: { foodId: string; servings: number }[]; label: string }
  | { kind: 'delete-log'; logId: string; label: string }
  | { kind: 'set-kcal'; logId: string; kcal: number; label: string }
  | { kind: 'edit-log'; logId: string; label: string }
  | { kind: 'water'; ml: number; label: string }
  | { kind: 'log-plan-meal'; meal: Meal; label: string }
  | { kind: 'set-target-kcal'; kcal: number; label: string }
  | { kind: 'open'; to: string; label: string };

export interface CoachItem {
  id: string;
  level: CoachLevel;
  title: string;
  body: string;
  action?: CoachAction;
}

export interface CoachInput {
  date: LocalDate;
  /** Hour of day (0–23) for the date being viewed; 24 for past days (day is over). */
  hour: number;
  logs: readonly FoodLog[]; // today's
  recentLogs: readonly FoodLog[]; // last ~28 days, including today
  targets: Targets;
  foods: readonly FoodItem[];
  preferences: readonly string[];
  goal: 'lose' | 'maintain' | 'gain';
  waterMl: number;
  sleep?: SleepLog;
  weights: readonly WeightLog[];
  /** Meals in today's food plan (if any), with planned kcal. */
  plannedMeals?: { meal: Meal; kcal: number }[];
  trainingType?: 'strength' | 'run' | 'intervals' | 'circuit' | 'rest';
  /** Maintenance from the formula (for the weight-trend check). */
  formulaMaintenance?: number;
}

// ---------------------------------------------------------------- helpers

const MEAL_BY_HOUR: [number, Meal][] = [[11, 'breakfast'], [16, 'lunch'], [19, 'snack'], [24, 'dinner']];
export function nextMeal(hour: number): Meal {
  return MEAL_BY_HOUR.find(([h]) => hour < h)?.[1] ?? 'dinner';
}
/** Share of the day's food normally eaten by this hour (7 am → 0, 9 pm → 1). */
export function dayProgress(hour: number): number {
  return Math.min(1, Math.max(0, (hour - 7) / 14));
}
const MEAL_DONE_HOUR: Record<Meal, number> = { breakfast: 11, lunch: 15.5, snack: 19, dinner: 22 };

const MEAT = /chicken|mutton|fish|meat|shawarma|biryani \(.*\)|prawn/i;
const EGG = /\begg|omelette/i;
const DAIRY = /curd|paneer|whey|buttermilk|cheese|milk|curd rice|butter|ghee|cream/i;
const NUTS = /peanut|almond|cashew|groundnut/i;

/** Applies the user's food preferences (vegetarian, vegan, no egg, no nuts…) to suggestions. */
export function allowedByPreferences(f: FoodItem, prefs: readonly string[]): boolean {
  const p = prefs.join(' | ').toLowerCase();
  const name = `${f.name} ${f.aliases.join(' ')}`;
  const vegan = /\bvegan\b/.test(p);
  const veg = vegan || /\b(vegetarian|pure veg|veg only|only veg)\b/.test(p) || /^veg$|\| ?veg ?\|/.test(p);
  const eggOk = /egg(etarian| ok|s ok|s daily| daily)|\d+ eggs?/.test(p);
  if ((veg || /no (meat|chicken|non.?veg)/.test(p)) && MEAT.test(name)) return false;
  if (((veg && !eggOk) || vegan || /no eggs?\b/.test(p)) && EGG.test(name)) return false;
  if ((vegan || /no (dairy|curd|paneer)|lactose/.test(p)) && DAIRY.test(name)) return false;
  if (/no (nuts|peanuts?)|nut allerg|peanut allerg/.test(p) && NUTS.test(name)) return false;
  if (/no whey|no supplement|no protein powder/.test(p) && /whey/i.test(name)) return false;
  return true;
}

const PROTEIN_PICKS: { id: string; max: number }[] = [
  { id: 'boiled-egg', max: 3 },
  { id: 'egg-white-boiled', max: 4 },
  { id: 'curd', max: 2 },
  { id: 'paneer', max: 1 },
  { id: 'soya-chunks-curry-homemade', max: 1 },
  { id: 'roasted-chana', max: 2 },
  { id: 'grilled-chicken-breast-homemade', max: 2 },
  { id: 'tofu', max: 2 },
  { id: 'moong-sprouts-raw', max: 2 },
  { id: 'dal-toor-homemade', max: 2 },
  { id: 'peanuts-roasted', max: 1 },
  { id: 'whey-protein-with-water', max: 1 },
];

const shortName = (f: FoodItem) => f.name.replace(/ \((homemade|hotel)\)$/, '');
const servingText = (f: FoodItem, s: number) => `${shortName(f)} ${s === 1 ? `(${f.serving.label})` : `(${s} × ${f.serving.label})`}`;

/**
 * Picks 1–2 foods that close a protein gap with the fewest calories, preferring foods the user already eats.
 * Returns exact numbers from the food list.
 */
export function proteinFix(gapG: number, foods: readonly FoodItem[], prefs: readonly string[], eatenNames: ReadonlySet<string>, kcalRoom: number) {
  const byId = new Map(foods.map((f) => [f.id, f]));
  const usesWhey = [...eatenNames].some((n) => /whey|protein shake/i.test(n)) || prefs.some((p) => /whey/i.test(p));
  const cands = PROTEIN_PICKS.flatMap(({ id, max }) => {
    const f = byId.get(id);
    if (!f || f.per.protein <= 0 || !allowedByPreferences(f, prefs)) return [];
    if (id.startsWith('whey') && !usesWhey) return [];
    const familiar = [...eatenNames].some((n) => n.toLowerCase().includes(f.name.toLowerCase().replace(/ \(.*\)$/, '')));
    return [{ f, max, score: (f.per.protein / f.per.kcal) * (familiar ? 1.25 : 1) }];
  }).sort((a, b) => b.score - a.score);
  const picks: { food: FoodItem; servings: number }[] = [];
  let left = gapG;
  // First pick must be a real protein serving (≥ 6 g), so we don't stack tiny items.
  const ordered = [...cands.filter((c) => c.f.per.protein >= 6), ...cands.filter((c) => c.f.per.protein < 6)];
  for (const c of ordered) {
    if (left <= 2 || picks.length === 2) break;
    // Whole eggs/pieces in steps of 1; gram-based servings in steps of ½ — closes the gap without overshooting.
    const step = /\b(egg|piece|ball|scoop)\b/i.test(c.f.serving.label) ? 1 : 0.5;
    const s = Math.min(c.max, Math.max(step, Math.ceil(left / c.f.per.protein / step) * step));
    picks.push({ food: c.f, servings: s });
    left -= c.f.per.protein * s;
  }
  if (!picks.length) return null;
  const protein = picks.reduce((a, p) => a + p.food.per.protein * p.servings, 0);
  const kcal = picks.reduce((a, p) => a + p.food.per.kcal * p.servings, 0);
  return { picks, protein, kcal, fitsCalories: kcal <= Math.max(0, kcalRoom) + 50 };
}

/** Foods from the list richest in a nutrient per serving (homemade/basic, ≤ 350 kcal, one version per dish). */
export function richSources(key: NutrientKey, foods: readonly FoodItem[], prefs: readonly string[], n = 3): FoodItem[] {
  const seen = new Set<string>();
  return foods
    .filter((f) => !f.mine && (f.category === 'home' || f.category === 'basic') && f.per.kcal > 0 && f.per.kcal <= 350 && allowedByPreferences(f, prefs))
    .sort((a, b) => (b.per[key] ?? 0) - (a.per[key] ?? 0))
    .filter((f) => {
      const base = f.name.replace(/ \((homemade|hotel)\)$/, '');
      if (seen.has(base)) return false;
      seen.add(base);
      return true;
    })
    .slice(0, n);
}

// ---------------------------------------------------------------- entry checks ("fix")

/** Problems in logged entries the user can fix in one tap. */
export function entryChecks(logs: readonly FoodLog[]): CoachItem[] {
  const out: CoachItem[] = [];
  const sorted = [...logs].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1]!;
    const b = sorted[i]!;
    const close = Math.abs(Date.parse(b.createdAt) - Date.parse(a.createdAt)) < 3 * 60_000;
    if (close && a.name === b.name && a.meal === b.meal && a.quantity === b.quantity && Math.round(a.nutrients.kcal) === Math.round(b.nutrients.kcal)) {
      out.push({ id: `dup-${b.id}`, level: 'fix', title: `${b.name} logged twice?`, body: `Two identical entries were added within a few minutes (${fmt(b.nutrients.kcal, 'kcal')} kcal each).`, action: { kind: 'delete-log', logId: b.id, label: 'Remove the extra one' } });
    }
  }
  for (const l of logs) {
    const n = l.nutrients;
    if (n.kcal > 1800) {
      out.push({ id: `big-${l.id}`, level: 'fix', title: `Check ${l.name}`, body: `${fmt(n.kcal, 'kcal')} kcal in one entry is a lot — is the amount right (${l.quantity !== 1 ? `${l.quantity} × ` : ''}${l.unitLabel})?`, action: { kind: 'edit-log', logId: l.id, label: 'Check amount' } });
      continue;
    }
    const atw = atwaterKcal(n);
    if ((n.carbs > 0 || n.fat > 0) && atw > 0 && Math.abs(n.kcal - atw) > Math.max(40, atw * 0.3)) {
      out.push({
        id: `kcal-${l.id}`,
        level: 'fix',
        title: `${l.name}: calories don't match`,
        body: `Its protein, carbs and fat add up to ${fmt(atw, 'kcal')} kcal, but it says ${fmt(n.kcal, 'kcal')}. Usually the macros are right.`,
        action: { kind: 'set-kcal', logId: l.id, kcal: Math.round(atw), label: `Use ${fmt(atw, 'kcal')} kcal` },
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- weight trend vs intake

export interface TrendEstimate { maintenance: number; kgPerWeek: number; days: number; loggedDays: number; avgIntake: number }

/**
 * Real-world maintenance from the user's own data: average logged intake minus the energy in the weight change
 * (7700 kcal per kg). Only when there are ≥ 3 weigh-ins over ≥ 14 days and food was logged fully on ≥ 80 % of days.
 */
export function maintenanceFromTrend(today: LocalDate, recentLogs: readonly FoodLog[], weights: readonly WeightLog[], t: Targets): TrendEstimate | null {
  const from = addDays(today, -27);
  const w = weights.filter((x) => x.date >= from && x.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (w.length < 3) return null;
  const t0 = Date.parse(w[0]!.date);
  const span = (Date.parse(w[w.length - 1]!.date) - t0) / 86_400_000;
  if (span < 14) return null;
  // least-squares slope (kg/day)
  const xs = w.map((x) => (Date.parse(x.date) - t0) / 86_400_000);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = w.reduce((a, b) => a + b.kg, 0) / w.length;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (w[i]!.kg - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const days = lastNDates(w[w.length - 1]!.date, Math.round(span) + 1);
  const intakes = days.map((d) => sumLogs(recentLogs.filter((l) => l.date === d)).kcal);
  const full = intakes.filter((k) => k >= Math.max(1000, t.kcal * 0.5)); // skip days that were clearly not fully logged
  if (full.length < days.length * 0.8) return null;
  const avgIntake = full.reduce((a, b) => a + b, 0) / full.length;
  return { maintenance: Math.round((avgIntake - slope * 7700) / 10) * 10, kgPerWeek: Math.round(slope * 7 * 100) / 100, days: days.length, loggedDays: full.length, avgIntake: Math.round(avgIntake) };
}

// ---------------------------------------------------------------- the coach

const LEVEL_ORDER: Record<CoachLevel, number> = { fix: 0, warn: 1, tip: 2, good: 3 };

export function coach(i: CoachInput): CoachItem[] {
  const out: CoachItem[] = [...entryChecks(i.logs)];
  const t = i.targets;
  const total = sumLogs(i.logs);
  const f = dayProgress(i.hour);
  const meal = nextMeal(Math.min(i.hour, 23));
  const eatenNames = new Set(i.recentLogs.map((l) => l.name));
  const kcalLeft = t.kcal - total.kcal;
  const dayOver = i.hour >= 24;

  // Planned meals whose time has passed without anything logged
  for (const pm of i.plannedMeals ?? []) {
    if (i.hour >= MEAL_DONE_HOUR[pm.meal] && !i.logs.some((l) => l.meal === pm.meal)) {
      out.push({ id: `plan-${pm.meal}`, level: 'tip', title: `${pm.meal[0]!.toUpperCase()}${pm.meal.slice(1)} from your plan not logged`, body: `Planned: ${fmt(pm.kcal, 'kcal')} kcal. If you ate it as planned, log it in one tap; if not, log what you actually ate.`, action: { kind: 'log-plan-meal', meal: pm.meal, label: 'Log as planned' } });
    }
  }

  if (!i.logs.length) {
    if (i.hour >= 11 && !dayOver) out.push({ id: 'nothing', level: 'tip', title: 'Nothing logged yet today', body: 'Log meals as you eat them — guessing at night is where most tracking errors come from.', action: { kind: 'open', to: `/health/search?meal=${meal}&date=${i.date}`, label: `Log ${meal}` } });
    return finish(out);
  }

  // Protein, paced through the day
  const expectedP = t.proteinMin * f;
  const gap = t.proteinMin - total.protein;
  if (gap > 3 && f >= 0.4 && total.protein < expectedP * 0.8) {
    const fix = proteinFix(gap, i.foods, i.preferences, eatenNames, kcalLeft);
    const strength = i.trainingType === 'strength' || i.trainingType === 'circuit';
    out.push({
      id: 'protein',
      level: f >= 0.85 ? 'warn' : 'tip',
      title: `${fmt(gap)} g protein to go`,
      body:
        `${fmt(total.protein)} of ${t.proteinMin}–${t.proteinMax} g so far${strength ? ' — it is a strength day, protein matters most today' : ''}. ` +
        (fix ? `${fix.picks.map((p) => servingText(p.food, p.servings)).join(' + ')} = ${fmt(fix.protein)} g protein, ${fmt(fix.kcal, 'kcal')} kcal.${fix.protein < gap - 3 ? ` That covers ${fmt(fix.protein)} of the ${fmt(gap)} g — add protein to your other meals too.` : ''}${fix.fitsCalories ? '' : ' That is more than your calories left — spread it out over meals.'}` : 'Add eggs, curd, paneer, dal or chana to your next meal.'),
      action: fix ? { kind: 'add-foods', meal, items: fix.picks.map((p) => ({ foodId: p.food.id, servings: p.servings })), label: `Add to ${meal}` } : undefined,
    });
  } else if (total.protein >= t.proteinMin) {
    out.push({ id: 'protein-ok', level: 'good', title: 'Protein target reached', body: `${fmt(total.protein)} g — within ${t.proteinMin}–${t.proteinMax} g${total.protein > t.proteinMax ? ' (above the range is fine occasionally, but not needed)' : ''}.` });
  }

  // Calories
  if (total.kcal > t.kcal * 1.1) {
    out.push({ id: 'kcal-over', level: i.goal === 'gain' ? 'tip' : 'warn', title: `${fmt(total.kcal - t.kcal, 'kcal')} kcal over today's target`, body: i.goal === 'gain' ? 'On a lean gain a little over is fine; keep it under ~300 kcal most days.' : `One day over doesn't undo progress. For the rest of the day pick low-calorie, high-volume food (salad, sprouts, buttermilk, fruit).` });
  } else if ((i.hour >= 20 || dayOver) && total.kcal < t.kcal * 0.75) {
    out.push({ id: 'kcal-under', level: 'tip', title: `${fmt(kcalLeft, 'kcal')} kcal below target`, body: `Only ${Math.round((total.kcal / t.kcal) * 100)}% of ${fmt(t.kcal, 'kcal')} kcal. If everything is logged, eat a proper dinner — regular big deficits cost muscle and energy. If something is missing, log it so the numbers stay true.` });
  }

  // Sodium
  if (total.sodium > t.sodiumMax) {
    const top = [...i.logs].sort((a, b) => b.nutrients.sodium - a.nutrients.sodium).slice(0, 2);
    out.push({ id: 'sodium', level: 'warn', title: `Sodium ${fmt(total.sodium, 'mg')} mg — over the ${fmt(t.sodiumMax, 'mg')} mg limit`, body: `Most came from ${top.map((l) => `${l.name} (${fmt(l.nutrients.sodium, 'mg')} mg)`).join(' and ')}. Drink an extra glass of water; potassium foods (banana, coconut water, curd) help balance it.` });
  } else if (!dayOver && i.hour < 19 && total.sodium > t.sodiumMax * 0.75) {
    const chapati = i.foods.find((x) => x.id === 'chapati-homemade');
    const dal = i.foods.find((x) => x.id === 'dal-toor-homemade');
    const light = chapati && dal ? ` — 2 homemade chapati with dal is about ${fmt(chapati.per.sodium * 2 + dal.per.sodium, 'mg')} mg; hotel versions are usually 30–50% saltier` : '';
    out.push({ id: 'sodium-high', level: 'tip', title: `${Math.round((total.sodium / t.sodiumMax) * 100)}% of today's sodium already used`, body: `${fmt(t.sodiumMax - total.sodium, 'mg')} mg left. Keep dinner light on salt${light}.` });
  }

  // Fibre (evening)
  if ((i.hour >= 18 || dayOver) && total.fiber < t.fiber * 0.6) {
    const src = richSources('fiber', i.foods, i.preferences, 2);
    out.push({ id: 'fiber', level: 'tip', title: `Fibre ${fmt(total.fiber)} of ${t.fiber} g`, body: `Low fibre today. Easy adds: ${src.map((s) => `${shortName(s)}, ${s.serving.label}: ${fmt(s.per.fiber)} g`).join(' · ')}.`, action: src[0] && !dayOver ? { kind: 'add-foods', meal, items: [{ foodId: src[0].id, servings: 1 }], label: `Add ${src[0].name.replace(/ \(homemade\)$/, '')}` } : undefined });
  }

  // Water
  if (!dayOver && i.hour >= 13 && i.waterMl < t.waterMl * f * 0.6) {
    out.push({ id: 'water', level: 'tip', title: `Water ${(i.waterMl / 1000).toFixed(1)} of ${t.waterMl / 1000} L`, body: `By now you'd usually be near ${((t.waterMl * f) / 1000).toFixed(1)} L. ${i.trainingType && i.trainingType !== 'rest' ? 'Training day — drink 500 ml around your workout.' : ''}`, action: { kind: 'water', ml: 500, label: '+ 500 ml' } });
  }

  // Sleep
  if (i.sleep && i.sleep.hours < t.sleepMin - 0.5) {
    out.push({ id: 'sleep', level: 'tip', title: `Only ${fmtAmount(i.sleep.hours)} h sleep`, body: `Below your ${t.sleepMin}–${t.sleepMax} h target. ${i.trainingType === 'strength' || i.trainingType === 'intervals' ? 'Keep today’s session but stop 1–2 sets early; ' : ''}aim for an earlier night — recovery and appetite control both depend on it.` });
  }

  // Weekly micronutrient gap (only from well-logged days)
  const days = lastNDates(addDays(i.date, -1), 7);
  const fullDays = days.map((d) => sumLogs(i.recentLogs.filter((l) => l.date === d))).filter((n) => n.kcal >= t.kcal * 0.6);
  if (fullDays.length >= 3) {
    const avg = (k: NutrientKey) => fullDays.reduce((a, n) => a + (n[k] ?? 0), 0) / fullDays.length;
    const gaps = MICROS.filter((m) => !m.limit && m.key !== 'vitD' && m.key !== 'fiber')
      .map((m) => ({ m, p: avg(m.key) / t[m.target] }))
      .filter((x) => x.p < 0.6)
      .sort((a, b) => a.p - b.p);
    const g = gaps[0];
    if (g) {
      const src = richSources(g.m.key, i.foods, i.preferences, 3);
      out.push({
        id: `micro-${g.m.key}`,
        level: 'tip',
        title: `${g.m.label} low this week (${Math.round(g.p * 100)}% of target)`,
        body: `${g.m.why}. Best sources in your food list: ${src.map((s) => `${s.name.replace(/ \(homemade\)$/, '')} ${fmtAmount(s.per[g.m.key])} ${g.m.unit}`).join(', ')}.`,
        action: src[0] && !dayOver ? { kind: 'add-foods', meal, items: [{ foodId: src[0].id, servings: 1 }], label: `Add ${src[0].name.replace(/ \(homemade\)$/, '')}` } : undefined,
      });
    }
    if (avg('vitD') < t.vitD * 0.3) out.push({ id: 'vitd', level: 'tip', title: 'Vitamin D: get some sun', body: `Food gave about ${fmtAmount(avg('vitD'))} µg a day. 15–20 minutes of midday sun on arms and face most days covers most of the ${fmtAmount(t.vitD)} µg; if you rarely go out, ask a doctor about a test.` });
  }

  // Weight trend vs intake
  const est = maintenanceFromTrend(i.date, i.recentLogs, i.weights, t);
  if (est && i.formulaMaintenance && Math.abs(est.maintenance - i.formulaMaintenance) >= 150) {
    const target = Math.round((est.maintenance + (i.goal === 'lose' ? -400 : i.goal === 'gain' ? 300 : 0)) / 10) * 10;
    out.push({
      id: 'trend',
      level: 'tip',
      title: `Your real maintenance looks like ≈ ${fmt(est.maintenance, 'kcal')} kcal`,
      body: `Over ${est.days} days you averaged ${fmt(est.avgIntake, 'kcal')} kcal and your weight changed ${est.kgPerWeek >= 0 ? '+' : ''}${est.kgPerWeek} kg/week. The formula said ${fmt(i.formulaMaintenance, 'kcal')}. Your own data is more accurate than any formula.`,
      action: Math.abs(target - t.kcal) >= 50 ? { kind: 'set-target-kcal', kcal: target, label: `Set target to ${fmt(target, 'kcal')} kcal` } : undefined,
    });
  }

  return finish(out);
}

function finish(items: CoachItem[]): CoachItem[] {
  const seen = new Set<string>();
  return items.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))).sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

/** Guidance for a food-plan day (what it's short of, and what to add). */
export function planGuidance(total: ReturnType<typeof sumLogs>, t: Targets, foods: readonly FoodItem[], prefs: readonly string[]): CoachItem[] {
  const out: CoachItem[] = [];
  const gap = t.proteinMin - total.protein;
  if (gap > 3) {
    const fix = proteinFix(gap, foods, prefs, new Set(), t.kcal - total.kcal);
    out.push({ id: 'p-protein', level: 'warn', title: `${fmt(gap)} g short of your protein target`, body: fix ? `Adding ${fix.picks.map((p) => servingText(p.food, p.servings)).join(' + ')} gives ${fmt(fix.protein)} g protein for ${fmt(fix.kcal, 'kcal')} kcal.` : 'Add a protein food to two of the meals.' });
  }
  const diff = total.kcal - t.kcal;
  if (Math.abs(diff) > t.kcal * 0.15) out.push({ id: 'p-kcal', level: 'warn', title: `${fmt(Math.abs(diff), 'kcal')} kcal ${diff > 0 ? 'above' : 'below'} your target`, body: `The plan gives ${fmt(total.kcal, 'kcal')} kcal vs your ${fmt(t.kcal, 'kcal')}. ${diff > 0 ? 'If it is meant for weight gain that is fine; otherwise reduce rice/oil portions.' : 'Check portion sizes — a plan this low is hard to follow on training days.'}` });
  if (total.sodium > t.sodiumMax) out.push({ id: 'p-sodium', level: 'warn', title: `Sodium ${fmt(total.sodium, 'mg')} mg — over the limit`, body: 'Ask for less salt in curries and sambar, or swap one salty item (pickle, papad, hotel food).' });
  const gaps = MICROS.filter((m) => !m.limit && m.key !== 'vitD').map((m) => ({ m, p: (total[m.key] ?? 0) / t[m.target] })).filter((x) => x.p < 0.6).sort((a, b) => a.p - b.p).slice(0, 2);
  for (const g of gaps) {
    const src = richSources(g.m.key, foods, prefs, 3);
    out.push({ id: `p-${g.m.key}`, level: 'tip', title: `${g.m.label} only ${Math.round(g.p * 100)}% of target`, body: `Good additions: ${src.map((s) => `${s.name.replace(/ \(homemade\)$/, '')} (${fmtAmount(s.per[g.m.key])} ${g.m.unit})`).join(', ')}.` });
  }
  if (!out.length) out.push({ id: 'p-ok', level: 'good', title: 'This plan covers your targets', body: 'Calories, protein and the main vitamins and minerals are all close to target.' });
  return out;
}
