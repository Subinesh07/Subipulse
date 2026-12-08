import { z } from 'zod';
import { estimateRange, fromPer100, sanitizePer100, scaleNutrients } from '../domain/nutrition';
import type { Nutrients } from '../domain/types';

/** One food the model sees on the plate. */
export interface DetectedItem {
  name: string;
  portion: string;
  /** Estimated weight on the plate, as served. The user can change it. */
  grams: number;
  /** Values per 100 g as served, after sanity checks. */
  per100: Nutrients;
  /** Nutrients for `grams` (= per100 × grams / 100). */
  nutrients: Nutrients;
  confidence: 'high' | 'medium' | 'low';
  fixes: string[];
}

export interface PlateAnalysis {
  items: DetectedItem[];
  kcalRange: { low: number; high: number };
  note?: string | undefined;
}

export type MealSource = 'home' | 'hotel';

const num = z.coerce.number().min(0).max(100000).catch(0);
const per100Schema = z.object({
  kcal: num, protein: num, carbs: num, fat: num, fiber: num, sugar: num, saturated_fat: num,
  sodium_mg: num, iron_mg: num, calcium_mg: num, potassium_mg: num, vitamin_c_mg: num,
  magnesium_mg: num, zinc_mg: num, vitamin_a_ug: num, folate_ug: num, vitamin_b12_ug: num, vitamin_d_ug: num,
}).partial().catch({});
const itemSchema = z.object({
  name: z.string().min(1).max(120),
  portion: z.string().max(80).catch('1 serving'),
  grams: num,
  per_100g: per100Schema.optional(),
  confidence: z.enum(['high', 'medium', 'low']).catch('medium'),
}).passthrough();
const responseSchema = z.object({ items: z.array(itemSchema).max(20), note: z.string().max(300).optional() });

type RawNutr = z.infer<typeof per100Schema>;
export function toNutrients(r: RawNutr): Nutrients {
  return {
    kcal: r.kcal ?? 0, protein: r.protein ?? 0, carbs: r.carbs ?? 0, fat: r.fat ?? 0, fiber: r.fiber ?? 0, sugar: r.sugar ?? 0,
    satFat: r.saturated_fat ?? 0, sodium: r.sodium_mg ?? 0, iron: r.iron_mg ?? 0, calcium: r.calcium_mg ?? 0,
    potassium: r.potassium_mg ?? 0, vitC: r.vitamin_c_mg ?? 0,
    magnesium: r.magnesium_mg ?? 0, zinc: r.zinc_mg ?? 0, vitA: r.vitamin_a_ug ?? 0, folate: r.folate_ug ?? 0,
    vitB12: r.vitamin_b12_ug ?? 0, vitD: r.vitamin_d_ug ?? 0,
  };
}

const NUTR_JSON = '{"kcal":0,"protein":0,"carbs":0,"fat":0,"fiber":0,"sugar":0,"saturated_fat":0,"sodium_mg":0,"potassium_mg":0,"calcium_mg":0,"iron_mg":0,"magnesium_mg":0,"zinc_mg":0,"vitamin_a_ug":0,"vitamin_c_mg":0,"vitamin_d_ug":0,"vitamin_b12_ug":0,"folate_ug":0}';

export const PROMPT = (source: MealSource) => `You are a careful nutrition estimator for Indian and international food.
This meal is ${source === 'hotel' ? 'from a hotel/restaurant: assume restaurant cooking with more oil, ghee, butter and salt than home cooking, and restaurant portion sizes' : 'homemade: assume normal home cooking with moderate oil and salt'}.
List every distinct food item in the photo. For each item:
- "grams": your best estimate of the item's weight on the plate, as served (cooked).
- "per_100g": nutrients PER 100 GRAMS of the item as served (NOT for the whole portion). Include cooking oil and salt in these values.
Use standard food-composition values (IFCT 2017 / USDA). Calories must agree with the macros (4 kcal/g protein and carbs, 9 kcal/g fat). Give ALL micronutrients from food-composition tables (vitamin A as µg RAE, folate as µg DFE); use 0 only when the food truly has none (e.g. no B12 or vitamin D in plant foods).
Respond ONLY with JSON of this shape:
{"items":[{"name":"","portion":"e.g. 2 idli / 1 bowl","grams":0,"per_100g":${NUTR_JSON},"confidence":"high|medium|low"}],"note":"optional short tip"}
If there is no food in the photo, return {"items":[],"note":"No food found"}.`;

export class VisionError extends Error {
  constructor(message: string, readonly kind: 'no-key' | 'network' | 'api' | 'parse', readonly detail?: string) {
    super(message);
  }
}

/**
 * Tried in order when the chosen model is overloaded, unavailable on the free tier or renamed.
 * Model ids from Google's model list (Dec 2026); the user's own choice always goes first.
 */
export const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-2.5-flash'];

/** Per-request time limit and overall budget, so the screen never hangs. */
export const REQUEST_TIMEOUT_MS = 20_000;
export const TOTAL_BUDGET_MS = 45_000;

/**
 * Keep "thinking" as short as each model allows — reading a plate doesn't need deep reasoning.
 * Flash-Lite already defaults to minimal; Gemini 3.7/3.8 Flash can't go below low; 2.5 can switch it off.
 */
export function thinkingFor(model: string): Record<string, unknown> | undefined {
  if (/flash-lite/.test(model)) return undefined;
  if (/^gemini-2\.5/.test(model)) return { thinkingBudget: 0 };
  if (/^gemini-3/.test(model)) return { thinkingLevel: 'low' };
  return undefined;
}

/** Statuses worth trying again / with another model. 400 and 403 are key or request problems — retrying won't help. */
const RETRYABLE = new Set([404, 408, 429, 500, 502, 503, 504]);

function friendly(status: number): string {
  if (status === 400) return 'Google rejected the request. Check your API key in Me → Photo AI.';
  if (status === 401 || status === 403) return 'Your API key was not accepted. Create a new key at aistudio.google.com/apikey and paste it in Me → Photo AI.';
  if (status === 404) return 'The AI model was not found — update the model name in Me → Photo AI.';
  if (status === 429) return 'Free limit reached for now. Try again later or log by search.';
  if (status >= 500) return "Google's AI is busy right now. Try again in a minute or log by search.";
  return 'The AI service had a problem. Try again in a minute.';
}

/** Pulls Google's own error text (e.g. "API key not valid", "model is overloaded") for display. */
async function googleError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { message?: string; status?: string } };
    const msg = j.error?.message?.replace(/\s+/g, ' ').trim();
    return `${res.status}${j.error?.status ? ` ${j.error.status}` : ''}${msg ? `: ${msg.slice(0, 220)}` : ''}`;
  } catch {
    return String(res.status);
  }
}

export function parseVisionText(text: string): PlateAnalysis {
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  let raw: unknown;
  try {
    raw = JSON.parse(cleaned);
  } catch {
    throw new VisionError('The AI reply was not readable. Try again or log it by search.', 'parse');
  }
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) throw new VisionError('The AI reply was incomplete. Try again or log it by search.', 'parse');
  const items: DetectedItem[] = [];
  for (const i of parsed.data.items) {
    const grams = Math.min(2000, i.grams);
    let p100: Nutrients;
    if (i.per_100g && Object.keys(i.per_100g).length) p100 = toNutrients(i.per_100g);
    else {
      // Older reply shape: values for the whole portion → convert to per 100 g.
      const flat = toNutrients(per100Schema.parse(i));
      if (grams <= 0) continue;
      p100 = scaleNutrients(flat, 100 / grams);
    }
    if (grams <= 0) continue;
    const { per100, fixes } = sanitizePer100(p100);
    items.push({ name: i.name, portion: i.portion, grams, per100, nutrients: fromPer100(per100, grams), confidence: i.confidence, fixes });
  }
  const total = items.reduce((s, i) => s + i.nutrients.kcal, 0);
  return { items, kcalRange: estimateRange(total), note: parsed.data.note };
}

export interface AnalyzeOptions {
  fetchImpl?: typeof fetch;
  /** Wait between attempts (ms). Tests pass 0. */
  retryDelayMs?: number;
  timeoutMs?: number;
  totalBudgetMs?: number;
  /** Lets the user cancel from the screen. */
  signal?: AbortSignal;
  /** Called with the model being tried, so the screen can say what is happening. */
  onAttempt?: (model: string, attempt: number) => void;
}

/**
 * Sends the photo to Google's Gemini API with the user's own key (stored only on this phone).
 * Each request has a time limit; busy servers get one retry; then other fast models are tried.
 * Errors carry Google's own reason in `detail` so the screen can show it.
 */
export async function analyzePlate(base64: string, mimeType: string, apiKey: string, model: string, opts: AnalyzeOptions & { source?: MealSource } = {}): Promise<PlateAnalysis & { model: string }> {
  const r = await askGemini([{ text: PROMPT(opts.source ?? 'home') }, { inline_data: { mime_type: mimeType, data: base64 } }], apiKey, model, opts);
  return { ...parseVisionText(r.text), model: r.model };
}

/** Shared Gemini call: JSON reply, time limits, retries and model fallback. Returns the raw text. */
export async function askGemini(parts: unknown[], apiKey: string, model: string, opts: AnalyzeOptions = {}): Promise<{ text: string; model: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const delay = opts.retryDelayMs ?? 1500;
  const timeout = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const deadline = Date.now() + (opts.totalBudgetMs ?? TOTAL_BUDGET_MS);
  if (!apiKey.trim()) throw new VisionError('Add your free Gemini API key in Me → Photo AI first.', 'no-key');
  const models = [model.trim(), ...FALLBACK_MODELS].filter((m, i, a) => m && a.indexOf(m) === i);
  let lastStatus = 0;
  let lastDetail = '';
  let n = 0;

  for (const m of models) {
    let thinking = thinkingFor(m);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (opts.signal?.aborted) throw new VisionError('Cancelled.', 'network', 'cancelled');
      const remaining = deadline - Date.now();
      if (remaining <= 1000) throw new VisionError('This is taking too long. Try again, or log it by search.', 'api', lastDetail || 'time limit reached');
      opts.onAttempt?.(m, ++n);
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort();
      opts.signal?.addEventListener('abort', onAbort);
      const timer = setTimeout(() => ctrl.abort(), Math.min(timeout, remaining));
      let res: Response;
      try {
        res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: { responseMimeType: 'application/json', ...(thinking ? { thinkingConfig: thinking } : {}) },
          }),
        });
      } catch (err) {
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        if (opts.signal?.aborted) throw new VisionError('Cancelled.', 'network', 'cancelled');
        if (ctrl.signal.aborted) {
          // Too slow: don't wait again on the same model — move on to the next (faster) one.
          lastDetail = `${m} → no answer in ${Math.round(Math.min(timeout, remaining) / 1000)} s`;
          break;
        }
        const why = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        const big = JSON.stringify(parts).length > 4_000_000;
        throw new VisionError(
          big ? 'Could not send the file to Google — it may be too big. Try a smaller PDF or a screenshot of each page.' : 'Could not reach Google. Check the internet connection and try again.',
          'network',
          why,
        );
      }
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      if (res.ok) {
        const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]; promptFeedback?: { blockReason?: string } };
        if (data.promptFeedback?.blockReason) throw new VisionError('Google could not process this request. Try again or log by search.', 'api', `blocked: ${data.promptFeedback.blockReason}`);
        const text = data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('') ?? '';
        return { text, model: m };
      }
      lastStatus = res.status;
      lastDetail = `${m} → ${await googleError(res)}`;
      // A model that rejects the thinking setting: retry the same model once without it.
      if (res.status === 400 && thinking && /think/i.test(lastDetail) && attempt === 0) {
        thinking = undefined;
        continue;
      }
      if (!RETRYABLE.has(res.status)) throw new VisionError(friendly(res.status), 'api', lastDetail);
      if (res.status >= 500 && attempt === 0) {
        if (delay) await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      break;
    }
  }
  if (!lastStatus) throw new VisionError('Google took too long to answer. Try again, or log it by search.', 'api', lastDetail);
  throw new VisionError(friendly(lastStatus), 'api', lastDetail);
}

/** Tiny text-only call to check that a key and model work. Returns null on success or a reason. */
export async function testKey(apiKey: string, model: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  if (!apiKey.trim()) return 'No key entered.';
  try {
    const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.trim())}:generateContent`, {
      method: 'POST',
      signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(15_000) : undefined,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the single word OK.' }] }], generationConfig: thinkingFor(model.trim()) ? { thinkingConfig: thinkingFor(model.trim()) } : undefined }),
    });
    return res.ok ? null : `${friendly(res.status)} (${await googleError(res)})`;
  } catch (e) {
    return e instanceof DOMException && e.name === 'TimeoutError' ? 'Google took more than 15 s to answer — try again, or pick a Flash-Lite model.' : 'No internet connection.';
  }
}

/** Read a picked/taken image file, downscale to keep uploads small, return base64 without the data: prefix. */
export async function fileToBase64(file: Blob, maxSide = 896, quality = 0.78): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return { base64: dataUrl.split(',')[1] ?? '', mimeType: 'image/jpeg', previewUrl: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}
