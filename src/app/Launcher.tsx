import { Link } from 'react-router-dom';
import { HeartPulse, Plus } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getProfile } from '@/health/services/settings';

/** Home of SubiPulse: a 2×2 grid of departments. Health is live; other slots are reserved for future departments. */
export function Launcher() {
  const profile = useLiveQuery(getProfile, []);
  return (
    <main className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-8">
      <header className="mt-8 mb-8 flex items-center gap-3">
        <img src="./icons/icon-192.png" alt="" className="h-12 w-12 rounded-2xl" />
        <div>
          <p className="display text-2xl font-semibold">SubiPulse</p>
          <p className="text-sm text-muted">{profile?.name?.trim() ? `Hi ${profile.name.trim()} — pick a department` : 'Pick a department'}</p>
        </div>
      </header>
      <div className="grid grid-cols-2 gap-3">
        <Link to="/health" className="flex aspect-square flex-col justify-between rounded-[1.75rem] bg-ink p-5 text-white active:scale-[0.98]" aria-label="Open Health">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-lime">
            <HeartPulse size={26} className="text-ink" />
          </span>
          <span>
            <span className="block text-lg font-bold">Health</span>
            <span className="block text-xs text-[#B7C2BB]">Food, training, sleep</span>
          </span>
        </Link>
        {[1, 2, 3].map((i) => (
          <div key={i} aria-label="Empty department slot" className="flex aspect-square flex-col justify-between rounded-[1.75rem] border-2 border-dashed border-border p-5 text-faint">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2">
              <Plus size={24} />
            </span>
            <span>
              <span className="block text-sm font-semibold">Empty slot</span>
              <span className="block text-xs">New department later</span>
            </span>
          </div>
        ))}
      </div>
      <p className="mt-auto pt-10 text-center text-xs text-faint">All data stays on this phone.</p>
    </main>
  );
}
