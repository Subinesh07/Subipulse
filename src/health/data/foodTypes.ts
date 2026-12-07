import type { Nutrients } from '../domain/types';

export interface FoodItem {
  id: string;
  name: string;
  aliases: string[];
  category: 'indian' | 'basic' | 'packaged' | 'mine' | 'ai';
  serving: { label: string; grams: number };
  /** Nutrients for ONE serving. */
  per: Nutrients;
}
