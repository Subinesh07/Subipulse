import type { Nutrients } from '../domain/types';

export type FoodCategory = 'home' | 'hotel' | 'basic' | 'packaged';
export const CATEGORY_LABEL: Record<FoodCategory, string> = { home: 'Homemade', hotel: 'Hotel', basic: 'Basics', packaged: 'Packaged' };

export interface FoodItem {
  id: string;
  name: string;
  aliases: string[];
  category: FoodCategory;
  serving: { label: string; grams: number };
  /** Nutrients for ONE serving. */
  per: Nutrients;
  /** Where the numbers come from (shown in the app). */
  source?: string;
  note?: string;
  /** Saved by the user (custom food or picked from Gemini). */
  mine?: boolean;
  /** Came from a Gemini search and hasn't been saved yet. */
  ai?: boolean;
}

/** Older app versions stored categories 'indian' | 'mine' | 'ai'. */
export function normalizeFood(f: FoodItem & { category: string }): FoodItem {
  const legacy = f.category as string;
  if (legacy === 'mine' || legacy === 'ai') return { ...f, category: 'home', mine: true };
  if (legacy === 'indian') return { ...f, category: 'home' };
  return f as FoodItem;
}
