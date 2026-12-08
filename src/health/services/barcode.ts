import type { Nutrients } from '../domain/types';
import { fromPer100, sanitizePer100 } from '../domain/nutrition';

export interface PackagedFood {
  code: string;
  name: string;
  brand?: string | undefined;
  servingLabel: string;
  servingGrams: number;
  /** Nutrients per serving (or per 100 g when the pack gives no serving size). */
  per: Nutrients;
}

type OffNutriments = Record<string, number | string | undefined>;

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : 0);

/**
 * Converts an Open Food Facts product into our nutrient shape.
 * Always works from the per-100 g label values (the most complete and consistent),
 * then scales to the pack's serving size. Minerals in OFF are in grams; energy may only be in kJ;
 * sodium may only be given as salt (sodium = salt ÷ 2.5).
 */
export function fromOpenFoodFacts(code: string, product: { product_name?: string; brands?: string; serving_size?: string; serving_quantity?: number | string; nutriments?: OffNutriments }): PackagedFood {
  const nm = product.nutriments ?? {};
  const g100 = (key: string) => n(nm[`${key}_100g`]);
  const kcal = g100('energy-kcal') || (g100('energy-kj') || g100('energy')) / 4.184;
  const sodiumG = nm['sodium_100g'] !== undefined ? g100('sodium') : g100('salt') / 2.5;
  const { per100 } = sanitizePer100({
    kcal,
    protein: g100('proteins'),
    carbs: g100('carbohydrates'),
    fat: g100('fat'),
    fiber: g100('fiber'),
    sugar: g100('sugars'),
    satFat: g100('saturated-fat'),
    sodium: sodiumG * 1000,
    iron: g100('iron') * 1000,
    calcium: g100('calcium') * 1000,
    potassium: g100('potassium') * 1000,
    vitC: g100('vitamin-c') * 1000,
    magnesium: g100('magnesium') * 1000,
    zinc: g100('zinc') * 1000,
    vitA: g100('vitamin-a') * 1e6,
    folate: (g100('vitamin-b9') || g100('folates')) * 1e6,
    vitB12: g100('vitamin-b12') * 1e6,
    vitD: g100('vitamin-d') * 1e6,
  }, { fixEnergy: false }); // printed labels are trusted for energy (some list only a few macros)
  const servingG = n(product.serving_quantity);
  const useServing = servingG > 0 && servingG <= 2000;
  return {
    code,
    name: product.product_name?.trim() || `Product ${code}`,
    brand: product.brands?.split(',')[0]?.trim() || undefined,
    servingLabel: useServing ? product.serving_size || `${servingG} g` : '100 g',
    servingGrams: useServing ? servingG : 100,
    per: fromPer100(per100, useServing ? servingG : 100),
  };
}

export async function lookupBarcode(code: string, fetchImpl: typeof fetch = fetch): Promise<PackagedFood | null> {
  const clean = code.replace(/\D/g, '');
  if (clean.length < 8 || clean.length > 14) throw new Error('Barcodes have 8–14 digits.');
  let res: Response;
  try {
    res = await fetchImpl(`https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=product_name,brands,serving_size,serving_quantity,nutriments`);
  } catch {
    throw new Error('No internet connection. Barcode lookup needs internet.');
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('The food database is not responding. Try again later.');
  const data = (await res.json()) as { status?: number; product?: Parameters<typeof fromOpenFoodFacts>[1] };
  if (data.status !== 1 || !data.product) return null;
  return fromOpenFoodFacts(clean, data.product);
}

/** Uses the phone's built-in barcode reader when available (Chrome on Android). */
export async function detectBarcodeInImage(file: Blob): Promise<string | null> {
  const Detector = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: ImageBitmapSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  if (!Detector || typeof createImageBitmap === 'undefined') return null;
  try {
    const det = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
    const found = await det.detect(await createImageBitmap(file));
    return found[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}
