import { z } from 'zod';
import type { FoodItem } from '../data/foodTypes';
import { askGemini, VisionError, type AnalyzeOptions } from './vision';

export const FOOD_SEARCH_PROMPT = (query: string) => `You are a nutrition database for India.
The user searched for: "${query.replace(/"/g, "'").slice(0, 80)}".
List up to 8 real foods that match — packaged brands and flavours (e.g. Lay's, Kurkure, Haldiram's, Britannia, Amul), Indian sweets (mittai), street food, restaurant dishes, fruits or home-cooked dishes.
Use a common serving size Indians actually eat (e.g. "1 small pack (27 g)", "1 piece", "1 bowl"). For packaged foods use the brand's label values when you know them.
Respond ONLY with JSON:
{"foods":[{"name":"","brand":"","serving":"","grams":0,"kcal":0,"protein":0,"carbs":0,"fat":0,"fiber":0,"sugar":0,"saturated_fat":0,"sodium_mg":0,"iron_mg":0,"calcium_mg":0,"potassium_mg":0,"vitamin_c_mg":0}]}
If nothing edible matches, return {"foods":[]}.`;

const num = z.coerce.number().min(0).max(20000).catch(0);
const foodSchema = z.object({
  name: z.string().trim().min(1).max(100),
  brand: z.string().trim().max(60).optional().catch(undefined),
  serving: z.string().trim().max(60).catch('1 serving'),
  grams: num,
  kcal: num, protein: num, carbs: num, fat: num, fiber: num, sugar: num, saturated_fat: num,
  sodium_mg: num, iron_mg: num, calcium_mg: num, potassium_mg: num, vitamin_c_mg: num,
});
const replySchema = z.object({ foods: z.array(z.unknown()).max(20) });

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
    if (!p.success || p.data.kcal <= 0) continue; // skip broken rows instead of failing the whole search
    const d = p.data;
    const brand = d.brand && !d.name.toLowerCase().includes(d.brand.toLowerCase()) ? d.brand : undefined;
    const name = brand ? `${d.name} (${brand})` : d.name;
    out.push({
      id: `ai-${slug(name)}-${slug(d.serving)}`,
      name,
      aliases: [query.toLowerCase()],
      category: 'ai',
      serving: { label: d.serving, grams: d.grams },
      per: {
        kcal: d.kcal, protein: d.protein, carbs: d.carbs, fat: d.fat, fiber: d.fiber, sugar: d.sugar, satFat: d.saturated_fat,
        sodium: d.sodium_mg, iron: d.iron_mg, calcium: d.calcium_mg, potassium: d.potassium_mg, vitC: d.vitamin_c_mg,
      },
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
