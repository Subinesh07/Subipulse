import type { FoodCategory, FoodItem } from '../data/foodTypes';

export type FoodFilter = FoodCategory | 'all' | 'mine';

function norm(s: string) {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Simple ranked search: exact/prefix on name > word prefix > alias > substring. */
export function searchFoods(foods: readonly FoodItem[], query: string, category: FoodFilter = 'all', limit = 40): FoodItem[] {
  const q = norm(query);
  const pool = category === 'all' ? foods : category === 'mine' ? foods.filter((f) => f.mine) : foods.filter((f) => f.category === category);
  if (!q) return pool.slice(0, limit);
  const scored: { f: FoodItem; score: number }[] = [];
  for (const f of pool) {
    const name = norm(f.name);
    const aliases = f.aliases.map(norm);
    let score = 0;
    if (name === q) score = 100;
    else if (name.startsWith(q)) score = 80;
    else if (name.split(' ').some((w) => w.startsWith(q))) score = 60;
    else if (aliases.some((a) => a === q || a.startsWith(q))) score = 50;
    else if (name.includes(q) || aliases.some((a) => a.includes(q))) score = 30;
    if (score > 0) scored.push({ f, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.f.name.localeCompare(b.f.name)).slice(0, limit).map((x) => x.f);
}
