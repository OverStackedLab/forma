import { expect, test, type Page } from '@playwright/test';

const walnut = 'KARLBY walnut veneer';
const white = 'JÄRSTORP white laminate';

async function openEditor(page: Page) {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('tab', { name: 'mm', exact: true }).click();
}

async function addCountertops(page: Page, ...labels: string[]) {
  await page.getByRole('tab', { name: 'Library' }).click();
  for (const label of labels) {
    await page.getByRole('button', { name: new RegExp(label) }).click();
  }
  await page.getByRole('tab', { name: 'Assembly' }).click();
}

function partRow(page: Page, label: string) {
  return page.getByRole('treeitem', { name: new RegExp(label) });
}

function xPosition(page: Page) {
  return page.getByRole('spinbutton', { name: /X Position in millimetres/ });
}

async function readX(page: Page, label: string) {
  await partRow(page, label).click();
  await expect(partRow(page, label)).toHaveAttribute('aria-selected', 'true');
  return Number(await page.getByRole('slider', { name: 'X Position', exact: true }).inputValue());
}

async function setX(page: Page, value: number) {
  await xPosition(page).fill(String(value));
  await xPosition(page).press('Enter');
  await expect(xPosition(page)).toHaveValue(String(value));
}

test('an empty editor accepts a real catalog item and opens its properties', async ({ page }) => {
  await openEditor(page);
  await expect(page.getByText('No parts yet.')).toBeVisible();

  await addCountertops(page, walnut);

  await expect(partRow(page, walnut)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Part name' })).toHaveValue(walnut);
  await expect(page.getByRole('spinbutton', { name: 'Width in millimetres' })).toHaveValue('1860');
});

test('moving two selected parts preserves their spacing and one undo restores both', async ({ page }) => {
  await openEditor(page);
  await addCountertops(page, walnut, white);
  const walnutBefore = await readX(page, walnut);
  const whiteBefore = await readX(page, white);
  expect(walnutBefore).not.toBe(whiteBefore);

  await page.getByRole('button', { name: 'Select All', exact: true }).click();
  await expect(partRow(page, walnut)).toHaveAttribute('aria-selected', 'true');
  await expect(partRow(page, white)).toHaveAttribute('aria-selected', 'true');

  const before = Number(await xPosition(page).inputValue());
  await setX(page, before + 500);
  expect(await readX(page, walnut)).toBe(walnutBefore + 500);
  expect(await readX(page, white)).toBe(whiteBefore + 500);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(partRow(page, walnut)).toBeVisible();
  await expect(partRow(page, white)).toBeVisible();
  expect(await readX(page, walnut)).toBe(walnutBefore);
  expect(await readX(page, white)).toBe(whiteBefore);
});

test('saving and reopening restores both parts, the edited transform, and hidden state', async ({
  page,
}, testInfo) => {
  await openEditor(page);
  await addCountertops(page, walnut, white);
  await partRow(page, walnut).click();
  await setX(page, 725);
  await partRow(page, white).getByRole('button', { name: `Hide ${white}` }).click();
  await expect(partRow(page, white).getByRole('button', { name: `Show ${white}` })).toBeVisible();

  await page.getByRole('button', { name: 'Save to File', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save design', exact: true }).click();
  const file = testInfo.outputPath('Round trip.forma.json');
  await (await downloaded).saveAs(file);

  await page.getByRole('button', { name: 'New File', exact: true }).click();
  await page.getByRole('button', { name: "Don't save", exact: true }).click();
  await expect(page.getByText('No parts yet.')).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  await (await chooser).setFiles(file);

  await expect(partRow(page, walnut)).toBeVisible();
  await expect(partRow(page, white).getByRole('button', { name: `Show ${white}` })).toBeVisible();
  await partRow(page, walnut).click();
  await expect(xPosition(page)).toHaveValue('725');
});

test('Maya shortcuts switch tools without clearing the selection or taking over text input', async ({ page }) => {
  await openEditor(page);
  await addCountertops(page, walnut, white);
  await page.getByRole('button', { name: 'Select All', exact: true }).click();

  for (const [key, label] of [['w', 'Move (W)'], ['e', 'Rotate (E)'], ['r', 'Scale (R)'], ['q', 'Select (Q)']]) {
    await page.keyboard.press(key);
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(partRow(page, walnut)).toHaveAttribute('aria-selected', 'true');
    await expect(partRow(page, white)).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.locator('[data-gizmo-axis="X"]')).toBeHidden();

  await partRow(page, walnut).click();
  await page.keyboard.press('w');
  const name = page.getByRole('textbox', { name: 'Part name' });
  await name.fill('');
  await name.pressSequentially('qwer');
  await expect(name).toHaveValue('qwer');
  await expect(page.getByRole('button', { name: 'Move (W)', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
