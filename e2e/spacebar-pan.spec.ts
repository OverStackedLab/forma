import { expect, test, type Page } from '@playwright/test';

async function addPart(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  return (await canvas.boundingBox())!;
}

async function canvasDrag(page: Page, x: number, y: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 110, y + 30, { steps: 8 });
  await page.mouse.up();
}

async function lookDirection(page: Page) {
  return page.evaluate(async () => {
    const path = '/src/viewport/viewportApi.ts';
    const { viewportApi } = await import(path);
    return Object.values(viewportApi().viewNudgeFrame().look as Record<string, number>)
      .map((v) => Math.round(v * 1e5));
  });
}

function directionDelta(a: number[], b: number[]) {
  return Math.hypot(...a.map((value, i) => value - b[i]!));
}

async function settledDirection(page: Page) {
  let previous: number[] | undefined;
  let consecutive = 0;
  await expect.poll(async () => {
    const current = await lookDirection(page);
    consecutive = previous && directionDelta(previous, current) < 100 ? consecutive + 1 : 0;
    previous = current;
    return consecutive;
  }, { timeout: 9000 }).toBeGreaterThanOrEqual(2);
  return previous!;
}

test('Space drag pans without orbiting, moving the selected part, or leaving Move mode', async ({ page }) => {
  const box = await addPart(page);
  const move = page.getByRole('button', { name: 'Move (G)' });
  await move.click();
  const xPosition = page.getByRole('spinbutton', { name: 'X Position in centimetres' });
  const position = await xPosition.inputValue();
  // Let the insert's camera flight settle before recording a baseline.
  const x = box.x + box.width * 0.18;
  const y = box.y + box.height * 0.4;
  const direction = await settledDirection(page);
  await page.keyboard.down('Space');
  const before = await page.locator('canvas').screenshot();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 55, y + 15, { steps: 4 });
  await page.keyboard.up('Space');
  await expect(move).toHaveAttribute('aria-pressed', 'true');
  // Releasing Space mid-drag must not reinterpret the active gesture as orbit.
  await page.mouse.move(x + 110, y + 30, { steps: 4 });
  await page.mouse.up();
  const after = await page.locator('canvas').screenshot();
  expect(after.equals(before)).toBe(false);
  expect(directionDelta(await settledDirection(page), direction)).toBeLessThan(400);
  await page.keyboard.down('Space');
  await page.mouse.click(x, y);
  await page.keyboard.up('Space');
  await expect(move).toHaveAttribute('aria-pressed', 'true');
  await expect(xPosition).toHaveValue(position);
  // The next ordinary left drag rotates like it did before the temporary pan.
  await canvasDrag(page, x, y);
  await expect.poll(async () => directionDelta(await lookDirection(page), direction)).toBeGreaterThan(1500);
});

test('blur releases temporary pan; H Pan mode still works and survives Space', async ({ page }) => {
  const box = await addPart(page);
  const x = box.x + box.width * 0.16;
  const y = box.y + box.height * 0.42;
  const temporaryPan = () => page.evaluate(async () => {
    const path = '/src/store/uiStore.ts';
    const { useUiStore } = await import(path);
    return useUiStore.getState().temporaryPan;
  });
  await page.keyboard.down('Space');
  await expect.poll(temporaryPan).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  // Verify loss of focus releases the override without relying on an orbit
  // settling before we can exercise the independent H Pan shortcut.
  await expect.poll(temporaryPan).toBe(false);
  await page.keyboard.up('Space');
  await page.keyboard.press('h');
  const pan = page.getByRole('button', { name: 'Pan (H)' });
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  const direction = await settledDirection(page);
  await canvasDrag(page, x, y);
  expect(directionDelta(await settledDirection(page), direction)).toBeLessThan(400);
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
});

test('Space can still be typed in a Properties text field', async ({ page }) => {
  await addPart(page);
  const name = page.getByRole('textbox', { name: 'Part name' });
  await name.fill('Kitchen');
  await name.press('Space');
  await name.pressSequentially('island');
  await expect(name).toHaveValue('Kitchen island');
});
