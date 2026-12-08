import { expect, test } from '@playwright/test';

test('launcher → health → log a saved meal → see it on Today', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Open Health' }).click();
  await page.getByRole('button', { name: 'Log food' }).click();
  const sheet = page.getByRole('dialog', { name: 'Log food' });
  await sheet.getByRole('button', { name: 'Lunch' }).click();
  await sheet.getByRole('button', { name: 'Add Hostel thali' }).click();
  await expect(page.getByText('Hostel thali (rice, sambar, poriyal, rasam, curd)')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Hostel thali (rice, sambar, poriyal, rasam, curd)')).toBeVisible();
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
  await page.getByLabel('Weight (kg)').fill('65');
  await page.getByLabel('Height (cm)').fill('175');
  await page.getByLabel('Age').fill('22');
  await page.getByLabel('Age').blur();
  await expect(page.getByText('2,830 kcal')).toBeVisible();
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
