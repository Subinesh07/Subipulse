import { z } from 'zod';
import type { FoodCategory, FoodItem } from '../data/foodTypes';
import { fromPer100, sanitizePer100 } from '../domain/nutrition';
import { askGemini, toNutrients, VisionError, type AnalyzeOptions } from './vision';

const NUTR_JSON = '{"kcal":0,"protein":0,"carbs":0,"fat":0,"fiber":0,"sugar":0,"saturated_fat":0,"sodium_mg":0,"potassium_mg":0,"calcium_mg":0,"iron_mg":0,"magnesium_mg":0,"zinc_mg":0,"vitamin_a_ug":0,"vitamin_c_mg":0,"vitamin_d_ug":0,"vitamin_b12_ug":0,"folate_ug":0}';

export const FOOD_SEARCH_PROMPT = (query: string) => `You are a nutrition database for India.
The user searched for: "${query.replace(/"/g, "'").slice(0, 80)}".
List up to 6 real foods that match. For dishes that people eat both at home and outside, give BOTH a homemade version and a hotel/restaurant version (hotel = more oil, ghee, butter, salt and a bigger portion).
Include packaged brands and flavours when relevant (Lay's, Kurkure, Haldiram's, Britannia, Amul…), Indian sweets (mittai), street food and fruits.
For each food give:
- "category": "homemade" | "hotel" | "packaged" | "basic"
- "serving": a common serving Indians eat (e.g. "1 small pack (27 g)", "1 piece", "1 bowl (150 g)") and "serving_grams": its weight in grams
- "per_100g": nutrients PER 100 GRAMS (for packaged foods use the brand's label per 100 g when you know it)
Calories must agree with the macros (4 kcal/g protein and carbs, 9 kcal/g fat). Give ALL micronutrients from food-composition tables (vitamin A as µg RAE, folate as µg DFE); use 0 only when the food truly has none (e.g. no B12 or vitamin D in plant foods).
Respond ONLY with JSON: {"foods":[{"name":"","brand":"","category":"","serving":"","serving_grams":0,"per_100g":${NUTR_JSON}}]}
If nothing edible matches, return {"foods":[]}.`;

const num = z.coerce.number().min(0).max(100000).catch(0);
const foodSchema = z.object({
  name: z.string().trim().min(1).max(100),
  brand: z.string().trim().max(60).optional().catch(undefined),
  category: z.enum(['homemade', 'hotel', 'packaged', 'basic']).catch('homemade'),
  serving: z.string().trim().max(60).catch('1 serving'),
  serving_grams: num,
  per_100g: z.record(z.string(), z.unknown()).catch({}),
});
const replySchema = z.object({ foods: z.array(z.unknown()).max(20) });
const CAT: Record<string, FoodCategory> = { homemade: 'home', hotel: 'hotel', packaged: 'packaged', basic: 'basic' };

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

export function parseFoodSearch(text: string, query: string): FoodItem[] {
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  let raw: unknown;
  try {
    raw = JSON.parse(cleaned);
  } catch {
    throw new VisionError('The AI reply was not readable. Try again.', 'parse');
  }
  const r = replySchema.safeParse(raw);
  if (!r.success) throw new VisionError('The AI reply was incomplete. Try again.', 'parse');
  const out: FoodItem[] = [];
  for (const f of r.data.foods) {
    const p = foodSchema.safeParse(f);
    if (!p.success || p.data.serving_grams <= 0) continue;
    const d = p.data;
    const p100raw = Object.fromEntries(Object.entries(d.per_100g).map(([k, v]) => [k, Number(v) || 0]));
    const { per100 } = sanitizePer100(toNutrients(p100raw));
    if (per100.kcal <= 0) continue; // skip broken rows instead of failing the whole search
    const brand = d.brand && !d.name.toLowerCase().includes(d.brand.toLowerCase()) ? d.brand : undefined;
    const name = brand ? `${d.name} (${brand})` : d.name;
    const grams = Math.min(2000, d.serving_grams);
    const label = /\d/.test(d.serving) ? d.serving : `${d.serving} (${Math.round(grams)} g)`;
    out.push({
      id: `ai-${slug(name)}-${CAT[d.category]}-${slug(label)}`,
      name,
      aliases: [query.toLowerCase()],
      category: CAT[d.category] ?? 'home',
      serving: { label, grams },
      per: fromPer100(per100, grams),
      source: 'Gemini estimate (per 100 g, checked by the app)',
      ai: true,
    });
  }
  return out.filter((f, i, a) => a.findIndex((x) => x.id === f.id) === i);
}

const cache = new Map<string, FoodItem[]>();

/** Ask Gemini for foods matching a search. Results are cached for this session. */
export async function searchFoodsAI(query: string, apiKey: string, model: string, opts: AnalyzeOptions = {}): Promise<FoodItem[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hit = cache.get(q);
  if (hit) return hit;
  const r = await askGemini([{ text: FOOD_SEARCH_PROMPT(q) }], apiKey, model, { totalBudgetMs: 30_000, timeoutMs: 15_000, ...opts });
  const foods = parseFoodSearch(r.text, q);
  cache.set(q, foods);
  return foods;
}

export function clearAiFoodCache() {
  cache.clear();
}
