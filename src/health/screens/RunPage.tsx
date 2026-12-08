import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Pause, Play, SkipForward } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useToast } from '@/components/ui/Toast';
import { db } from '../data/db';
import { easyRunSession, intervalSession } from '../data/plan';
import { pickDay, usePlanDays } from '../services/trainingPlan';
import { logRun } from '../services/body';
import { Ring, Stepper } from '../components/bits';

/** Pure timer step: count down, move to the next phase at zero, stop at 0 on the last phase. */
export function nextPos(p: { idx: number; left: number }, phases: { seconds: number }[]) {
  if (p.left > 1) return { idx: p.idx, left: p.left - 1 };
  if (p.idx + 1 < phases.length) return { idx: p.idx + 1, left: phases[p.idx + 1]!.seconds };
  return { idx: p.idx, left: 0 };
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function RunPage() {
  const [params] = useSearchParams();
  const dayParam = Number(params.get('day'));
  const day = dayParam >= 1 && dayParam <= 7 ? dayParam : 2;
  const { days: planDays } = usePlanDays();
  const plan = pickDay(planDays, day);
  const intervals = plan.type === 'intervals';
  const planMinutes = plan.items.find((i) => i.unit === 'min');
  const navigate = useNavigate();
  const toast = useToast();
  const lastEasy = useLiveQuery(() => db.runs.where('date').above('').filter((r) => r.planDay === day && r.completed).reverse().sortBy('date'), []);
  const lo = planMinutes?.repsMin || 20;
  const hi = planMinutes?.repsMax || 30;
  const suggested = Math.min(hi, Math.max(lo, Math.round((lastEasy?.[0]?.durationSec ?? lo * 60) / 60)));
  const [minutes, setMinutes] = useState<number | null>(null);
  const [rounds, setRounds] = useState(4);
  const phases = useMemo(() => (intervals ? intervalSession(rounds) : easyRunSession(minutes ?? suggested)), [intervals, rounds, minutes, suggested]);
  const [pos, setPos] = useState({ idx: 0, left: phases[0]!.seconds });
  const idx = pos.idx;
  const left = pos.left;
  const [running, setRunning] = useState(false);
  const [started, setStarted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);
  const setIdxLeft = (i: number, l: number) => setPos({ idx: i, left: l });

  useEffect(() => {
    if (!started) setPos({ idx: 0, left: phases[0]!.seconds });
  }, [phases, started]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setElapsed((e) => e + 1);
      setPos((p) => nextPos(p, phases));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, phases]);

  // Vibrate on phase change and stop at the end (side effects live here, not in state updaters).
  const prevIdx = useRef(0);
  useEffect(() => {
    if (idx !== prevIdx.current) navigator.vibrate?.([300, 120, 300]);
    prevIdx.current = idx;
    if (running && idx === phases.length - 1 && left === 0) {
      navigator.vibrate?.([500, 150, 500]);
      setRunning(false);
    }
  }, [idx, left, running, phases.length]);

  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (running && nav.wakeLock) nav.wakeLock.request('screen').then((w) => (wake.current = w)).catch(() => {});
    return () => {
      void wake.current?.release().catch(() => {});
      wake.current = null;
    };
  }, [running]);

  const finished = started && !running && idx === phases.length - 1 && left === 0;
  const phase = phases[idx]!;
  const progress = ((phase.seconds - left) / phase.seconds) * 100;

  async function finish(completed: boolean) {
    setRunning(false);
    await logRun(day, elapsed, completed);
    toast(completed ? 'Run saved — nice work' : 'Saved what you did');
    navigate('/health/train');
  }

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md bg-ink px-4 pt-4 pb-8 text-white">
      <header className="mb-2 flex items-center gap-3">
        <button onClick={() => navigate('/health/train')} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ink-2">
          <ChevronLeft size={20} />
        </button>
        <div>
          <p className="text-[13px] text-[#AEB8B1]">Day {day}</p>
          <h1 className="display text-[22px] font-semibold">{plan.title}</h1>
        </div>
      </header>

      {!started ? (
        <div className="mt-6 space-y-4 rounded-[1.5rem] bg-ink-2 p-4">
          {intervals ? (
            <div className="flex items-center justify-between">
              <span className="text-sm">Fast intervals</span>
              <Stepper label="rounds" value={rounds} onChange={setRounds} min={1} max={8} format={(v) => `${v} ×`} />
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <span className="text-sm">Easy run (20–30 min)</span>
              <Stepper label="minutes" value={minutes ?? suggested} onChange={setMinutes} min={10} max={60} step={5} format={(v) => `${v} min`} />
            </div>
          )}
          <p className="text-xs text-[#AEB8B1]">{intervals ? 'New to intervals? Start with fewer rounds.' : 'Add no more than 5 minutes every 1–2 weeks if recovery is good.'}</p>
        </div>
      ) : null}

      <div className="mt-6 flex justify-center">
        <Ring value={started ? progress : 0} size={230} stroke={16}>
          <p className="text-[13px] text-[#B7C2BB]">{phase.label.split(' · ')[0]}</p>
          <p className="display my-1 text-[52px] leading-none font-bold">{fmtTime(left)}</p>
          <p className="text-[13px] text-[#B7C2BB]">{phase.label.split(' · ')[1] ?? `${phases.length} phase${phases.length > 1 ? 's' : ''}`}</p>
        </Ring>
      </div>
      <p className="mt-4 text-center text-[13px] text-[#C9D2CC]">
        {phase.kind === 'fast' ? 'Hard but controlled — not an all-out sprint' : phase.kind === 'easy' ? 'Comfortable pace — able to speak in short sentences' : 'Let breathing settle'}
      </p>
      <p className="mt-1 text-center text-xs text-[#AEB8B1]">Elapsed {fmtTime(elapsed)}</p>

      <ol className="mt-5 space-y-1 rounded-[1.4rem] bg-[#1B221E] p-3">
        {phases.map((p, i) => (
          <li key={i} className={`flex justify-between px-2 py-1.5 text-sm ${i === idx ? 'font-bold text-white' : i < idx ? 'text-[#7E8A83] line-through' : 'text-[#C9D2CC]'}`}>
            <span>{p.label}</span>
            <span className="text-xs text-[#AEB8B1]">{fmtTime(p.seconds)}</span>
          </li>
        ))}
      </ol>
      {intervals && day === 5 && !planDays.some((d) => d.items.some((i) => i.id.startsWith('u'))) ? <p className="mt-3 text-xs text-[#AEB8B1]">Then core: bird dog 2 × 8 each side, side plank 2 × 20–30 s — log them on the Train tab.</p> : null}

      <div className="mt-6 flex gap-2.5">
        {finished ? (
          <button onClick={() => finish(true)} className="min-h-14 flex-1 rounded-2xl bg-lime font-bold text-ink">Save run</button>
        ) : (
          <>
            {started ? (
              <button onClick={() => finish(false)} className="min-h-14 flex-1 rounded-2xl bg-ink-2 text-sm font-semibold">End & save</button>
            ) : null}
            {started ? (
              <button aria-label="Skip phase" onClick={() => (idx < phases.length - 1 ? setIdxLeft(idx + 1, phases[idx + 1]!.seconds) : setIdxLeft(idx, 0))} className="flex min-h-14 w-14 items-center justify-center rounded-2xl bg-ink-2">
                <SkipForward size={20} />
              </button>
            ) : null}
            <button onClick={() => { setStarted(true); setRunning(!running); }} className="flex min-h-14 flex-[2] items-center justify-center gap-2 rounded-2xl bg-lime font-bold text-ink">
              {running ? <><Pause size={20} /> Pause</> : <><Play size={20} /> {started ? 'Resume' : 'Start'}</>}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
