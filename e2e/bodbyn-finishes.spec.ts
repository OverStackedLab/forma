import { expect, test } from '@playwright/test';

test('new BODBYN fronts use White on click and drop without recoloring saved fronts', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();

  // With nothing selected, the Color tab controls the design default.
  await page.getByRole('tab', { name: 'Color', exact: true }).click();
  const oak = page.getByRole('button', { name: 'Oak', exact: true });
  const white = page.getByRole('button', { name: 'White', exact: true });
  const darkGray = page.getByRole('button', { name: 'Dark Gray', exact: true });
  await oak.click();
  await expect(oak).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('tab', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: /BODBYN off-white door 60×100 cm/ }).click();
  // Away from the bottom Hardware section, White reflects the selected front.
  await expect(white).toHaveAttribute('aria-pressed', 'true');
  await darkGray.click();
  await expect(darkGray).toHaveAttribute('aria-pressed', 'true');

  const glassPreset = page.getByRole('button', { name: /BODBYN off-white glass door 30×100 cm/ });
  await glassPreset.dragTo(canvas, { targetPosition: { x: 250, y: 550 } });
  await expect(page.getByText(/glass door 30×100 cm added to scene/)).toBeVisible();
  await expect(white).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Save to File', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save design', exact: true }).click();
  const file = testInfo.outputPath('BODBYN.finish.forma.json');
  await (await download).saveAs(file);

  await page.getByRole('button', { name: 'New File', exact: true }).click();
  await page.getByRole('button', { name: "Don't save", exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  await (await chooser).setFiles(file);

  await page.getByRole('tab', { name: 'Assembly', exact: true }).click();
  await page.getByRole('tab', { name: 'Color', exact: true }).click();
  await expect(oak).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('treeitem', { name: /BODBYN off-white door 60×100 cm/ }).click();
  await expect(darkGray).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('treeitem', { name: /BODBYN off-white glass door 30×100 cm/ }).click();
  await expect(white).toHaveAttribute('aria-pressed', 'true');
});
