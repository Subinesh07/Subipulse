import Dexie, { type EntityTable } from 'dexie';
import type { BodyPhoto, FoodLog, RunLog, SavedMeal, SetLog, SleepLog, WaterLog, WeightLog } from '../domain/types';
import type { FoodItem } from './foodTypes';

export interface SettingRow { key: string; value: unknown }

export class SubiPulseDb extends Dexie {
  foodLogs!: EntityTable<FoodLog, 'id'>;
  water!: EntityTable<WaterLog, 'id'>;
  sleep!: EntityTable<SleepLog, 'id'>;
  weights!: EntityTable<WeightLog, 'id'>;
  sets!: EntityTable<SetLog, 'id'>;
  runs!: EntityTable<RunLog, 'id'>;
  savedMeals!: EntityTable<SavedMeal, 'id'>;
  customFoods!: EntityTable<FoodItem, 'id'>;
  photos!: EntityTable<BodyPhoto, 'id'>;
  settings!: EntityTable<SettingRow, 'key'>;

  constructor(name = 'subipulse') {
    super(name);
    // Versioned: never edit a version — add version(2) for changes.
    this.version(1).stores({
      foodLogs: 'id, date, meal, createdAt',
      water: 'id, date',
      sleep: 'id, &date',
      weights: 'id, date',
      sets: 'id, date, exerciseId, [date+exerciseId]',
      runs: 'id, date',
      savedMeals: 'id, name',
      customFoods: 'id, name',
      photos: 'id, date, pose, [date+pose]',
      settings: 'key',
    });
  }
}

export let db = new SubiPulseDb();

export function resetDbForTests(name = `subipulse-test-${crypto.randomUUID()}`) {
  db = new SubiPulseDb(name);
  return db;
}
