import { expect, test } from '@playwright/test';

test('places basic shapes, edits the pipe and cube, and reopens them from a file', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('forma:displayUnit', 'mm');
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('tab', { name: 'Library' }).click();
  const section = page.getByRole('heading', { name: 'Basic Shapes' }).locator('..');
  const add = (shape: string) => section.getByRole('button', { name: new RegExp(`^${shape}\\b`) }).click();
  const dimension = (label: string) => page.getByRole('spinbutton', { name: `${label} in millimetres`, exact: true });
  async function change(label: string, value: string) {
    await dimension(label).fill(value);
    await dimension(label).press('Enter');
  }

  await add('Panel');
  await expect(dimension('Width')).toHaveValue('600');
  await expect(dimension('Height')).toHaveValue('400');
  await expect(dimension('Depth')).toHaveValue('18');

  await add('Cube');
  for (const axis of ['Width', 'Height', 'Depth']) await expect(dimension(axis)).toHaveValue('100');
  await change('Width', '140');

  await add('Pipe');
  await expect(dimension('Outside Diameter')).toHaveValue('32');
  await expect(dimension('Length')).toHaveValue('300');
  await expect(dimension('Wall Thickness')).toHaveValue('2');
  await change('Outside Diameter', '40');
  await change('Length', '250');
  await change('Wall Thickness', '99');
  await expect(dimension('Wall Thickness')).toHaveValue('19.5');
  await change('Wall Thickness', '3');

  await page.getByRole('button', { name: 'Save to File', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save design', exact: true }).click();
  const file = test.info().outputPath('Basic Shapes.forma.json');
  await (await downloaded).saveAs(file);
  await page.getByRole('button', { name: 'New File', exact: true }).click();
  await page.getByRole('button', { name: "Don't save", exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  await (await chooser).setFiles(file);
  const assembly = page.getByRole('tab', { name: 'Assembly' });
  if (await assembly.getAttribute('aria-selected') !== 'true') await assembly.click();
  await page.getByRole('treeitem', { name: /Pipe/ }).click();
  await expect(dimension('Outside Diameter')).toHaveValue('40');
  await expect(dimension('Length')).toHaveValue('250');
  await expect(dimension('Wall Thickness')).toHaveValue('3');
  await page.getByRole('treeitem', { name: /Cube/ }).click();
  await expect(dimension('Width')).toHaveValue('140');
  await expect(dimension('Height')).toHaveValue('100');
  await expect(page.getByRole('treeitem', { name: /Panel/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Cut List' }).click();
  await expect(page.getByText('Panel', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Pipe', exact: true })).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'Cube', exact: true })).toHaveCount(0);
});

test('a radial pipe handle scales both diameters and the bore together', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('forma:displayUnit', 'mm');
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('heading', { name: 'Basic Shapes' }).locator('..')
    .getByRole('button', { name: /^Pipe\b/ }).click();
  await page.getByRole('button', { name: 'Front', exact: true }).and(page.locator(':not([aria-pressed])')).click();
  await page.keyboard.press('r');
  const field = (name: string) => page.getByRole('spinbutton', { name: name + ' in millimetres', exact: true });
  const diameter = field('Outside Diameter');
  await expect(diameter).toHaveValue('32');
  const label = page.locator('[data-gizmo-axis="X"]');
  await expect(label).toBeVisible();
  const box = (await label.boundingBox())!;
  const x = box.x + box.width / 2 - 20;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 48, y, { steps: 8 });
  await page.mouse.up();
  await expect(diameter).not.toHaveValue('32');
  const od = Number(await diameter.inputValue());
  const wall = Number(await field('Wall Thickness').inputValue());
  expect(od).toBeGreaterThan(32);
  expect(wall).toBeCloseTo(od / 16);
  await expect(field('Length')).toHaveValue('300');

  await page.getByRole('button', { name: 'Save to File', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save design', exact: true }).click();
  const file = test.info().outputPath('scaled-pipe.forma.json');
  await (await download).saveAs(file);
  const { readFile } = await import('node:fs/promises');
  const { doc } = JSON.parse(await readFile(file, 'utf8'));
  const part = doc.customParts[0];
  const [sx, sy, sz] = doc.transforms[part.id].scale;
  expect(sx).toBeCloseTo(sy);
  expect(part.w * sx).toBeCloseTo(od);
  expect(part.wallMm * sy).toBeCloseTo(wall);
  expect(part.d * sz).toBe(300);

  await page.keyboard.press('Control+z');
  await expect(diameter).toHaveValue('32');
  await expect(field('Wall Thickness')).toHaveValue('2');
  await page.getByRole('button', { name: 'New File', exact: true }).click();
  await page.getByRole('button', { name: "Don't save", exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  await (await chooser).setFiles(file);
  await page.getByRole('tab', { name: 'Assembly' }).click();
  await page.getByRole('treeitem', { name: /Pipe/ }).click();
  await expect(diameter).toHaveValue(String(od));
  await field('Wall Thickness').fill('3');
  await field('Wall Thickness').press('Enter');
  await expect(field('Wall Thickness')).toHaveValue('3');
  await diameter.fill('80');
  await diameter.press('Enter');
  await expect(diameter).toHaveValue('80');
  await expect(field('Wall Thickness')).toHaveValue('3');
});

test('opening an older oval keeps its geometry until the diameter is edited', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('forma:displayUnit', 'mm'));
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  const part = { id: 'old-pipe', label: 'Pipe', shape: 'pipe', category: 'panel', presetId: 'basic-pipe',
    w: 32, h: 32, d: 300, wallMm: 2 };
  const transform = { position: [0, 0.016, 0], quaternion: [0, 0, 0, 1], scale: [2, 1, 1] };
  await (await chooser).setFiles({
    name: 'oval.forma.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schemaVersion: 5, doc: {
      customParts: [part], transforms: { [part.id]: transform },
    } })),
  });
  await page.getByRole('tab', { name: 'Assembly' }).click();
  await page.getByRole('treeitem', { name: /Pipe/ }).click();
  const oval = page.getByText(/Oval cross-section/);
  await expect(oval).toContainText('Local Y measures 32 mm outside');
  const diameter = page.getByRole('spinbutton', { name: 'Outside Diameter in millimetres' });
  await expect(diameter).toHaveValue('64');
  await diameter.focus();
  await diameter.press('Tab');
  await expect(oval).toBeVisible();
  await diameter.fill('70');
  await diameter.press('Enter');
  await expect(oval).toBeHidden();
  await expect(page.getByRole('spinbutton', { name: 'Wall Thickness in millimetres' })).toHaveValue('4');
});
