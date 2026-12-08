import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@/components/ui/Toast';
import { resetDbForTests, db } from '../data/db';
import { seedDefaults } from '../services/food';
import { setAi } from '../services/settings';
import { clearAiFoodCache } from '../services/aiFoods';
import { Launcher } from '@/app/Launcher';
import { HealthShell } from './HealthShell';
import { TodayPage } from './TodayPage';
import { TrainPage } from './TrainPage';
import { ProgressPage } from './ProgressPage';
import { MePage } from './MePage';
import { SearchPage } from './SearchPage';
import { InsightsPage } from './InsightsPage';
import { nextPos } from './RunPage';
import { PlanPage } from './PlanPage';

function renderAt(path: string) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<Launcher />} />
          <Route path="/health" element={<HealthShell />}>
            <Route index element={<TodayPage />} />
            <Route path="train" element={<TrainPage />} />
            <Route path="progress" element={<ProgressPage />} />
            <Route path="me" element={<MePage />} />
          </Route>
          <Route path="/health/search" element={<SearchPage />} />
          <Route path="/health/insights" element={<InsightsPage />} />
          <Route path="/health/plan" element={<PlanPage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(async () => {
  resetDbForTests();
  await seedDefaults();
});

describe('launcher', () => {
  it('shows a 2×2 grid with Health live and three empty slots', async () => {
    renderAt('/');
    expect(await screen.findByRole('link', { name: 'Open Health' })).toBeInTheDocument();
    expect(screen.getAllByLabelText('Empty department slot')).toHaveLength(3);
    expect(screen.getByText('Pick a department')).toBeInTheDocument();
  });
});

describe('today', () => {
  it('logs a saved meal from the + sheet and updates totals', async () => {
    const { saveMeal } = await import('../services/food');
    const { FOODS } = await import('../data/foods');
    const { scaleNutrients } = await import('../domain/nutrition');
    await saveMeal('2 boiled eggs', [{ name: 'Boiled egg', quantity: 2, unitLabel: '1 large egg', nutrients: scaleNutrients(FOODS.find((f) => f.id === 'boiled-egg')!.per, 2) }]);
    const user = userEvent.setup();
    renderAt('/health');
    expect(await screen.findByText('Set up your details')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Log food' }));
    const sheet = await screen.findByRole('dialog', { name: 'Log food' });
    await user.click(within(sheet).getByRole('button', { name: 'Breakfast' }));
    await user.click(await within(sheet).findByRole('button', { name: 'Add 2 boiled eggs' }));
    await waitFor(async () => expect(await db.foodLogs.count()).toBe(1));
    expect(await screen.findByText('Boiled egg')).toBeInTheDocument();
    expect(screen.getAllByText(/143/).length).toBeGreaterThan(0);
  });

  it('quick calories validates input', async () => {
    const user = userEvent.setup();
    renderAt('/health');
    await user.click(await screen.findByRole('button', { name: 'Log food' }));
    const sheet = await screen.findByRole('dialog', { name: 'Log food' });
    await user.click(within(sheet).getByRole('button', { name: /Quick calories/ }));
    await user.click(within(sheet).getByRole('button', { name: /Add to/ }));
    expect(await within(sheet).findByText(/Enter calories/)).toBeInTheDocument();
    await user.type(within(sheet).getByLabelText(/Calories/), '250');
    await user.click(within(sheet).getByRole('button', { name: /Add to/ }));
    await waitFor(async () => expect(await db.foodLogs.count()).toBe(1));
  });

  it('adds and undoes water', async () => {
    const user = userEvent.setup();
    renderAt('/health');
    await user.click(await screen.findByRole('button', { name: '+ 500 ml' }));
    await waitFor(async () => expect(await db.water.count()).toBe(1));
    await user.click(screen.getByRole('button', { name: 'Undo last water' }));
    await waitFor(async () => expect(await db.water.count()).toBe(0));
  });
});

describe('search', () => {
  it('finds a food and adds servings', async () => {
    const user = userEvent.setup();
    renderAt('/health/search?meal=dinner&date=2026-12-07');
    await user.type(await screen.findByPlaceholderText(/Dosa, egg/), 'idli');
    await user.click(await screen.findByRole('button', { name: /^Idli \(homemade\)/ }));
    await user.click(screen.getByRole('button', { name: 'More servings' }));
    await user.click(screen.getByRole('button', { name: 'Add to Dinner' }));
    await waitFor(async () => expect((await db.foodLogs.toArray())[0]).toMatchObject({ name: 'Idli (homemade)', quantity: 1.5, meal: 'dinner', date: '2026-12-07' }));
  });

  it('adds several items to one meal before going back', async () => {
    const user = userEvent.setup();
    renderAt('/health/search?meal=lunch&date=2026-12-07');
    const box = await screen.findByPlaceholderText(/Dosa, egg/);
    for (const [q, name] of [['rice', /^Steamed rice/], ['sambar', /^Sambar \(homemade\)/], ['curd', /^Curd\s*Basics/]] as const) {
      await user.type(box, q);
      await user.click(await screen.findByRole('button', { name }));
      await user.click(screen.getByRole('button', { name: /^Add to Lunch/ }));
      await waitFor(() => expect(box).toHaveValue(''));
    }
    expect(await screen.findByText(/3 items added to Lunch/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove Curd' }));
    await waitFor(async () => expect(await db.foodLogs.count()).toBe(2));
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it('filters by Hotel and logs by grams', async () => {
    const user = userEvent.setup();
    renderAt('/health/search?meal=lunch&date=2026-12-07');
    await user.click(await screen.findByRole('button', { name: 'Hotel' }));
    await user.type(screen.getByPlaceholderText(/Dosa, egg/), 'biryani');
    expect(screen.queryByRole('button', { name: /Chicken biryani \(homemade\)/ })).toBeNull();
    await user.click(await screen.findByRole('button', { name: /^Chicken biryani \(hotel\)/ }));
    await user.click(screen.getByRole('button', { name: 'Enter grams' }));
    const g = screen.getByLabelText('Grams');
    await user.clear(g);
    await user.type(g, '210');
    await user.click(screen.getByRole('button', { name: 'Add to Lunch' }));
    const { FOODS } = await import('../data/foods');
    const b = FOODS.find((f) => f.id === 'chicken-biryani-hotel')!;
    await waitFor(async () => expect((await db.foodLogs.toArray())[0]).toMatchObject({ name: 'Chicken biryani (hotel)', unitLabel: '210 g', quantity: 1 }));
    expect((await db.foodLogs.toArray())[0]!.nutrients.kcal).toBeCloseTo(b.per.kcal / 2);
  });
});

describe('AI food search', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('shows Gemini results for foods not in the local list and logs the pick', async () => {
    clearAiFoodCache();
    await setAi({ geminiKey: 'k', geminiModel: 'gemini-3.5-flash-lite' });
    const reply = { foods: [{ name: 'Kurkure Masala Munch', brand: 'Kurkure', category: 'packaged', serving: '1 pack (35 g)', serving_grams: 35, per_100g: { kcal: 543, protein: 6, carbs: 60, fat: 31 } }] };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 })));
    const user = userEvent.setup();
    renderAt('/health/search?meal=snack&date=2026-12-07');
    await user.type(await screen.findByPlaceholderText(/Dosa, egg/), 'kurkure');
    await user.click(await screen.findByRole('button', { name: /Kurkure Masala Munch/ }, { timeout: 3000 }));
    await user.click(screen.getByRole('button', { name: 'Add to Snacks' }));
    await waitFor(async () => expect((await db.foodLogs.toArray())[0]).toMatchObject({ name: 'Kurkure Masala Munch', meal: 'snack' }));
    expect(await db.customFoods.count()).toBe(1);
  });

  it('without a key, explains how to turn AI search on', async () => {
    const user = userEvent.setup();
    renderAt('/health/search?meal=snack');
    await user.type(await screen.findByPlaceholderText(/Dosa, egg/), 'mysore pak');
    expect(await screen.findByText(/adding your free Gemini key/)).toBeInTheDocument();
  });
});

describe('train', () => {
  it('shows all 7 plan days; Day 1 lists the PDF exercises and Day 7 is rest', async () => {
    const user = userEvent.setup();
    renderAt('/health/train');
    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(7);
    await user.click(tabs[0]!);
    expect(screen.getByText(/Sample plan/)).toBeInTheDocument();
    expect(screen.getByText('Dumbbell or barbell bench press')).toBeInTheDocument();
    await user.click(tabs[6]!);
    expect(screen.getAllByText(/Rest \/ relaxed walk/).length).toBeGreaterThan(0);
  });
});

describe('progress, insights, me', () => {
  it('render empty states honestly', async () => {
    renderAt('/health/progress');
    expect(await screen.findByText(/No weigh-ins yet/)).toBeInTheDocument();
    expect(screen.getByText(/Body progress photos/)).toBeInTheDocument();
  });
  it('insights need 2 logged days', async () => {
    renderAt('/health/insights');
    expect(await screen.findByText(/Log food on 2\+ days/)).toBeInTheDocument();
  });
  it('me shows plan targets and requires DELETE to wipe', async () => {
    const user = userEvent.setup();
    renderAt('/health/me');
    expect(await screen.findByText('97–125')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Delete all data/ }));
    const sheet = await screen.findByRole('dialog');
    const btn = within(sheet).getByRole('button', { name: 'Delete permanently' });
    expect(btn).toBeDisabled();
    await user.type(within(sheet).getByLabelText(/Type DELETE/), 'DELETE');
    expect(btn).toBeEnabled();
  });
});

describe('run timer', () => {
  it('advances phases and stops on the last', () => {
    const phases = [{ seconds: 2 }, { seconds: 1 }];
    let p = { idx: 0, left: 2 };
    p = nextPos(p, phases);
    expect(p).toEqual({ idx: 0, left: 1 });
    p = nextPos(p, phases);
    expect(p).toEqual({ idx: 1, left: 1 });
    p = nextPos(p, phases);
    expect(p).toEqual({ idx: 1, left: 0 });
    expect(nextPos(p, phases)).toEqual({ idx: 1, left: 0 });
  });
});

describe('food plan', () => {
  it('imports a typed plan, shows it on Today and logs a meal as planned', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T07:30:00'));
    const user = userEvent.setup();
    renderAt('/health/plan');
    await user.type(await screen.findByLabelText('Plan text'), 'Breakfast: 3 idli, sambar{enter}Dinner: 3 chapati, dal');
    await user.click(screen.getByRole('button', { name: 'Read plan' }));
    expect(await screen.findByText('This plan gives you')).toBeInTheDocument();
    expect(screen.getAllByText(/Calculated from Idli \(homemade\)/).length).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    expect(await screen.findByText(/3 idli, sambar/)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Log as planned' })[0]!);
    await waitFor(async () => expect(await db.foodLogs.count()).toBe(2));
    expect((await db.foodLogs.toArray()).every((l) => l.meal === 'breakfast' && l.date === '2026-12-07')).toBe(true);
    vi.useRealTimers();
  });

  it('shows all vitamins and minerals for today', async () => {
    const user = userEvent.setup();
    renderAt('/health');
    await user.click(await screen.findByRole('button', { name: 'All nutrients today' }));
    for (const label of ['Magnesium', 'Zinc', 'Vitamin A', 'Vitamin B12', 'Vitamin D', 'Folate']) expect(screen.getByText(label)).toBeInTheDocument();
  });
});

describe('training plan upload', () => {
  it('saves a typed plan and the Train tab uses it', async () => {
    const { parseTypedTraining, saveTrainingPlan } = await import('../services/trainingPlan');
    await saveTrainingPlan({ ...parseTypedTraining('Monday: Push day\nBench press 4x8-10').plan!, name: 'My PPL' });
    const user = userEvent.setup();
    renderAt('/health/train');
    expect(await screen.findByText('My PPL')).toBeInTheDocument();
    await user.click((await screen.findAllByRole('tab'))[0]!);
    expect(screen.getByText('Bench press')).toBeInTheDocument();
  });
});

describe('coach on Today', () => {
  it('shows a one-tap fix for a duplicate entry', async () => {
    const { addFoodLog } = await import('../services/food');
    const today = (await import('../domain/dates')).toLocalDate();
    const n = { kcal: 160, protein: 4, carbs: 26, fat: 4, fiber: 1, sugar: 0, satFat: 0, sodium: 200, iron: 0, calcium: 0, potassium: 0, vitC: 0, magnesium: 0, zinc: 0, vitA: 0, folate: 0, vitB12: 0, vitD: 0 };
    await addFoodLog({ meal: 'breakfast', name: 'Plain dosa', quantity: 1, unitLabel: '1 dosa', nutrients: n, source: 'search' }, today);
    await addFoodLog({ meal: 'breakfast', name: 'Plain dosa', quantity: 1, unitLabel: '1 dosa', nutrients: n, source: 'search' }, today);
    const user = userEvent.setup();
    renderAt('/health');
    expect(await screen.findByText('Plain dosa logged twice?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove the extra one' }));
    await waitFor(async () => expect(await db.foodLogs.count()).toBe(1));
  });
});
