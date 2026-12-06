import type { Nutrients } from '../domain/types';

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

/** Converts an Open Food Facts product into our nutrient shape. Sodium etc. come in grams there. */
export function fromOpenFoodFacts(code: string, product: { product_name?: string; brands?: string; serving_size?: string; serving_quantity?: number | string; nutriments?: OffNutriments }): PackagedFood {
  const nm = product.nutriments ?? {};
  const servingG = n(product.serving_quantity);
  const useServing = servingG > 0;
  const get = (key: string) => n(useServing ? nm[`${key}_serving`] ?? (n(nm[`${key}_100g`]) * servingG) / 100 : nm[`${key}_100g`]);
  return {
    code,
    name: product.product_name?.trim() || `Product ${code}`,
    brand: product.brands?.split(',')[0]?.trim() || undefined,
    servingLabel: useServing ? product.serving_size || `${servingG} g` : '100 g',
    servingGrams: useServing ? servingG : 100,
    per: {
      kcal: get('energy-kcal'),
      protein: get('proteins'),
      carbs: get('carbohydrates'),
      fat: get('fat'),
      fiber: get('fiber'),
      sugar: get('sugars'),
      satFat: get('saturated-fat'),
      sodium: get('sodium') * 1000,
      iron: get('iron') * 1000,
      calcium: get('calcium') * 1000,
      potassium: get('potassium') * 1000,
      vitC: get('vitamin-c') * 1000,
    },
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
