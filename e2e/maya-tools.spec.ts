import { expect, test, type Page } from '@playwright/test';

const LEFT = 'maya-left';
const RIGHT = 'maya-right';

async function openTwoParts(page: Page) {
  await page.addInitScript(([left, right]) => {
    if (localStorage.getItem('forma:doc')) return;
    localStorage.setItem('forma:doc', JSON.stringify({
      schemaVersion: 5,
      doc: {
        customParts: [
          { id: left, label: 'Left test part', category: 'panel', shape: 'box', w: 280, h: 280, d: 40 },
          { id: right, label: 'Right test part', category: 'panel', shape: 'box', w: 280, h: 280, d: 40 },
        ],
        transforms: {
          [left]: { position: [-0.45, 0.14, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] },
          [right]: { position: [0.45, 0.14, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] },
        },
      },
    }));
  }, [LEFT, RIGHT]);
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('tab', { name: 'Assembly' }).click();
}

async function getXPositions(page: Page): Promise<number[]> {
  return page.evaluate(([left, right]) => {
    const { doc } = JSON.parse(localStorage.getItem('forma:doc')!);
    return [doc.transforms[left!].position[0], doc.transforms[right!].position[0]];
  }, [LEFT, RIGHT]);
}

test('Maya tool shortcuts preserve the selection and leave text fields alone', async ({ page }) => {
  await openTwoParts(page);
  const left = page.getByRole('treeitem', { name: /Left test part/ });
  const right = page.getByRole('treeitem', { name: /Right test part/ });
  await left.click();
  await right.click({ modifiers: ['Shift'] });
  const buttons = [
    ['w', 'Move (W)'], ['e', 'Rotate (E)'], ['r', 'Scale (R)'], ['q', 'Select (Q)'],
  ] as const;
  for (const [key, active] of buttons) {
    await page.keyboard.press(key);
    for (const [, label] of buttons) {
      await expect(page.getByRole('button', { name: label, exact: true }))
        .toHaveAttribute('aria-pressed', String(label === active));
    }
    await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  }
  await left.click();
  const name = page.getByLabel('Part name');
  await name.focus();
  await page.keyboard.press('w');
  await expect(page.getByRole('button', { name: 'Select (Q)', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
});

test('the Maya Move gizmo drags both selected parts and undoes in one step', async ({ page }) => {
  await openTwoParts(page);
  await page.getByRole('treeitem', { name: /Left test part/ }).click();
  await page.getByRole('treeitem', { name: /Right test part/ }).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Front', exact: true }).first().click();
  await page.keyboard.press('w');
  await expect(page.getByRole('button', { name: 'Move (W)', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');

  // Front view fits the two parts with the shared pivot at the canvas center.
  await page.waitForTimeout(1500);
  const bounds = await page.locator('canvas').boundingBox();
  if (!bounds) throw new Error('missing viewport');
  const x = bounds.x + bounds.width / 2 + 35;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x - 1, y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 66, y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await getXPositions(page))[0]).toBeGreaterThan(-0.45);
  const [left, right] = await getXPositions(page);
  expect(right! - left!).toBeCloseTo(0.9, 5);
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => getXPositions(page)).toEqual([-0.45, 0.45]);
});

test('typing a clearance still moves only the second selected part', async ({ page }) => {
  await openTwoParts(page);
  await page.getByRole('treeitem', { name: /Left test part/ }).click();
  await page.getByRole('treeitem', { name: /Right test part/ }).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Front', exact: true }).first().click();
  await page.keyboard.press('w');
  await page.getByTestId('selection-dimension').filter({ hasText: '62 cm' }).click();
  const gap = page.getByRole('textbox', { name: 'Clearance' });
  await gap.fill('72');
  await gap.press('Enter');
  await expect.poll(async () => (await getXPositions(page)).map(
    (x) => Math.round(x * 1000),
  )).toEqual([-450, 550]);
});

test('dragging a selected object surface moves the selection and Escape cancels', async ({ page }) => {
  await openTwoParts(page);
  await page.getByRole('treeitem', { name: /Left test part/ }).click();
  await page.getByRole('treeitem', { name: /Right test part/ }).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Front', exact: true }).first().click();
  await page.keyboard.press('w');
  await expect(page.getByRole('button', { name: 'Move (W)', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
  const bounds = await page.locator('canvas').boundingBox();
  if (!bounds) throw new Error('missing viewport');
  const x = bounds.x + bounds.width * 0.195;
  const y = bounds.y + bounds.height / 2 + 20;
  await page.mouse.click(x, y);
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await getXPositions(page))[0]).toBeGreaterThan(-0.45);
  const [left, right] = await getXPositions(page);
  expect(right! - left!).toBeCloseTo(0.9, 5);
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();

  const undo = page.getByRole('button', { name: 'Undo' });
  await undo.click();
  await expect.poll(() => getXPositions(page)).toEqual([-0.45, 0.45]);
  await expect(undo).toBeDisabled();

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 45, y, { steps: 9 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Select (Q)', exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await expect(undo).toBeDisabled();
  expect(await getXPositions(page)).toEqual([-0.45, 0.45]);
});
