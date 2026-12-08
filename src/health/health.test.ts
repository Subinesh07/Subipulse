import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDbForTests, db } from './data/db';
import { FOODS } from './data/foods';
import { PLAN, intervalSession, planDay } from './data/plan';
import { addDays, planDayFor } from './domain/dates';
import { estimateRange, scaleNutrients, sumLogs } from './domain/nutrition';
import { searchFoods } from './domain/search';
import { weeklyInsights, weekSummary } from './domain/insights';
import { personalRecords, progressionHint } from './domain/training';
import { DEFAULT_TARGETS, ZERO, type FoodLog } from './domain/types';
import { addFoodLog, logFromFood, logSavedMeal, seedDefaults, updateFoodLogQuantity, logQuick, saveMeal } from './services/food';
import { addWater, logSet, setSleep, undoLastWater, addWeight } from './services/body';
import { analyzePlate, parseVisionText, VisionError } from './services/vision';
import { fromOpenFoodFacts, lookupBarcode } from './services/barcode';
import { getTargets, setTargets, getProfile } from './services/settings';
import { exportAll, deleteAll, setAiForTest } from './test-helpers';

const TODAY = '2026-12-07'; // Monday

beforeEach(() => {
  resetDbForTests();
});

describe('food database', () => {
  it('has unique ids and sane nutrients', () => {
    expect(new Set(FOODS.map((f) => f.id)).size).toBe(FOODS.length);
    for (const f of FOODS) {
      const macroKcal = f.per.protein * 4 + f.per.carbs * 4 + f.per.fat * 9;
      // Atwater check: listed kcal within 25% (or 15 kcal) of macro-derived energy
      expect(Math.abs(macroKcal - f.per.kcal)).toBeLessThanOrEqual(Math.max(15, f.per.kcal * 0.25));
    }
  });

  it('search ranks name matches and finds Tamil aliases', () => {
    expect(searchFoods(FOODS, 'dosa')[0]?.name).toMatch(/dosa/i);
    expect(searchFoods(FOODS, 'muttai').some((f) => f.id === 'boiled-egg')).toBe(true);
    expect(searchFoods(FOODS, 'paruppu')[0]?.id).toMatch(/^dal-toor-(homemade|hotel)$/);
    expect(searchFoods(FOODS, 'zzzz')).toHaveLength(0);
  });
});

describe('plan', () => {
  it('mirrors the 6-day PDF plan', () => {
    expect(PLAN).toHaveLength(7);
    expect(planDay(1).items).toHaveLength(8);
    expect(planDay(1).items[0]).toMatchObject({ name: 'Dumbbell or barbell bench press', sets: 3, repsMin: 6, repsMax: 10 });
    expect(planDay(7).type).toBe('rest');
    expect(planDayFor(TODAY)).toBe(1);
    expect(planDayFor('2026-12-13')).toBe(7);
  });
  it('builds the Day 5 interval session', () => {
    const s = intervalSession();
    expect(s.filter((p) => p.kind === 'fast')).toHaveLength(4);
    expect(s.filter((p) => p.kind === 'fast').every((p) => p.seconds === 60)).toBe(true);
    expect(s.at(-1)?.kind).toBe('cooldown');
  });
});

describe('nutrition maths', () => {
  it('scales and sums', () => {
    const egg = FOODS.find((f) => f.id === 'boiled-egg')!;
    expect(scaleNutrients(egg.per, 2).protein).toBeCloseTo(12.6);
    expect(estimateRange(500)).toEqual({ low: 400, high: 600 });
  });
});

describe('food logging', () => {
  it('logs from database, quick add and saved meals', async () => {
    const dosa = FOODS.find((f) => f.id === 'plain-dosa-homemade')!;
    await logFromFood(dosa, 2, 'breakfast', TODAY);
    await logQuick('snack', 'Tea stall bun', 220, 5, 0, 0, TODAY);
    await seedDefaults();
    await seedDefaults(); // idempotent
    expect(await db.savedMeals.count()).toBe(0); // fresh installs start empty
    const egg = await saveMeal('2 boiled eggs', [{ name: 'Boiled egg', quantity: 2, unitLabel: '1 large egg', nutrients: scaleNutrients(FOODS.find((f) => f.id === 'boiled-egg')!.per, 2) }]);
    await logSavedMeal(egg, 'breakfast', TODAY);
    const logs = await db.foodLogs.where('date').equals(TODAY).toArray();
    expect(logs).toHaveLength(3);
    expect(Math.round(sumLogs(logs).kcal)).toBe(Math.round(dosa.per.kcal * 2 + 220 + 143));
  });

  it('rejects invalid entries', async () => {
    await expect(addFoodLog({ meal: 'lunch', name: '', quantity: 1, unitLabel: 'x', nutrients: ZERO, source: 'quick' }, TODAY)).rejects.toThrow();
    await expect(addFoodLog({ meal: 'lunch', name: 'x', quantity: 1, unitLabel: 'x', nutrients: { ...ZERO, kcal: -5 }, source: 'quick' }, TODAY)).rejects.toThrow();
    await expect(saveMeal('Empty', [])).rejects.toThrow();
  });

  it('rescales nutrients when quantity changes', async () => {
    const dosa = FOODS.find((f) => f.id === 'plain-dosa-hotel')!;
    const row = await logFromFood(dosa, 1, 'breakfast', TODAY);
    await updateFoodLogQuantity(row.id, 3);
    expect((await db.foodLogs.get(row.id))?.nutrients.kcal).toBeCloseTo(dosa.per.kcal * 3);
  });
});

describe('body logs', () => {
  it('water add/undo, sleep upsert, weight upsert', async () => {
    await addWater(250, TODAY);
    await addWater(500, TODAY);
    await undoLastWater(TODAY);
    expect((await db.water.toArray()).map((w) => w.ml)).toEqual([250]);
    await setSleep(6, TODAY);
    await setSleep(7.5, TODAY);
    expect(await db.sleep.count()).toBe(1);
    await addWeight(69.94, TODAY);
    expect((await db.weights.toArray())[0]?.kg).toBe(69.9);
    await expect(addWater(5, TODAY)).rejects.toThrow();
  });
});

describe('training', () => {
  it('suggests progression when every set hit the top of the range', async () => {
    const bench = planDay(1).items[0]!;
    const last = addDays(TODAY, -7);
    for (let i = 0; i < 3; i++) await logSet({ planDay: 1, exerciseId: bench.id, setIndex: i, reps: 10, weightKg: 40 }, last);
    const logs = await db.sets.toArray();
    expect(progressionHint(bench, logs, TODAY)).toMatch(/next weight/);
    expect(personalRecords(logs, planDay(1).items)[0]).toMatchObject({ weightKg: 40, reps: 10 });
    await logSet({ planDay: 1, exerciseId: bench.id, setIndex: 0, reps: 8, weightKg: 42.5 }, last);
    expect(await db.sets.count()).toBe(3); // overwrite, not duplicate
    expect(progressionHint(bench, await db.sets.toArray(), TODAY)).toBeNull();
  });
});

describe('insights', () => {
  const log = (date: string, protein: number, extra: Partial<typeof ZERO> = {}): FoodLog => ({
    id: crypto.randomUUID(), date, meal: 'lunch', name: 'x', quantity: 1, unitLabel: 'x', source: 'quick', createdAt: '',
    nutrients: { ...ZERO, kcal: 2000, protein, fiber: 12, sodium: 2500, ...extra },
  });
  it('flags low rest-day protein, sleep, sodium and fibre', () => {
    const sunday = '2026-12-06';
    const logs = [log(sunday, 70), log('2026-12-05', 110), log('2026-12-04', 115)];
    const sleep = [{ id: '1', date: sunday, hours: 6, createdAt: '' }];
    const ins = weeklyInsights(TODAY, logs, sleep, [], DEFAULT_TARGETS);
    const ids = ins.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['protein-rest', 'sleep', 'sodium', 'fiber']));
    expect(ins.every((i) => !/diagnos/i.test(i.body))).toBe(true);
  });
  it('says nothing with under 2 logged days', () => {
    expect(weeklyInsights(TODAY, [log(TODAY, 50)], [], [], DEFAULT_TARGETS)).toEqual([]);
    expect(weekSummary(TODAY, [], [], [], DEFAULT_TARGETS).daysLogged).toBe(0);
  });
});

describe('photo AI', () => {
  const reply = { items: [{ name: 'Chicken biryani', portion: '1 plate', grams: 350, kcal: 560, protein: 30, carbs: 65, fat: 19, fiber: 3, sugar: 3, saturated_fat: 5, sodium_mg: 1000, iron_mg: 2, calcium_mg: 60, potassium_mg: 500, vitamin_c_mg: 6, confidence: 'high' }] };
  it('parses model JSON (with or without code fences)', () => {
    const r = parseVisionText('```json\n' + JSON.stringify(reply) + '\n```');
    expect(r.items[0]?.nutrients.sodium).toBe(1000);
    expect(r.kcalRange).toEqual({ low: 448, high: 672 });
    expect(() => parseVisionText('not json')).toThrow(VisionError);
  });
  it('calls Gemini with the key in a header and handles errors', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 }));
    const r = await analyzePlate('AAAA', 'image/jpeg', 'my-key', 'gemini-test', { fetchImpl: ok as unknown as typeof fetch, retryDelayMs: 0 });
    expect(r.items).toHaveLength(1);
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/models/gemini-test:generateContent');
    expect(url).not.toContain('my-key');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('my-key');
    await expect(analyzePlate('A', 'image/jpeg', '', 'm', { fetchImpl: ok as unknown as typeof fetch })).rejects.toMatchObject({ kind: 'no-key' });
    const denied = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'API key not valid.', status: 'INVALID_ARGUMENT' } }), { status: 403 }));
    await expect(analyzePlate('A', 'image/jpeg', 'k', 'm', { fetchImpl: denied as unknown as typeof fetch })).rejects.toMatchObject({ detail: expect.stringContaining('API key not valid') });
    expect(denied).toHaveBeenCalledTimes(1); // key problems are not retried
    const offline = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(analyzePlate('A', 'image/jpeg', 'k', 'm', { fetchImpl: offline as unknown as typeof fetch })).rejects.toMatchObject({ kind: 'network' });
  });

  it('retries a busy model once, then falls back to the next model', async () => {
    const good = new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: JSON.stringify(reply) }] } }] }), { status: 200 });
    const calls: string[] = [];
    const flaky = vi.fn(async (url: string) => {
      calls.push(url.split('/models/')[1]!.split(':')[0]!);
      if (calls.length <= 2) return new Response(JSON.stringify({ error: { message: 'The model is overloaded.', status: 'UNAVAILABLE' } }), { status: 503 });
      return good;
    });
    const r = await analyzePlate('A', 'image/jpeg', 'k', 'gemini-3.8-flash', { fetchImpl: flaky as unknown as typeof fetch, retryDelayMs: 0 });
    expect(calls).toEqual(['gemini-3.8-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    expect(r.model).toBe('gemini-3.5-flash-lite');
    expect(r.items[0]?.name).toBe('Chicken biryani'); // thought parts ignored

    const allBusy = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'overloaded', status: 'UNAVAILABLE' } }), { status: 503 }));
    await expect(analyzePlate('A', 'image/jpeg', 'k', 'gemini-3.8-flash', { fetchImpl: allBusy as unknown as typeof fetch, retryDelayMs: 0 })).rejects.toMatchObject({ message: expect.stringMatching(/busy/), detail: expect.stringContaining('overloaded') });
  });

  it('moves on to a faster model when a request times out, and can be cancelled', async () => {
    const calls: string[] = [];
    const slowThenFast = vi.fn((url: string, init: RequestInit) => {
      const m = url.split('/models/')[1]!.split(':')[0]!;
      calls.push(m);
      if (m === 'gemini-3.8-flash') {
        return new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
      }
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 }));
    });
    const r = await analyzePlate('A', 'image/jpeg', 'k', 'gemini-3.8-flash', { fetchImpl: slowThenFast as unknown as typeof fetch, timeoutMs: 30, retryDelayMs: 0 });
    expect(calls).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    expect(r.model).toBe('gemini-3.5-flash-lite');

    const ctrl = new AbortController();
    const hang = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
    const p = analyzePlate('A', 'image/jpeg', 'k', 'gemini-3.5-flash-lite', { fetchImpl: hang as unknown as typeof fetch, signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ detail: 'cancelled' });
  });

  it('sends the lowest thinking setting each model allows', async () => {
    const { thinkingFor } = await import('./services/vision');
    expect(thinkingFor('gemini-3.5-flash-lite')).toBeUndefined();
    expect(thinkingFor('gemini-3.8-flash')).toEqual({ thinkingLevel: 'low' });
    expect(thinkingFor('gemini-2.5-flash')).toEqual({ thinkingBudget: 0 });
    const bodies: string[] = [];
    const rejectsThinking = vi.fn(async (_u: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return bodies.length === 1
        ? new Response(JSON.stringify({ error: { message: 'Thinking level is not supported for this model.' } }), { status: 400 })
        : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 });
    });
    await analyzePlate('A', 'image/jpeg', 'k', 'gemini-3.6-flash', { fetchImpl: rejectsThinking as unknown as typeof fetch, retryDelayMs: 0 });
    expect(bodies[0]).toContain('thinkingLevel');
    expect(bodies[1]).not.toContain('thinkingConfig');
  });

  it('old saved default model is upgraded to the fast one', async () => {
    const { setAi, getAi } = await import('./services/settings');
    await setAi({ geminiKey: 'k', geminiModel: 'gemini-3.8-flash' });
    expect((await getAi()).geminiModel).toBe('gemini-3.5-flash-lite');
  });

  it('testKey reports success or Google\'s reason', async () => {
    const { testKey } = await import('./services/vision');
    expect(await testKey('k', 'm', (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch)).toBeNull();
    expect(await testKey('k', 'm', (async () => new Response(JSON.stringify({ error: { message: 'API key expired' } }), { status: 400 })) as unknown as typeof fetch)).toMatch(/API key expired/);
  });
});

describe('barcode', () => {
  it('converts Open Food Facts per-serving data', () => {
    const p = fromOpenFoodFacts('8901063010031', { product_name: 'Marie biscuits', brands: 'Brand, Other', serving_size: '25 g', serving_quantity: 25, nutriments: { 'energy-kcal_100g': 440, proteins_100g: 8, sodium_100g: 0.44 } });
    expect(p.per.kcal).toBe(110);
    expect(p.per.sodium).toBeCloseTo(110);
    expect(p.brand).toBe('Brand');
  });
  it('falls back to kJ energy and salt → sodium', () => {
    const p = fromOpenFoodFacts('8901063010031', { product_name: 'Chips', nutriments: { 'energy-kj_100g': 2092, proteins_100g: 6, carbohydrates_100g: 53, fat_100g: 33, salt_100g: 1.5 } });
    expect(p.servingGrams).toBe(100);
    expect(p.per.kcal).toBeCloseTo(500, 0);
    expect(p.per.sodium).toBeCloseTo(600);
  });
  it('validates codes and handles not-found', async () => {
    await expect(lookupBarcode('123')).rejects.toThrow(/8–14/);
    const nf = vi.fn(async () => new Response(JSON.stringify({ status: 0 }), { status: 200 }));
    expect(await lookupBarcode('8901063010031', nf as unknown as typeof fetch)).toBeNull();
  });
});

describe('settings & data', () => {
  it('starts without personal details and validates edits', async () => {
    expect(await getTargets()).toMatchObject({ weightMin: 0, weightMax: 0, sleepMin: 7 });
    expect(await getProfile()).toMatchObject({ name: '', preferences: [], weightKg: null, heightCm: null, age: null });
    await expect(setTargets({ ...DEFAULT_TARGETS, proteinMin: 150, proteinMax: 100 })).rejects.toThrow();
  });
  it('export never includes the API key; delete wipes all', async () => {
    await setAiForTest();
    await addWater(250, TODAY);
    const data = await exportAll();
    expect(JSON.stringify(data)).not.toContain('secret-key');
    expect(data.water).toHaveLength(1);
    await deleteAll();
    expect(await db.water.count()).toBe(0);
  });
});

describe('body progress photos', () => {
  it('saves one photo per pose per date and lists dates', async () => {
    const { saveBodyPhoto, photoDates } = await import('./services/body');
    const img = 'data:image/jpeg;base64,AAAA';
    await addWeight(70.1, TODAY);
    await saveBodyPhoto('front', img, TODAY);
    await saveBodyPhoto('front', img, TODAY); // replaces
    await saveBodyPhoto('side', img, TODAY);
    await saveBodyPhoto('front', img, '2026-11-07');
    expect(await db.photos.count()).toBe(3);
    expect((await db.photos.where('pose').equals('side').first())?.weightKg).toBe(70.1);
    expect(await photoDates()).toEqual([TODAY, '2026-11-07']);
    await expect(saveBodyPhoto('front', 'not-an-image', TODAY)).rejects.toThrow();
  });
});

describe('AI food search', () => {
  const foodsReply = { foods: [
    { name: "Lay's Classic Salted", brand: "Lay's", category: 'packaged', serving: '1 small pack (27 g)', serving_grams: 27, per_100g: { kcal: 544, protein: 6.7, carbs: 52, fat: 34, fiber: 3.7, sugar: 1, saturated_fat: 14, sodium_mg: 630 } },
    { name: 'Kurkure Masala Munch', brand: 'Kurkure', category: 'packaged', serving: '1 pack (35 g)', serving_grams: 35, per_100g: { kcal: 2000, protein: 6, carbs: 60, fat: 31, sodium_mg: 910 } },
    { name: 'broken row', serving_grams: 0, per_100g: { kcal: 'n/a' } },
  ] };
  it('parses Gemini food lists, skipping broken rows', async () => {
    const { parseFoodSearch } = await import('./services/aiFoods');
    const list = parseFoodSearch(JSON.stringify(foodsReply), 'chips');
    expect(list.map((f) => f.name)).toEqual(["Lay's Classic Salted", 'Kurkure Masala Munch']);
    expect(list[0]).toMatchObject({ category: 'packaged', ai: true, serving: { label: '1 small pack (27 g)', grams: 27 }, aliases: ['chips'] });
    expect(list[0]!.per.sodium).toBeCloseTo(170.1);
    expect(list[0]!.per.kcal).toBeCloseTo(146.9, 1);
    // impossible 2000 kcal/100 g is corrected from the macros: (6+60)×4 + 31×9 = 543 kcal/100 g
    expect(list[1]!.per.kcal).toBeCloseTo(543 * 0.35);
  });
  it('asks Gemini with the query, caches the answer, and saves picked foods offline', async () => {
    const { searchFoodsAI, clearAiFoodCache } = await import('./services/aiFoods');
    clearAiFoodCache();
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      expect(String(init.body)).toContain('kurkure');
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(foodsReply) }] } }] }), { status: 200 });
    });
    const a = await searchFoodsAI('Kurkure', 'k', 'gemini-3.5-flash-lite', { fetchImpl: f as unknown as typeof fetch });
    const b = await searchFoodsAI('kurkure ', 'k', 'gemini-3.5-flash-lite', { fetchImpl: f as unknown as typeof fetch });
    expect(a).toHaveLength(2);
    expect(b).toBe(a);
    expect(f).toHaveBeenCalledTimes(1);
    const { saveCustomFood, allFoods } = await import('./services/food');
    const { id, ...rest } = a[1]!;
    await saveCustomFood({ ...rest, id: id.replace(/^ai-/, 'mine-ai-') });
    expect(searchFoods(await allFoods(), 'kurkure')[0]?.name).toBe('Kurkure Masala Munch');
  });
});

describe('accuracy', () => {
  it('every built-in food passes the energy check and hotel versions carry more oil and salt', () => {
    for (const f of FOODS) {
      const atw = 4 * f.per.protein + 4 * f.per.carbs + 9 * f.per.fat + 2 * f.per.fiber;
      expect(Math.abs(atw - f.per.kcal), f.name).toBeLessThanOrEqual(Math.max(20, f.per.kcal * 0.15));
      expect(['home', 'hotel', 'basic', 'packaged']).toContain(f.category);
    }
    for (const h of FOODS.filter((f) => f.id.endsWith('-hotel'))) {
      const home = FOODS.find((f) => f.id === h.id.replace(/-hotel$/, '-homemade'));
      if (!home) continue;
      expect(h.per.fat / h.serving.grams, h.name).toBeGreaterThan(home.per.fat / home.serving.grams);
      expect(h.per.sodium / h.serving.grams, h.name).toBeGreaterThan(home.per.sodium / home.serving.grams);
    }
    expect(FOODS.find((f) => f.id === 'moong-sprouts-raw')!.per.kcal).toBe(30);
  });
  it('sanitizes impossible AI values', async () => {
    const { sanitizePer100, fromPer100 } = await import('./domain/nutrition');
    const r = sanitizePer100({ ...ZERO, kcal: 50, protein: 80, carbs: 80, fat: 10, sugar: 200, satFat: 20, sodium: 99999 });
    expect(r.per100.protein + r.per100.carbs + r.per100.fat).toBeLessThanOrEqual(100.01);
    expect(r.per100.sugar).toBeLessThanOrEqual(r.per100.carbs);
    expect(r.per100.satFat).toBeLessThanOrEqual(r.per100.fat);
    expect(r.per100.kcal).toBeGreaterThan(300);
    expect(r.per100.sodium).toBe(8000);
    expect(fromPer100({ ...ZERO, kcal: 200, protein: 10 }, 150)).toMatchObject({ kcal: 300, protein: 15 });
  });
  it('reads per-100 g photo results and computes the portion', async () => {
    const { parseVisionText } = await import('./services/vision');
    const r = parseVisionText(JSON.stringify({ items: [{ name: 'Idli', portion: '3 idli', grams: 120, per_100g: { kcal: 142, protein: 4.5, carbs: 30, fat: 0.4, fiber: 1.5, sodium_mg: 290 }, confidence: 'high' }] }));
    expect(r.items[0]!.nutrients.kcal).toBeCloseTo(170.4);
    expect(r.items[0]!.nutrients.protein).toBeCloseTo(5.4);
    expect(r.items[0]!.nutrients.sodium).toBeCloseTo(348);
  });
  it('calculates targets from weight, height and age', async () => {
    const { calcTargets, bmr } = await import('./domain/targets');
    const keep = { sleepMin: 7, sleepMax: 9, weightMin: 69, weightMax: 70 };
    const d = { weightKg: 65, heightCm: 175, age: 22, sex: 'male' as const, activity: 'active' as const, goal: 'maintain' as const };
    expect(bmr(d)).toBeCloseTo(10 * 65 + 6.25 * 175 - 5 * 22 + 5);
    const { targets: t, tdee } = calcTargets(d, keep);
    expect(tdee).toBe(Math.round(1638.75 * 1.725));
    expect(t.kcal).toBe(2830);
    expect([t.proteinMin, t.proteinMax]).toEqual([91, 117]);
    expect(t.fat).toBe(85);
    expect(Math.abs(t.carbs * 4 + ((t.proteinMin + t.proteinMax) / 2) * 4 + t.fat * 9 - t.kcal)).toBeLessThanOrEqual(25);
    expect(t.waterMl).toBe(2250);
    expect(t.sodiumMax).toBe(2000);
    expect(t.weightMin).toBe(69);
  });
  it('profile details recalculate stored targets', async () => {
    const { setProfile, getProfile } = await import('./services/settings');
    await setProfile({ ...(await getProfile()), weightKg: 65, heightCm: 175, age: 22 });
    expect((await getTargets()).kcal).toBe(2540);
    await setProfile({ ...(await getProfile()), autoTargets: false, weightKg: 80 });
    expect((await getTargets()).kcal).toBe(2540);
  });
  it('upgrades old default saved meals to the corrected values', async () => {
    await db.savedMeals.put({ id: 'old', name: '2 boiled eggs', items: [{ name: 'Boiled egg', quantity: 2, unitLabel: '1 egg', nutrients: { ...ZERO, kcal: 156 } }], createdAt: '2026-11-01T00:00:00.000Z' });
    await db.settings.put({ key: 'seeded', value: true });
    await seedDefaults();
    const m = await db.savedMeals.get('old');
    expect(m!.items[0]!.nutrients.kcal).toBeCloseTo(143);
    expect(await db.savedMeals.count()).toBe(1); // deleted defaults are not brought back
  });
});

describe('micronutrients', () => {
  it('every food carries all micronutrients and dishes lose some vitamin C and folate when cooked', () => {
    for (const f of FOODS) for (const k of ['magnesium', 'zinc', 'vitA', 'folate', 'vitB12', 'vitD'] as const) expect(typeof f.per[k], `${f.name} ${k}`).toBe('number');
    const egg = FOODS.find((f) => f.id === 'boiled-egg')!.per;
    expect(egg.vitB12).toBeCloseTo(0.45, 1);
    expect(egg.vitD).toBeCloseTo(1.0, 1);
    expect(egg.vitA).toBeCloseTo(80, 0);
    const dal = FOODS.find((f) => f.id === 'dal-toor-homemade')!.per;
    expect(dal.folate).toBeCloseTo(456 * 0.3 * 0.65 + 19 * 0.15 * 0.65 + 15 * 0.2 * 0.65, 0);
    expect(FOODS.find((f) => f.id === 'palak-paneer-homemade')!.per.vitA).toBeGreaterThan(600);
  });
  it('old entries without the new micronutrients still add up', () => {
    const old = { ...ZERO } as Partial<typeof ZERO>;
    delete old.magnesium;
    delete old.vitD;
    const total = sumLogs([{ nutrients: { ...old, kcal: 100 } } as FoodLog, { nutrients: { ...ZERO, kcal: 50, magnesium: 40, vitD: 2 } } as FoodLog]);
    expect(total).toMatchObject({ kcal: 150, magnesium: 40, vitD: 2 });
  });
  it('reads micronutrients from barcode labels (grams → mg / µg)', () => {
    const p = fromOpenFoodFacts('1', { product_name: 'Fortified oats', nutriments: { 'energy-kcal_100g': 380, proteins_100g: 12, carbohydrates_100g: 66, fat_100g: 7, magnesium_100g: 0.13, zinc_100g: 0.003, 'vitamin-d_100g': 0.000005, 'vitamin-b12_100g': 0.000001 } });
    expect(p.per.magnesium).toBeCloseTo(130);
    expect(p.per.zinc).toBeCloseTo(3);
    expect(p.per.vitD).toBeCloseTo(5);
    expect(p.per.vitB12).toBeCloseTo(1);
  });
  it('calculated targets include ICMR micronutrient RDAs', async () => {
    const { calcTargets } = await import('./domain/targets');
    const t = calcTargets({ weightKg: 65, heightCm: 175, age: 22, sex: 'male', activity: 'active', goal: 'maintain' }, DEFAULT_TARGETS).targets;
    expect(t).toMatchObject({ magnesium: 440, zinc: 17, vitA: 1000, folate: 300, vitB12: 2.5, vitD: 15 });
  });
});

describe('no pre-filled personal details', () => {
  it('clears the old built-in name, preferences and weight goal once, keeping user changes', async () => {
    resetDbForTests();
    await db.settings.bulkPut([
      { key: 'profile', value: { name: 'Subinesh', heightCm: 172, preferences: ['No milk', '2 eggs daily', 'Hostel food', 'Indian dishes', 'Budget friendly', 'Homemade protein balls'] } },
      { key: 'targets', value: { ...DEFAULT_TARGETS, weightMin: 69, weightMax: 70 } },
      { key: 'seeded', value: 2 },
    ]);
    await seedDefaults();
    expect(await getProfile()).toMatchObject({ name: '', heightCm: 172, preferences: [] });
    expect(await getTargets()).toMatchObject({ weightMin: 0, weightMax: 0 });
    // a name the user types later is never cleared again
    await db.settings.put({ key: 'profile', value: { name: 'Subinesh', preferences: ['Veg'] } });
    await seedDefaults();
    expect(await getProfile()).toMatchObject({ name: 'Subinesh', preferences: ['Veg'] });
  });
});

describe('training plans', () => {
  it('reads a Gemini training plan into a 7-day week', async () => {
    const { parseTrainingReply } = await import('./services/trainingPlan');
    const plan = parseTrainingReply(JSON.stringify({ name: 'PPL', days: [
      { day: 1, title: 'Push', type: 'strength', exercises: [{ name: 'Bench press', group: 'Chest', sets: 4, reps_min: 8, reps_max: 10, unit: 'reps' }, { name: 'Plank', group: 'Core', sets: 3, reps_min: 45, reps_max: 45, unit: 'sec' }] },
      { day: 3, title: 'Easy run', type: 'run', exercises: [{ name: 'Run', sets: 1, reps_min: 25, reps_max: 25, unit: 'min' }] },
      { day: 9, title: 'bad', exercises: [] },
    ] }));
    expect(plan.days).toHaveLength(7);
    expect(plan.days[0]!.items[0]).toMatchObject({ name: 'Bench press', sets: 4, repsMin: 8, repsMax: 10, unit: 'reps', kind: 'strength' });
    expect(plan.days[0]!.items[1]).toMatchObject({ unit: 'sec', kind: 'timed' });
    expect(plan.days[2]).toMatchObject({ type: 'run', title: 'Easy run' });
    expect(plan.days[1]!.type).toBe('rest');
  });
  it('reads a typed training plan offline', async () => {
    const { parseTypedTraining } = await import('./services/trainingPlan');
    const r = parseTypedTraining('Monday: Chest + triceps\nBench press 4x8-10\nLunges 3x12 each leg\nPlank 3x45 sec\nStretching\nDay 3: Cardio\nRun 25 min\nSunday: Rest');
    expect(r.plan!.days[0]!.title).toBe('Chest + triceps');
    expect(r.plan!.days[0]!.items.map((i) => [i.name, i.sets, i.repsMin, i.repsMax, i.unit])).toEqual([
      ['Bench press', 4, 8, 10, 'reps'],
      ['Lunges', 3, 12, 12, 'reps each'],
      ['Plank', 3, 45, 45, 'sec'],
    ]);
    expect(r.problems[0]).toMatch(/Stretching/);
    expect(r.plan!.days[2]).toMatchObject({ type: 'run' });
    expect(r.plan!.days[2]!.items[0]).toMatchObject({ name: 'Run', repsMin: 25, unit: 'min' });
    expect(r.plan!.days[6]!.type).toBe('rest');
  });
});

describe('plan upload request', () => {
  it('sends the PDF inline to Gemini and reads the reply', async () => {
    const { readTrainingWithGemini } = await import('./services/trainingPlan');
    let body: { contents: { parts: { inline_data?: { mime_type: string; data: string } }[] }[] } | undefined;
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      const reply = { days: [{ day: 1, title: 'Push', exercises: [{ name: 'Bench press', sets: 3, reps_min: 10, reps_max: 10, unit: 'reps' }] }] };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 });
    });
    const plan = await readTrainingWithGemini({ file: { base64: 'JVBERi0=', mimeType: 'application/pdf' } }, 'key', 'gemini-3.5-flash-lite', { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(body!.contents[0]!.parts[1]!.inline_data).toEqual({ mime_type: 'application/pdf', data: 'JVBERi0=' });
    expect(plan.days[0]!.items[0]!.name).toBe('Bench press');
  });
  it('explains a failed upload with the real reason', async () => {
    const { readPlanWithGemini } = await import('./services/foodPlan');
    const fetchImpl = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(readPlanWithGemini({ text: 'Breakfast: idli' }, 'key', 'gemini-3.5-flash-lite', { fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toMatchObject({ message: /Could not reach Google/, detail: 'TypeError: Failed to fetch' });
  });
});

describe('accuracy against reference values (no exaggeration)', () => {
  // kcal per 100 g, typical published ranges (USDA FNDDS Indian dishes / IFCT recipes / restaurant data)
  const REF: [string, number, number][] = [
    ['idli-homemade', 120, 150], ['plain-dosa-homemade', 150, 200], ['chapati-homemade', 270, 320], ['steamed-rice', 120, 140],
    ['sambar-homemade', 50, 80], ['dal-toor-homemade', 85, 125], ['curd', 55, 70], ['boiled-egg', 140, 160], ['paneer', 250, 300],
    ['chicken-biryani-homemade', 140, 190], ['chicken-biryani-hotel', 160, 210], ['parotta-hotel', 300, 360], ['medu-vada-hotel', 250, 300],
    ['masala-dosa-hotel', 140, 175], ['chicken-curry-homemade', 120, 170], ['upma-homemade', 110, 150], ['banana', 85, 95],
  ];
  it.each(REF)('%s is within %i–%i kcal per 100 g', (id, lo, hi) => {
    const f = FOODS.find((x) => x.id === id)!;
    const per100 = (f.per.kcal / f.serving.grams) * 100;
    expect(per100).toBeGreaterThanOrEqual(lo);
    expect(per100).toBeLessThanOrEqual(hi);
  });
  it('protein per 100 g is not inflated', () => {
    const p100 = (id: string) => { const f = FOODS.find((x) => x.id === id)!; return (f.per.protein / f.serving.grams) * 100; };
    expect(p100('dal-toor-homemade')).toBeLessThan(6); // cooked dal ≈ 4–6 g / 100 g
    expect(p100('chicken-curry-homemade')).toBeLessThan(14);
    expect(p100('idli-homemade')).toBeLessThan(5.5);
    expect(p100('boiled-egg')).toBeCloseTo(12.6, 1);
  });
});

describe('coach', () => {
  const base = async () => {
    const { coach } = await import('./domain/coach');
    return (over: Partial<Parameters<typeof coach>[0]>) =>
      coach({ date: TODAY, hour: 14, logs: [], recentLogs: [], targets: DEFAULT_TARGETS, foods: FOODS, preferences: [], goal: 'maintain', waterMl: 2000, weights: [], ...over });
  };
  const log = (name: string, n: Partial<typeof ZERO>, extra: Partial<FoodLog> = {}): FoodLog => ({ id: crypto.randomUUID(), date: TODAY, meal: 'lunch', name, quantity: 1, unitLabel: '1 plate', nutrients: { ...ZERO, ...n }, source: 'search', createdAt: '2026-12-07T13:00:00.000Z', ...extra });

  it('does not nag about protein in the morning, but suggests a fix in the evening with exact numbers', async () => {
    const run = await base();
    const logs = [log('Idli', { kcal: 600, protein: 15, carbs: 120, fat: 3 })];
    expect(run({ hour: 9, logs }).some((c) => c.id === 'protein')).toBe(false);
    const evening = run({ hour: 19, logs }).find((c) => c.id === 'protein')!;
    expect(evening.title).toBe('82 g protein to go');
    expect(evening.action).toMatchObject({ kind: 'add-foods', meal: 'dinner' });
    // exact numbers from the food list
    const a = evening.action as { items: { foodId: string; servings: number }[] };
    const total = a.items.reduce((s2, it) => s2 + FOODS.find((f) => f.id === it.foodId)!.per.protein * it.servings, 0);
    expect(evening.body).toContain(`= ${total >= 10 ? Math.round(total) : Math.round(total * 10) / 10} g protein`);
  });
  it('respects vegetarian and no-egg preferences in suggestions', async () => {
    const run = await base();
    const logs = [log('Rice', { kcal: 600, protein: 10, carbs: 130, fat: 2 })];
    const veg = run({ hour: 19, logs, preferences: ['Vegetarian'] }).find((c) => c.id === 'protein')!;
    expect(veg.body).not.toMatch(/egg|chicken/i);
    const { allowedByPreferences } = await import('./domain/coach');
    const egg = FOODS.find((f) => f.id === 'boiled-egg')!;
    expect(allowedByPreferences(egg, ['Vegetarian'])).toBe(false);
    expect(allowedByPreferences(egg, ['Vegetarian', '2 eggs daily'])).toBe(true);
    expect(allowedByPreferences(FOODS.find((f) => f.id === 'curd')!, ['Vegan'])).toBe(false);
    expect(allowedByPreferences(FOODS.find((f) => f.id === 'peanuts-roasted')!, ['Peanut allergy'])).toBe(false);
  });
  it('flags duplicates, impossible calories and huge entries as fixes', async () => {
    const run = await base();
    const a = log('Dosa', { kcal: 160, protein: 4, carbs: 26, fat: 4 }, { createdAt: '2026-12-07T08:00:00.000Z', meal: 'breakfast' });
    const b = { ...a, id: 'dup', createdAt: '2026-12-07T08:01:00.000Z' };
    const wrong = log('My cookie', { kcal: 900, protein: 2, carbs: 20, fat: 5 });
    const huge = log('Biryani', { kcal: 3000, protein: 60, carbs: 400, fat: 120 });
    const items = run({ logs: [a, b, wrong, huge] });
    expect(items.slice(0, 3).every((c) => c.level === 'fix')).toBe(true);
    expect(items.find((c) => c.id === 'dup-dup')!.action).toMatchObject({ kind: 'delete-log', logId: 'dup' });
    expect(items.find((c) => c.id === `kcal-${wrong.id}`)!.action).toMatchObject({ kind: 'set-kcal', kcal: 133 });
    expect(items.find((c) => c.id === `big-${huge.id}`)!.action).toMatchObject({ kind: 'edit-log' });
  });
  it('explains sodium with the actual sources', async () => {
    const run = await base();
    const items = run({ logs: [log('Hotel biryani', { kcal: 740, sodium: 1200 }), log('Parotta', { kcal: 330, sodium: 900 })] });
    expect(items.find((c) => c.id === 'sodium')!.body).toContain('Hotel biryani (1,200 mg)');
  });
  it('estimates real maintenance from weight trend only with enough data', async () => {
    const { maintenanceFromTrend } = await import('./domain/coach');
    const days = Array.from({ length: 21 }, (_, k) => addDays(TODAY, -20 + k));
    const logs = days.map((d) => log('Food', { kcal: 2500 }, { date: d }));
    const weights = [0, 7, 14, 20].map((k, j) => ({ id: String(j), date: days[k]!, kg: 70 + 0.25 * (k / 7), createdAt: '' }));
    const est = maintenanceFromTrend(TODAY, logs, weights, DEFAULT_TARGETS)!;
    expect(est.kgPerWeek).toBeCloseTo(0.25, 2);
    expect(est.maintenance).toBe(Math.round((2500 - (0.25 / 7) * 7700) / 10) * 10); // 2225
    expect(maintenanceFromTrend(TODAY, logs.slice(0, 10), weights, DEFAULT_TARGETS)).toBeNull(); // too few logged days
  });
  it('gives plan guidance with additions from the food list', async () => {
    const { planGuidance } = await import('./domain/coach');
    const g = planGuidance({ ...ZERO, kcal: 1500, protein: 50, fiber: 10 }, DEFAULT_TARGETS, FOODS, []);
    expect(g[0]!.id).toBe('p-protein');
    expect(g.some((x) => x.id === 'p-kcal')).toBe(true);
  });
});

describe('food plans', () => {
  it('matches plan items to the food list only when confident', async () => {
    const { matchFood } = await import('./services/foodPlan');
    expect(matchFood('Idli')?.id).toBe('idli-homemade');
    expect(matchFood('Egg white')?.id).toBe('egg-white-boiled');
    expect(matchFood('boiled eggs')?.id).toBe('boiled-egg');
    expect(matchFood('Quinoa salad')).toBeUndefined();
    expect(matchFood('rice')?.id).toBe('steamed-rice');
    expect(matchFood('Curd')?.id).toBe('curd');
    expect(matchFood('dal')?.id).toBe('dal-toor-homemade');
  });
  it('reads a Gemini plan: food-list values where matched, checked Gemini values otherwise', async () => {
    const { parsePlanReply, dayTotal, planDayForDate } = await import('./services/foodPlan');
    const reply = {
      name: 'Coach plan',
      days: [
        { label: 'Every day', weekdays: [], meals: [
          { meal: 'Breakfast', time: '8:00', items: [{ name: 'Idli', amount: '3 pieces', grams: 120, count: 3, per_100g: { kcal: 999 } }, { name: 'Boiled egg', amount: '2', grams: 100, count: 2, per_100g: {} }] },
          { meal: 'Post-workout', items: [{ name: 'Quinoa salad', amount: '1 bowl', grams: 200, per_100g: { kcal: 2000, protein: 4, carbs: 20, fat: 3, fiber: 3, magnesium_mg: 60, folate_ug: 40 } }] },
          { meal: 'Evening snack', items: [{ name: 'Banana', amount: '1', grams: 118, count: 1, per_100g: {} }] },
        ] },
      ],
    };
    const plan = parsePlanReply(JSON.stringify(reply));
    const day = plan.days[0]!;
    expect(day.meals.map((m) => m.meal)).toEqual(['breakfast', 'snack']);
    const idli = day.meals[0]!.items[0]!;
    const ref = FOODS.find((f) => f.id === 'idli-homemade')!;
    expect(idli).toMatchObject({ basis: 'food-list', grams: 120 });
    expect(idli.nutrients.kcal).toBeCloseTo(ref.per.kcal * 3);
    const quinoa = day.meals[1]!.items[0]!;
    expect(quinoa.basis).toBe('gemini');
    // 2000 kcal/100 g is impossible → corrected from macros (4×4 + 20×4 + 3×9 + 3×2 = 129) × 2
    expect(quinoa.nutrients.kcal).toBeCloseTo(258);
    expect(quinoa.nutrients.magnesium).toBeCloseTo(120);
    expect(day.meals[1]!.items).toHaveLength(2); // post-workout + evening snack merged into Snacks
    expect(planDayForDate(plan, 3)).toBe(day);
    expect(dayTotal(day).kcal).toBeGreaterThan(400);
  });
  it('reads a typed plan offline, with per-day menus and grams', async () => {
    const { parseTypedPlan, planDayForDate } = await import('./services/foodPlan');
    const r = parseTypedPlan('Mon/Thu:\nBreakfast: 3 idli, sambar\nLunch: 150 g curd, 1 chapati, quinoa\nSunday:\nDinner - 2 boiled eggs');
    expect(r.notFound).toEqual(['quinoa']);
    expect(r.plan!.days).toHaveLength(2);
    expect(r.plan!.days[0]).toMatchObject({ weekdays: [1, 4] });
    const lunch = r.plan!.days[0]!.meals.find((m) => m.meal === 'lunch')!;
    expect(lunch.items[0]).toMatchObject({ name: 'Curd', grams: 150 });
    expect(lunch.items[0]!.nutrients.kcal).toBeCloseTo(91.5);
    expect(planDayForDate(r.plan!, 7)?.meals[0]?.meal).toBe('dinner');
    expect(planDayForDate(r.plan!, 2)).toBeUndefined();
  });
  it('saves a plan and logs a planned meal in one tap', async () => {
    const { parseTypedPlan, savePlan, getPlan, logPlannedMeal } = await import('./services/foodPlan');
    const { plan } = parseTypedPlan('Breakfast: 3 idli, sambar');
    await savePlan(plan!);
    const saved = (await getPlan())!;
    await logPlannedMeal(saved.days[0]!.meals[0]!, TODAY);
    const logs = await db.foodLogs.toArray();
    expect(logs.map((l) => [l.name, l.source, l.meal]).sort()).toEqual([['Idli (homemade)', 'plan', 'breakfast'], ['Sambar (homemade)', 'plan', 'breakfast']]);
  });
});

describe('restore backup', () => {
  it('round-trips an export, merges without duplicates, and keeps the API key', async () => {
    const { restoreBackup } = await import('./services/data');
    const { setAi, getAi } = await import('./services/settings');
    await seedDefaults();
    await logQuick('lunch', 'Thali', 600, 18, 0, 0, TODAY);
    await addWater(500, TODAY);
    await setSleep(7, TODAY);
    await addWeight(70, TODAY);
    await setTargets({ ...DEFAULT_TARGETS, kcal: 2400 });
    const backup = JSON.stringify(await exportAll());
    await deleteAll();
    await setAi({ geminiKey: 'phone-key', geminiModel: 'gemini-3.5-flash-lite' });
    await setSleep(5, TODAY); // a different local row for the same date
    const r1 = await restoreBackup(backup);
    expect(r1.tables['food logs']).toBe(1);
    expect(await db.foodLogs.count()).toBe(1);
    expect(await db.savedMeals.count()).toBe(0);
    expect((await db.sleep.toArray()).map((x) => x.hours)).toEqual([7]);
    expect((await getTargets()).kcal).toBe(2400);
    expect((await getAi()).geminiKey).toBe('phone-key');
    await restoreBackup(backup); // again: no duplicates
    expect(await db.foodLogs.count()).toBe(1);
    expect(await db.water.count()).toBe(1);
  });
  it('rejects files that are not SubiPulse backups', async () => {
    const { restoreBackup } = await import('./services/data');
    await expect(restoreBackup('hello')).rejects.toThrow(/not a SubiPulse backup/);
    await expect(restoreBackup(JSON.stringify({ app: 'Other' }))).rejects.toThrow(/not a SubiPulse backup/);
    await expect(restoreBackup(JSON.stringify({ app: 'SubiPulse', schemaVersion: 9 }))).rejects.toThrow(/newer version/);
  });
});
