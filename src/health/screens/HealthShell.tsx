import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Barcode, Camera, ChartColumn, Dumbbell, Flame, Grid2x2, House, Plus, Search, User } from 'lucide-react';
import { Sheet } from '@/components/ui';
import { cn } from '@/lib/cn';
import { toLocalDate } from '../domain/dates';
import type { Meal } from '../domain/types';
import { LogSheetBody } from './LogSheet';

interface ShellCtx {
  date: string;
  setDate: (d: string) => void;
  openLog: (meal?: Meal) => void;
}
const Ctx = createContext<ShellCtx>({ date: toLocalDate(), setDate: () => {}, openLog: () => {} });
export const useShell = () => useContext(Ctx);

export function mealForNow(d = new Date()): Meal {
  const h = d.getHours();
  return h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 19 ? 'snack' : 'dinner';
}

export function HealthShell() {
  const [date, setDate] = useState(toLocalDate());
  const [logMeal, setLogMeal] = useState<Meal | null>(null);
  const openLog = useCallback((meal?: Meal) => setLogMeal(meal ?? mealForNow()), []);
  const value = useMemo(() => ({ date, setDate, openLog }), [date, openLog]);
  const navigate = useNavigate();
  void navigate;

  return (
    <Ctx.Provider value={value}>
      <div className="pt-safe mx-auto min-h-dvh max-w-md">
        <main className="px-4 pt-4 pb-28">
          <Outlet />
        </main>
        <nav aria-label="Health" className="pb-safe fixed inset-x-0 bottom-0 z-40 mx-auto grid max-w-md grid-cols-5 border-t border-border bg-surface/95 backdrop-blur">
          <Tab to="/health" end label="Today" icon={<House size={22} />} />
          <Tab to="/health/train" label="Train" icon={<Dumbbell size={22} />} />
          <div className="flex items-center justify-center">
            <button onClick={() => openLog()} aria-label="Log food" className="-mt-6 flex h-14 w-14 items-center justify-center rounded-[1.25rem] bg-ink text-lime shadow-lg active:scale-95">
              <Plus size={26} strokeWidth={2.5} />
            </button>
          </div>
          <Tab to="/health/progress" label="Progress" icon={<ChartColumn size={22} />} />
          <Tab to="/health/me" label="Me" icon={<User size={22} />} />
        </nav>
      </div>
      <Sheet open={logMeal !== null} onClose={() => setLogMeal(null)} title="Log food">
        {logMeal ? <LogSheetBody meal={logMeal} date={date} onMeal={setLogMeal} onDone={() => setLogMeal(null)} /> : null}
      </Sheet>
    </Ctx.Provider>
  );
}

function Tab({ to, label, icon, end }: { to: string; label: string; icon: ReactNode; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => cn('flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px]', isActive ? 'font-semibold text-ink' : 'text-faint')}>
      {icon}
      {label}
    </NavLink>
  );
}

export const LOG_ICONS = { Camera, Search, Barcode, Flame, Grid2x2 };
