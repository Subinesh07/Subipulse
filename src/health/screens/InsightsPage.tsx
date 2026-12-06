import { Lightbulb } from 'lucide-react';
import { Skeleton } from '@/components/ui';
import { toLocalDate } from '../domain/dates';
import { fmt, pct } from '../domain/nutrition';
import { microGaps, weekSummary, weeklyInsights } from '../domain/insights';
import { Bar, PageHeader } from '../components/bits';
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
  const settings = useSettings();
  if (!data || !settings) return <Skeleton className="m-4 h-64" />;
  const t = settings.targets;
  const summary = weekSummary(today, data.logs, data.sleep, data.water, t);
  const insights = weeklyInsights(today, data.logs, data.sleep, data.water, t);
  const gaps = microGaps(summary, t);
  const noMilk = settings.profile.preferences.some((p) => /no milk/i.test(p));

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md space-y-3 px-4 pt-4 pb-10">
      <PageHeader title="Weekly insights" sub={`Last 7 days · ${summary.daysLogged} day${summary.daysLogged === 1 ? '' : 's'} with food logged`} back="/health/progress" />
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
            {gaps.map((g) => (
              <div key={g.key} className="mt-2.5">
                <div className="flex justify-between text-[13px]">
                  <span>{g.label}</span>
                  <span className="text-muted">
                    {g.unit === 'mg' && g.target >= 100 ? fmt(g.value, 'mg') : fmt(g.value)} / {g.target.toLocaleString('en-IN')} {g.unit}
                  </span>
                </div>
                <Bar className="mt-1.5 h-1.5" value={pct(g.value, g.target)} color={pct(g.value, g.target) >= 80 ? 'var(--color-accent)' : 'var(--color-carbs)'} />
              </div>
            ))}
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
