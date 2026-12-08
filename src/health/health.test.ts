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
    const meals = await db.savedMeals.toArray();
    expect(meals).toHaveLength(4);
    await logSavedMeal(meals.find((m) => m.name === '2 boiled eggs')!, 'breakfast', TODAY);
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
  it('defaults come from the plan and validate edits', async () => {
    expect(await getTargets()).toMatchObject({ proteinMin: 97, proteinMax: 125, weightMin: 69, weightMax: 70, sleepMin: 7 });
    expect((await getProfile()).name).toBe('Subinesh');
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
    expect((await getTargets()).kcal).toBe(2830);
    await setProfile({ ...(await getProfile()), autoTargets: false, weightKg: 80 });
    expect((await getTargets()).kcal).toBe(2830);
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
    expect(await db.savedMeals.count()).toBe(4);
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
