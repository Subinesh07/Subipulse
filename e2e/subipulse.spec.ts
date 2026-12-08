import { expect, test } from '@playwright/test';

test('launcher → health starts empty and asks for details', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.getByText('Pick a department')).toBeVisible();
  await page.getByRole('link', { name: 'Open Health' }).click();
  await expect(page.getByText('Set up your details')).toBeVisible();
  await expect(page.getByText(/Subinesh/)).toHaveCount(0);
});

test('training plan from typed text', async ({ page }) => {
  await page.goto('/#/health/training-plan');
  await page.getByLabel('Plan text').fill('Monday: Push day\nBench press 4x8-10\nTuesday: Easy run\nRun 25 min');
  await page.getByRole('button', { name: 'Read plan' }).click();
  await expect(page.getByText('4 × 8–10 reps')).toBeVisible();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByText('Your plan:')).toBeVisible();
});

test('search and log a food with servings', async ({ page }) => {
  await page.goto('/#/health/search?meal=breakfast');
  await page.getByPlaceholder(/Dosa, egg/).fill('idli');
  await page.getByRole('button', { name: /^Idli \(homemade\)/ }).click();
  await page.getByRole('button', { name: 'More servings' }).click();
  await page.getByRole('button', { name: 'More servings' }).click();
  await page.getByRole('button', { name: 'Add to Breakfast' }).click();
  await page.getByPlaceholder(/Dosa, egg/).fill('sambar');
  await page.getByRole('button', { name: /^Sambar \(homemade\)/ }).click();
  await page.getByRole('button', { name: /Add to Breakfast \(2 items\)/ }).click();
  await expect(page.getByText('2 items added to Breakfast')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(/^Idli/).first()).toBeVisible();
  await expect(page.getByText(/^Sambar/).first()).toBeVisible();
  await expect(page.getByText('× 2')).toBeVisible();
});

test('profile details calculate targets', async ({ page }) => {
  await page.goto('/#/health/me');
  await page.getByLabel('Weight (kg)', { exact: true }).fill('65');
  await page.getByLabel('Height (cm)').fill('175');
  await page.getByLabel('Age').fill('22');
  await page.getByLabel('Age').blur();
  await expect(page.getByText('2,540 kcal').first()).toBeVisible();
  await expect(page.getByText('91–117 g').first()).toBeVisible();
});

test('train: log a set and see it saved', async ({ page }) => {
  await page.goto('/#/health/train');
  const firstSet = page.getByRole('button', { name: /set 1$/ }).first();
  if (await firstSet.count()) {
    await firstSet.click();
    await page.getByRole('button', { name: 'Save set' }).click();
    await expect(page.getByRole('button', { name: /set 1 done/ }).first()).toBeVisible();
  } else {
    await expect(page.getByText(/Rest \/ relaxed walk/)).toBeVisible();
  }
});

test('run timer starts and pauses', async ({ page }) => {
  await page.goto('/#/health/run?day=5');
  await page.getByRole('button', { name: /Start/ }).click();
  await page.waitForTimeout(2200);
  await page.getByRole('button', { name: /Pause/ }).click();
  await expect(page.getByText(/Elapsed 0:0[2-3]/)).toBeVisible();
});

test('photo screen without a key explains setup', async ({ page }) => {
  await page.goto('/#/health/scan?meal=dinner');
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeVisible();
  await expect(page.getByText(/your own free Gemini key/)).toBeVisible();
});

test('food plan from typed text', async ({ page }) => {
  await page.goto('/#/health/plan');
  await page.getByLabel('Plan text').fill('Breakfast: 3 idli, sambar\nLunch: 1 cup rice, dal, 150 g curd');
  await page.getByRole('button', { name: 'Read plan' }).click();
  await expect(page.getByText('This plan gives you')).toBeVisible();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('button', { name: 'Log as planned' }).first()).toBeVisible();
});
