import { expect, test } from '@playwright/test';

test('Space previews a hand without pointer movement and gives an active drag priority', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
  const move = page.getByRole('button', { name: 'Move (G)' });
  await move.click();
  const selection = page.getByRole('spinbutton', { name: 'X Position in centimetres' });
  const xPosition = await selection.inputValue();
  const canvas = page.locator('canvas');
  const box = (await canvas.boundingBox())!;
  const x = box.width * 0.2;
  const y = box.height * 0.42;
  await canvas.hover({ position: { x, y } });
  const defaultCursor = await canvas.evaluate((el) => getComputedStyle(el).cursor);

  await page.keyboard.down('Space');
  await expect(canvas).toHaveCSS('cursor', 'grab');
  await page.keyboard.up('Space');
  await expect(canvas).toHaveCSS('cursor', defaultCursor);
  await page.keyboard.down('Space');
  await expect(canvas).toHaveCSS('cursor', 'grab');
  await page.mouse.down();
  await page.mouse.move(box.x + x + 50, box.y + y + 20);
  await expect(canvas).toHaveCSS('cursor', 'grabbing');
  await page.mouse.up();
  await expect(canvas).toHaveCSS('cursor', 'grab');

  await page.mouse.down();
  await page.mouse.move(box.x + x + 100, box.y + y + 40);
  await expect(canvas).toHaveCSS('cursor', 'grabbing');
  await page.keyboard.up('Space');
  await expect(canvas).toHaveCSS('cursor', 'grabbing');
  await page.mouse.up();
  await expect(canvas).toHaveCSS('cursor', defaultCursor);
  await expect(move).toHaveAttribute('aria-pressed', 'true');
  await expect(selection).toHaveValue(xPosition);
});

test('Space cursor is limited to the viewport and clears on blur without changing H Pan', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('canvas');
  await canvas.hover({ position: { x: 150, y: 180 } });
  const defaultCursor = await canvas.evaluate((el) => getComputedStyle(el).cursor);
  const pan = page.getByRole('button', { name: 'Pan (H)' });
  const library = page.getByRole('tab', { name: 'Library' });
  const libraryCursor = await library.evaluate((el) => getComputedStyle(el).cursor);

  await page.keyboard.press('h');
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveCSS('cursor', defaultCursor);
  await page.keyboard.down('Space');
  await expect(canvas).toHaveCSS('cursor', 'grab');
  await library.hover();
  await expect(library).toHaveCSS('cursor', libraryCursor);
  await canvas.hover({ position: { x: 150, y: 180 } });
  const box = (await canvas.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + 200);
  await expect(canvas).toHaveCSS('cursor', 'grabbing');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(canvas).toHaveCSS('cursor', defaultCursor);
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.up();
  await page.keyboard.up('Space');
});
