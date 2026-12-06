import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Reminders } from './settings';

const IDS = { breakfast: 101, lunch: 102, dinner: 103, water: [201, 202, 203, 204, 205], sleep: 301 };

export const remindersSupported = () => Capacitor.isNativePlatform();

/**
 * Re-schedules all daily reminders from the settings. Only works inside the Android app.
 * Returns false if notifications are not allowed.
 */
export async function applyReminders(r: Reminders): Promise<boolean> {
  if (!remindersSupported()) return false;
  const perm = await LocalNotifications.requestPermissions();
  if (perm.display !== 'granted') return false;
  const all = [IDS.breakfast, IDS.lunch, IDS.dinner, ...IDS.water, IDS.sleep];
  await LocalNotifications.cancel({ notifications: all.map((id) => ({ id })) });

  const at = (hour: number, minute: number) => ({ on: { hour, minute }, allowWhileIdle: true });
  const list: Parameters<typeof LocalNotifications.schedule>[0]['notifications'] = [];
  if (r.meals) {
    list.push({ id: IDS.breakfast, title: 'Breakfast logged?', body: 'Snap it or tap a saved meal.', schedule: at(9, 30) });
    list.push({ id: IDS.lunch, title: 'Lunch logged?', body: 'One photo is enough.', schedule: at(14, 0) });
    list.push({ id: IDS.dinner, title: 'Dinner logged?', body: 'Close the day in SubiPulse.', schedule: at(21, 0) });
  }
  if (r.water) {
    [10, 12, 15, 17, 19].forEach((h, i) => list.push({ id: IDS.water[i]!, title: 'Water break', body: 'Drink a glass and tap +250 ml.', schedule: at(h, 0) }));
  }
  if (r.sleep) {
    const [h, m] = r.sleepTime.split(':').map(Number) as [number, number];
    list.push({ id: IDS.sleep, title: 'Wind down', body: 'Screens off soon — your plan targets 7–9 h sleep.', schedule: at(h, m) });
  }
  if (list.length) await LocalNotifications.schedule({ notifications: list });
  return true;
}
