import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Lightbulb, Wrench } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import type { FoodItem } from '../data/foodTypes';
import type { CoachAction, CoachItem, CoachLevel } from '../domain/coach';
import { MEAL_LABEL, type LocalDate } from '../domain/types';
import { addWater } from '../services/body';
import { deleteFoodLog, logFromFood, updateFoodLogKcal } from '../services/food';
import { getProfile, getTargets, setProfile, setTargets } from '../services/settings';

const STYLE: Record<CoachLevel, { bg: string; fg: string; Icon: typeof Lightbulb; tag: string }> = {
  fix: { bg: '#FDECEA', fg: '#B42318', Icon: Wrench, tag: 'Fix' },
  warn: { bg: '#FFF4E0', fg: '#8A5A00', Icon: AlertTriangle, tag: 'Heads up' },
  tip: { bg: '#EEF3E8', fg: '#1F7A4D', Icon: Lightbulb, tag: 'Suggestion' },
  good: { bg: '#E6F4EA', fg: '#1F7A4D', Icon: CheckCircle2, tag: 'Nice' },
};

export function CoachCard({ items, date, foods, onEditLog, onLogPlanMeal, title = 'Coach' }: { items: CoachItem[]; date: LocalDate; foods: readonly FoodItem[]; onEditLog?: (id: string) => void; onLogPlanMeal?: (meal: string) => Promise<void>; title?: string }) {
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string>();
  const toast = useToast();
  const navigate = useNavigate();
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, 3);

  async function act(item: CoachItem, a: CoachAction) {
    setBusy(item.id);
    try {
      switch (a.kind) {
        case 'add-foods':
          for (const it of a.items) {
            const f = foods.find((x) => x.id === it.foodId);
            if (f) await logFromFood(f, it.servings, a.meal, date);
          }
          toast(`Added to ${MEAL_LABEL[a.meal]}`);
          break;
        case 'delete-log':
          await deleteFoodLog(a.logId);
          toast('Removed');
          break;
        case 'set-kcal':
          await updateFoodLogKcal(a.logId, a.kcal);
          toast('Calories corrected');
          break;
        case 'edit-log':
          onEditLog?.(a.logId);
          break;
        case 'water':
          await addWater(a.ml, date);
          toast(`+ ${a.ml} ml`);
          break;
        case 'log-plan-meal':
          await onLogPlanMeal?.(a.meal);
          break;
        case 'set-target-kcal': {
          await setTargets({ ...(await getTargets()), kcal: a.kcal });
          const p = await getProfile();
          if (p.autoTargets) await setProfile({ ...p, autoTargets: false });
          toast('Calorie target updated from your data');
          break;
        }
        case 'open':
          navigate(a.to);
          break;
      }
    } catch {
      toast('Could not do that — try from the meal list', 'error');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="card p-4" aria-label={title}>
      <p className="text-[13px] font-semibold text-muted">{title}</p>
      <ul className="mt-2 space-y-2">
        {shown.map((it) => {
          const st = STYLE[it.level];
          return (
            <li key={it.id} className="rounded-2xl p-3" style={{ background: st.bg }}>
              <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase" style={{ color: st.fg }}>
                <st.Icon size={13} /> {st.tag}
              </p>
              <p className="mt-0.5 text-sm font-bold">{it.title}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-muted">{it.body}</p>
              {it.action ? (
                <button disabled={busy === it.id} onClick={() => void act(it, it.action!)} className="mt-2 rounded-xl bg-ink px-3 py-2 text-xs font-bold text-lime disabled:opacity-50">
                  {it.action.label}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {items.length > 3 ? (
        <button onClick={() => setAll(!all)} className="mt-2 w-full py-1.5 text-xs font-semibold text-accent">
          {all ? 'Show less' : `Show all ${items.length}`}
        </button>
      ) : null}
    </section>
  );
}
