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
