import { expect, test, type Page } from '@playwright/test';

const lightRow = (page: Page) => page.getByRole('treeitem', { name: /Point light 1/ });
const properties = (page: Page) => page.getByRole('region', { name: 'Point light properties' });

async function addCountertop(page: Page) {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
  await page.getByRole('tab', { name: 'Assembly' }).click();
  await page.getByRole('button', { name: 'Front', exact: true }).and(page.locator(':not([aria-pressed])')).click();
}

test('adds, moves, edits and reopens a point light without adding a part', async ({ page }, testInfo) => {
  await addCountertop(page);
  await page.getByRole('button', { name: 'Add Light' }).click();
  await expect(lightRow(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Move (G)' })).toHaveAttribute('aria-pressed', 'true');
  const x = page.locator('[data-gizmo-axis="X"]');
  await expect(x).toBeVisible();
  await expect(page.locator('[data-gizmo-axis="Z"]')).toBeHidden();
  const box = (await x.boundingBox())!;
  const position = page.getByRole('spinbutton', { name: 'Light X Position in centimetres' });
  const initial = await position.inputValue();
  // The label sits beyond the handle's tip; drag back along the handle.
  await page.mouse.move(box.x + box.width / 2 - 17, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 26, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(position).not.toHaveValue(initial);
  const moved = await position.inputValue();

  const brightness = page.getByRole('spinbutton', { name: 'Brightness in candela' });
  await brightness.fill('125');
  await brightness.press('Enter');
  await properties(page).getByLabel('Light color').fill('#ff9000');
  await properties(page).getByLabel('Light enabled').uncheck();

  await page.getByRole('button', { name: 'Save to File', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save design', exact: true }).click();
  const file = testInfo.outputPath('Lighting.forma.json');
  await (await downloading).saveAs(file);

  await page.getByRole('button', { name: 'New File', exact: true }).click();
  await page.getByRole('button', { name: "Don't save", exact: true }).click();
  await expect(lightRow(page)).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  await (await chooser).setFiles(file);

  await lightRow(page).click();
  await expect(position).toHaveValue(moved);
  await expect(brightness).toHaveValue('125');
  await expect(properties(page).getByLabel('Light color')).toHaveValue('#ff9000');
  await expect(properties(page).getByLabel('Light enabled')).not.toBeChecked();
  await page.getByRole('tab', { name: 'Cut List', exact: true }).click();
  await expect(page.getByText('Lighting · 1 part', { exact: true })).toBeVisible();
  await expect(page.getByText('KARLBY walnut veneer', { exact: true }).last()).toBeVisible();
  await page.getByRole('tab', { name: 'Model', exact: true }).click();
  await properties(page).getByRole('button', { name: 'Delete light' }).click();
  await expect(lightRow(page)).toHaveCount(0);
  await expect(page.getByRole('treeitem', { name: /KARLBY walnut veneer/ })).toBeVisible();
});

async function renderState(page: Page) {
  return page.evaluate(async () => {
    const path = '/src/viewport/viewportApi.ts';
    const { viewportApi } = await import(path);
    const png = viewportApi().exportImage();
    return { png, lights: (window as any).readFixtureLights() };
  });
}

test('Render uses an enabled point light and omits its edit marker', async ({ page }) => {
  await addCountertop(page);
  await page.evaluate(async () => {
    const path = '/src/viewport/SceneManager.ts';
    const { SceneManager } = await import(path);
    const renderNow = SceneManager.prototype.renderNow;
    SceneManager.prototype.renderNow = function () {
      const scene = this.scene;
      (window as any).readFixtureLights = () => scene.getObjectByName('Forma scene lights').children.map(
        (node: any) => node.children.map((child: any) => ({ type: child.type, visible: child.visible })),
      );
      renderNow.call(this);
    };
  });

  await page.getByRole('button', { name: 'Add Light' }).click();
  expect((await renderState(page)).lights).toEqual([[
    { type: 'PointLight', visible: false },
    { type: 'Mesh', visible: true },
  ]]);
  const brightness = page.getByRole('spinbutton', { name: 'Brightness in candela' });
  await brightness.fill('200');
  await brightness.press('Enter');
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await page.getByRole('tab', { name: 'Render', exact: true }).click();
  const lit = await renderState(page);
  expect(lit.lights).toEqual([[
    { type: 'PointLight', visible: true },
    { type: 'Mesh', visible: false },
  ]]);
  await page.getByRole('tab', { name: 'Model', exact: true }).click();
  await properties(page).getByLabel('Light enabled').uncheck();
  await page.getByRole('tab', { name: 'Render', exact: true }).click();
  const unlit = await renderState(page);
  expect(unlit.lights).toEqual([[
    { type: 'PointLight', visible: false },
    { type: 'Mesh', visible: false },
  ]]);
  expect(lit.png).not.toBe(unlit.png);
});
