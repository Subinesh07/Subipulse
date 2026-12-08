import { Lightbulb } from 'lucide-react';
import { Skeleton } from '@/components/ui';
import { toLocalDate } from '../domain/dates';
import { weekSummary, weeklyInsights } from '../domain/insights';
import { maintenanceFromTrend } from '../domain/coach';
import { calcTargets, validDetails } from '../domain/targets';
import { fmt } from '../domain/nutrition';
import { NutrientList, PageHeader } from '../components/bits';
import { useRange, useSettings } from '../components/useHealth';

const TAG_STYLE: Record<string, { bg: string; fg: string }> = {
  Protein: { bg: '#E3ECFB', fg: '#2F6FD6' },
  Recovery: { bg: '#ECE9FB', fg: '#5A4FB0' },
  Sodium: { bg: '#FFF1D9', fg: '#8A5300' },
  Fiber: { bg: '#E6F3EA', fg: '#1F7A4D' },
  Water: { bg: '#E0F1F8', fg: '#145F82' },
};

export function InsightsPage() {
  const today = toLocalDate();
  const data = useRange(today, 7);
  const month = useRange(today, 28);
  const settings = useSettings();
  if (!data || !month || !settings) return <Skeleton className="m-4 h-64" />;
  const t = settings.targets;
  const summary = weekSummary(today, data.logs, data.sleep, data.water, t);
  const insights = weeklyInsights(today, data.logs, data.sleep, data.water, t);
  const trend = maintenanceFromTrend(today, month.logs, month.weights, t);
  const pr = settings.profile;
  const details = { weightKg: pr.weightKg ?? undefined, heightCm: pr.heightCm ?? undefined, age: pr.age ?? undefined, sex: pr.sex, activity: pr.activity, goal: pr.goal };
  const formula = validDetails(details) ? calcTargets(details, t).tdee : null;
  const noMilk = settings.profile.preferences.some((p) => /no milk/i.test(p));

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md space-y-3 px-4 pt-4 pb-10">
      <PageHeader title="Weekly insights" sub={`Last 7 days · ${summary.daysLogged} day${summary.daysLogged === 1 ? '' : 's'} with food logged`} back="/health/progress" />
      <section className="card p-4">
        <p className="text-[13px] font-semibold text-muted">Your real maintenance calories</p>
        {trend ? (
          <>
            <p className="mt-1 text-2xl font-bold">≈ {fmt(trend.maintenance, 'kcal')} kcal</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              From your own data: {trend.loggedDays} fully logged days, average {fmt(trend.avgIntake, 'kcal')} kcal, weight {trend.kgPerWeek >= 0 ? '+' : ''}
              {trend.kgPerWeek} kg/week (7,700 kcal per kg).{formula ? ` The formula estimate is ${fmt(formula, 'kcal')} kcal.` : ''}
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Formulas can be off by 10–15%. After 2+ weeks with 3+ weigh-ins and food logged on most days, the app works out your real maintenance from your weight trend.
            {formula ? ` Formula estimate for now: ${fmt(formula, 'kcal')} kcal.` : ''}
          </p>
        )}
      </section>
      {summary.daysLogged < 2 ? (
        <div className="card p-5 text-center">
          <Lightbulb className="mx-auto text-carbs" />
          <p className="mt-2 font-semibold">Log food on 2+ days to unlock insights</p>
          <p className="mt-1 text-sm text-muted">Patterns appear after a few days of real data — no guesses.</p>
        </div>
      ) : (
        <>
          <section className="card p-4">
            <p className="text-[13px] font-semibold text-muted">Micronutrients · daily average</p>
            <div className="mt-2.5">
              <NutrientList total={summary.avg} targets={t} />
            </div>
            {noMilk ? <p className="mt-3 text-xs text-faint">No milk in your preferences — calcium comes from curd, ragi, paneer, tofu and greens.</p> : null}
          </section>
          {insights.length === 0 ? (
            <div className="card p-5 text-center text-sm text-muted">Everything is on track this week. Keep going.</div>
          ) : null}
          {insights.map((i) => {
            const st = TAG_STYLE[i.tag] ?? { bg: '#E9EEE3', fg: '#141A16' };
            return (
              <section key={i.id} className="card p-4">
                <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: st.bg, color: st.fg }}>
                  {i.tag}
                </span>
                <p className="mt-2.5 text-base font-bold">{i.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted">{i.body}</p>
                <p className="mt-2.5 text-[13px] font-semibold text-accent">{i.action}</p>
              </section>
            );
          })}
        </>
      )}
      <p className="text-xs leading-relaxed text-faint">General guidance from your logged data, not medical advice.</p>
    </div>
  );
}
