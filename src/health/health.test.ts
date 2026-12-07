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
    expect(searchFoods(FOODS, 'paruppu')[0]?.id).toBe('dal-toor');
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
    const dosa = FOODS.find((f) => f.id === 'plain-dosa')!;
    await logFromFood(dosa, 2, 'breakfast', TODAY);
    await logQuick('snack', 'Tea stall bun', 220, 5, 0, 0, TODAY);
    await seedDefaults();
    await seedDefaults(); // idempotent
    const meals = await db.savedMeals.toArray();
    expect(meals).toHaveLength(4);
    await logSavedMeal(meals.find((m) => m.name === '2 boiled eggs')!, 'breakfast', TODAY);
    const logs = await db.foodLogs.where('date').equals(TODAY).toArray();
    expect(logs).toHaveLength(3);
    expect(Math.round(sumLogs(logs).kcal)).toBe(340 + 220 + 156);
  });

  it('rejects invalid entries', async () => {
    await expect(addFoodLog({ meal: 'lunch', name: '', quantity: 1, unitLabel: 'x', nutrients: ZERO, source: 'quick' }, TODAY)).rejects.toThrow();
    await expect(addFoodLog({ meal: 'lunch', name: 'x', quantity: 1, unitLabel: 'x', nutrients: { ...ZERO, kcal: -5 }, source: 'quick' }, TODAY)).rejects.toThrow();
    await expect(saveMeal('Empty', [])).rejects.toThrow();
  });

  it('rescales nutrients when quantity changes', async () => {
    const dosa = FOODS.find((f) => f.id === 'plain-dosa')!;
    const row = await logFromFood(dosa, 1, 'breakfast', TODAY);
    await updateFoodLogQuantity(row.id, 3);
    expect((await db.foodLogs.get(row.id))?.nutrients.kcal).toBeCloseTo(510);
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
