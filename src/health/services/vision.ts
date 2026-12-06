import { z } from 'zod';
import { estimateRange } from '../domain/nutrition';
import type { Nutrients } from '../domain/types';

/** One food the model sees on the plate. Nutrients are for the estimated portion. */
export interface DetectedItem {
  name: string;
  portion: string;
  grams: number;
  nutrients: Nutrients;
  confidence: 'high' | 'medium' | 'low';
}

export interface PlateAnalysis {
  items: DetectedItem[];
  kcalRange: { low: number; high: number };
  note?: string | undefined;
}

const num = z.coerce.number().min(0).catch(0);
const itemSchema = z.object({
  name: z.string().min(1).max(120),
  portion: z.string().max(80).catch('1 serving'),
  grams: num,
  kcal: num, protein: num, carbs: num, fat: num, fiber: num, sugar: num, saturated_fat: num,
  sodium_mg: num, iron_mg: num, calcium_mg: num, potassium_mg: num, vitamin_c_mg: num,
  confidence: z.enum(['high', 'medium', 'low']).catch('medium'),
});
const responseSchema = z.object({ items: z.array(itemSchema).max(20), note: z.string().max(300).optional() });

export const PROMPT = `You are a nutrition estimator for Indian and international food.
Look at the photo and list every distinct food item you can see.
For each item estimate the portion actually on the plate and its nutrients for THAT portion.
Respond ONLY with JSON of this shape:
{"items":[{"name":"","portion":"e.g. 2 pieces / 1 bowl","grams":0,"kcal":0,"protein":0,"carbs":0,"fat":0,"fiber":0,"sugar":0,"saturated_fat":0,"sodium_mg":0,"iron_mg":0,"calcium_mg":0,"potassium_mg":0,"vitamin_c_mg":0,"confidence":"high|medium|low"}],"note":"optional short tip"}
If there is no food in the photo, return {"items":[],"note":"No food found"}.`;

export class VisionError extends Error {
  constructor(message: string, readonly kind: 'no-key' | 'network' | 'api' | 'parse') {
    super(message);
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
  const items: DetectedItem[] = parsed.data.items.map((i) => ({
    name: i.name,
    portion: i.portion,
    grams: i.grams,
    confidence: i.confidence,
    nutrients: {
      kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat, fiber: i.fiber, sugar: i.sugar, satFat: i.saturated_fat,
      sodium: i.sodium_mg, iron: i.iron_mg, calcium: i.calcium_mg, potassium: i.potassium_mg, vitC: i.vitamin_c_mg,
    },
  }));
  const total = items.reduce((s, i) => s + i.nutrients.kcal, 0);
  return { items, kcalRange: estimateRange(total), note: parsed.data.note };
}

/**
 * Sends the photo to Google's Gemini API with the user's own key (stored only on this phone).
 * Needs internet. Errors are turned into friendly messages.
 */
export async function analyzePlate(base64: string, mimeType: string, apiKey: string, model: string, fetchImpl: typeof fetch = fetch): Promise<PlateAnalysis> {
  if (!apiKey.trim()) throw new VisionError('Add your free Gemini API key in Me → Photo AI first.', 'no-key');
  let res: Response;
  try {
    res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: mimeType, data: base64 } }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      }),
    });
  } catch {
    throw new VisionError('No internet connection. Photo logging needs internet — search works offline.', 'network');
  }
  if (!res.ok) {
    const hint =
      res.status === 400 || res.status === 403 ? 'Check your API key in Me → Photo AI.'
      : res.status === 404 ? 'The AI model name may have changed — update it in Me → Photo AI.'
      : res.status === 429 ? 'Free limit reached for now. Try again later or log by search.'
      : 'The AI service had a problem. Try again in a minute.';
    throw new VisionError(hint, 'api');
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  return parseVisionText(text);
}

/** Read a picked/taken image file, downscale to keep uploads small, return base64 without the data: prefix. */
export async function fileToBase64(file: Blob, maxSide = 1280): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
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
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return { base64: dataUrl.split(',')[1] ?? '', mimeType: 'image/jpeg', previewUrl: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}
