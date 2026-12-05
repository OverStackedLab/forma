import { expect, test, type Page } from '@playwright/test';

const axis = (page: Page, label: 'X' | 'Y' | 'Z') => page.locator(`[data-gizmo-axis="${label}"]`);

async function selectCountertop(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
  await expect(page.locator('canvas')).toBeVisible();
}

test('axis labels follow all transform modes and keep their on-screen size', async ({ page }) => {
  await selectCountertop(page);
  for (const name of ['Move (G)', 'Rotate (R)', 'Scale (S)']) {
    await page.getByRole('button', { name, exact: true }).click();
    for (const name of ['X', 'Y', 'Z'] as const) {
      await expect(axis(page, name)).toBeVisible();
      await expect(axis(page, name)).toHaveText(name);
    }
  }
  const x = axis(page, 'X');
  const before = (await x.boundingBox())!;
  const canvas = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  await page.mouse.wheel(0, -120);
  await expect(x).toBeVisible();
  const after = (await x.boundingBox())!;
  expect({ w: after.width, h: after.height }).toEqual({ w: before.width, h: before.height });
  await expect(x).toHaveCSS('color', 'rgb(255, 119, 119)');
  await expect(axis(page, 'Y')).toHaveCSS('color', 'rgb(131, 228, 129)');
  await expect(axis(page, 'Z')).toHaveCSS('color', 'rgb(142, 174, 255)');
  await page.getByRole('tab', { name: 'Render', exact: true }).click();
  await expect(x).toBeHidden();
  await page.getByRole('tab', { name: 'Model', exact: true }).click();
  await expect(x).toBeVisible();
  await page.getByRole('button', { name: 'Select (Q)', exact: true }).click();
  await expect(x).toBeHidden();
});

test('front view hides the aligned handle and labels do not block moving the X handle', async ({ page }) => {
  await selectCountertop(page);
  await page.getByRole('button', { name: 'Move (G)', exact: true }).click();
  await page.getByRole('button', { name: 'Front', exact: true }).and(page.locator(':not([aria-pressed])')).click();
  const x = axis(page, 'X');
  await expect(x).toBeVisible();
  await expect(axis(page, 'Y')).toBeVisible();
  await expect(axis(page, 'Z')).toBeHidden();

  const box = (await x.boundingBox())!;
  const labelX = box.x + box.width / 2;
  const labelY = box.y + box.height / 2;
  expect(await page.evaluate(({ labelX, labelY }) =>
    document.elementFromPoint(labelX, labelY)?.tagName, { labelX, labelY },
  )).toBe('CANVAS');
  const position = page.getByRole('spinbutton', { name: 'X Position in centimetres' });
  const initial = await position.inputValue();
  await page.mouse.move(labelX - 24, labelY);
  await page.mouse.down();
  await page.mouse.move(labelX + 26, labelY, { steps: 8 });
  await page.mouse.up();
  await expect(position).not.toHaveValue(initial);
  await page.getByRole('button', { name: 'Select (Q)', exact: true }).click();
  const canvas = (await page.locator('canvas').boundingBox())!;
  await page.mouse.click(canvas.x + canvas.width * 0.2, canvas.y + canvas.height * 0.2);
  await page.getByRole('button', { name: 'Move (G)', exact: true }).click();
  await expect(x).toBeHidden();
});
