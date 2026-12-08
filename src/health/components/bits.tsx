import type { ReactNode } from 'react';
import { ChevronLeft, Minus, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { fmtAmount, pct } from '../domain/nutrition';
import { MICROS, type MicroInfo, type Nutrients, type Targets } from '../domain/types';

export function PageHeader({ title, sub, back, right }: { title: string; sub?: string; back?: string; right?: ReactNode }) {
  return (
    <header className="mb-4 flex items-center gap-3">
      {back ? (
        <Link to={back} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface">
          <ChevronLeft size={20} />
        </Link>
      ) : null}
      <div className="min-w-0 flex-1">
        <h1 className="display truncate text-[26px] leading-tight font-semibold">{title}</h1>
        {sub ? <p className="mt-0.5 text-[13px] text-muted">{sub}</p> : null}
      </div>
      {right}
    </header>
  );
}

export function Ring({ value, size = 150, stroke = 14, color = 'var(--color-lime)', track = '#2A322D', children }: { value: number; size?: number; stroke?: number; color?: string; track?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dashoffset .5s' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

export function Bar({ value, color = 'var(--color-accent)', className, label }: { value: number; color?: string; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role={label ? 'progressbar' : undefined} aria-label={label} aria-valuenow={label ? Math.round(v) : undefined} aria-valuemin={label ? 0 : undefined} aria-valuemax={label ? 100 : undefined} className={cn('h-2 overflow-hidden rounded-full bg-surface-2', className)}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${v}%`, background: color }} />
    </div>
  );
}

export function MacroCard({ name, value, target, color, pct }: { name: string; value: string; target: string; color: string; pct: number }) {
  return (
    <div className="card flex-1 p-3">
      <p className="text-[12px] text-muted">{name}</p>
      <p className="mt-1 mb-2 text-[17px] font-bold">
        {value}
        <span className="text-[12px] font-medium text-faint"> / {target}</span>
      </p>
      <Bar value={pct} color={color} label={`${name} progress`} />
    </div>
  );
}

export function Tile({ value, label, tone }: { value: string; label: string; tone?: string }) {
  return (
    <div className="card p-3">
      <p className="text-xl font-bold" style={tone ? { color: tone } : undefined}>{value}</p>
      <p className="text-[11px] text-muted">{label}</p>
    </div>
  );
}

export function Stepper({ value, onChange, step = 1, min = 0, max = 99, label, format }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; label: string; format?: (v: number) => string }) {
  const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v * 100) / 100));
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <button type="button" aria-label={`Less ${label}`} onClick={() => onChange(clamp(value - step))} disabled={value <= min} className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border bg-surface disabled:opacity-40">
        <Minus size={18} />
      </button>
      <span className="min-w-12 text-center text-lg font-bold tabular-nums" aria-live="polite">{format ? format(value) : value}</span>
      <button type="button" aria-label={`More ${label}`} onClick={() => onChange(clamp(value + step))} disabled={value >= max} className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border bg-surface disabled:opacity-40">
        <Plus size={18} />
      </button>
    </div>
  );
}

/** Simple vertical bar chart — no chart library needed. */
export function MiniBars({ data, max, color, goodColor, threshold, height = 80 }: { data: { label: string; value: number }[]; max: number; color: string; goodColor?: string; threshold?: number; height?: number }) {
  return (
    <div className="flex items-end gap-1.5" aria-hidden>
      {data.map((d, i) => (
        <div key={i} className="flex-1 text-center">
          <div className="flex flex-col justify-end" style={{ height }}>
            <div className="rounded-lg" style={{ height: d.value > 0 ? Math.max(4, (Math.min(d.value, max) / max) * height) : 3, background: d.value <= 0 ? 'var(--color-surface-2)' : goodColor && threshold !== undefined && d.value >= threshold ? goodColor : color }} />
          </div>
          <p className="mt-1 text-[11px] text-faint">{d.label}</p>
        </div>
      ))}
    </div>
  );
}

export function Pill({ children, active, onClick, className }: { children: ReactNode; active?: boolean; onClick?: () => void; className?: string }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={cn('min-h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors', active ? 'bg-ink text-white' : 'border border-border bg-surface text-muted', className)}>
      {children}
    </button>
  );
}

/** All tracked micronutrients for a set of totals, with a bar against the daily target. */
export function NutrientList({ total, targets, filter }: { total: Nutrients; targets: Targets; filter?: (m: MicroInfo) => boolean }) {
  return (
    <div className="space-y-2.5">
      {MICROS.filter(filter ?? (() => true)).map((m) => {
        const v = total[m.key] ?? 0;
        const target = targets[m.target];
        const p = pct(v, target);
        const over = m.limit && v > target;
        const color = m.limit ? (over ? 'var(--color-danger)' : p >= 75 ? 'var(--color-carbs)' : 'var(--color-accent)') : p >= 80 ? 'var(--color-accent)' : 'var(--color-carbs)';
        return (
          <div key={m.key} title={m.why}>
            <div className="flex justify-between gap-2 text-[13px]">
              <span>
                {m.label}
                {m.limit ? <span className="text-faint"> · limit</span> : null}
              </span>
              <span className={over ? 'font-semibold text-danger' : 'text-muted'}>
                {fmtAmount(v)} / {fmtAmount(target)} {m.unit}
              </span>
            </div>
            <Bar className="mt-1.5 h-1.5" value={p} color={color} />
          </div>
        );
      })}
    </div>
  );
}
