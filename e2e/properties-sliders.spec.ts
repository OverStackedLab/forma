import { expect, test, type Locator, type Page } from '@playwright/test';

async function selectCountertop(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
}

async function dragRight(page: Page, slider: Locator, checkWhileDragging?: () => Promise<void>) {
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const centerY = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, centerY);
  await page.mouse.down();
  try {
    await page.mouse.move(box.x + box.width * 0.89, centerY, { steps: 12 });
    await checkWhileDragging?.();
    await page.mouse.move(box.x + box.width - 1, centerY, { steps: 8 });
  } finally {
    await page.mouse.up();
  }
}

test('single-part rotation follows a drag past 90° and reaches 180° on all three axes', async ({ page }) => {
  await selectCountertop(page);
  for (const axis of ['Y', 'X', 'Z']) {
    const slider = page.getByRole('slider', { name: `${axis} Angle`, exact: true });
    const number = page.getByRole('spinbutton', { name: `${axis} Angle in degrees` });
    await expect(slider).toHaveValue('0');
    await dragRight(page, slider, async () => {
      expect(Number(await slider.inputValue())).toBeGreaterThan(110);
    });
    await expect(slider).toHaveValue('180');
    await expect(number).toHaveValue('180');
  }
  // Editing Y past 90° must not rewrite either of the other authored axes.
  await expect(page.getByRole('spinbutton', { name: 'Y Angle in degrees' })).toHaveValue('180');
});

test('a cabinet group can drag through the same range and keep its angle', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: /Base cabinet 60×60 cm/ }).click();
  const slider = page.getByRole('slider', { name: 'Group Y Angle', exact: true });
  await dragRight(page, slider, async () => {
    expect(Number(await slider.inputValue())).toBeGreaterThan(110);
  });
  await expect(slider).toHaveValue('180');
  await expect(page.getByRole('spinbutton', { name: 'Group Y Angle in degrees' })).toHaveValue('180');
});

test('position and width sliders reach their upper endpoints', async ({ page }) => {
  await selectCountertop(page);
  for (const name of ['Width', 'X Position']) {
    const slider = page.getByRole('slider', { name, exact: true });
    await dragRight(page, slider);
    await expect(slider).toHaveValue((await slider.getAttribute('max'))!);
  }
});

test('typed and keyboard rotation keep the angle aligned with the saved orientation', async ({ page }) => {
  await selectCountertop(page);
  const slider = page.getByRole('slider', { name: 'Y Angle', exact: true });
  const number = page.getByRole('spinbutton', { name: 'Y Angle in degrees' });
  await number.fill('135');
  await number.press('Enter');
  await expect(slider).toHaveValue('135');
  await slider.press('ArrowRight');
  await expect(number).toHaveValue('136');
  await expect.poll(() => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('forma:doc:v6') ?? '{}');
    const id = saved.doc?.customParts[0]?.id;
    const q = saved.doc?.transforms[id]?.quaternion;
    return q ? Math.abs(q[1]) : 0;
  })).toBeCloseTo(Math.sin(68 * Math.PI / 180), 5);

  await slider.press('Home');
  await expect(slider).toHaveValue('-180');
  await expect(number).toHaveValue('-180');
});
