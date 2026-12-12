import { expect, test } from '@playwright/test';

const label = 'ENERYDA knob black 27 mm';

test('the ENERYDA knob inserts in black and persists as purchased hardware', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.evaluate(async () => {
    const path = '/src/store/documentStore.ts';
    const { useDocumentStore } = await import(path);
    useDocumentStore.setState({ defaultHardwareFinishId: 'brushed-brass' });
  });
  await page.getByRole('tab', { name: 'Library' }).click();
  await expect(page.getByRole('button', { name: /BAGGANÄS/ })).toHaveCount(0);
  await page.getByRole('button', { name: new RegExp(label) }).click();
  await page.getByRole('tab', { name: 'Assembly' }).click();
  await expect(page.getByRole('treeitem', { name: new RegExp(label) })).toHaveCount(1);
  await page.getByRole('button', { name: 'Save to File', exact: true }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save design', exact: true }).click();
  const file = test.info().outputPath('Hardware.forma.json');
  await (await downloaded).saveAs(file);

  await page.getByRole('button', { name: 'New File', exact: true }).click();
  await page.getByRole('button', { name: "Don't save", exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByRole('treeitem', { name: new RegExp(label) })).toHaveCount(1);
  const restored = await page.evaluate(async () => {
    const path = '/src/store/documentStore.ts';
    const { useDocumentStore } = await import(path);
    const state = useDocumentStore.getState();
    const part = state.customParts[0];
    return { part, override: state.overrides[part.id], defaultFinish: state.defaultHardwareFinishId };
  });
  expect(restored.part).toMatchObject({
    label, w: 27, h: 27, d: 24, shape: 'eneryda-knob', category: 'hardware', presetId: 'eneryda-knob',
  });
  expect(restored.defaultFinish).toBe('brushed-brass');
  expect(restored.override).toMatchObject({ material: 'metal', color: 'matte-black' });
  await page.getByRole('tab', { name: 'Cut List' }).click();
  await expect(page.getByText('Purchased Hardware', { exact: true })).toBeVisible();
});

test('placing the knob on a vertical front uses its 24 mm projection', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  const placement = await page.evaluate(async () => {
    const actionsPath = '/src/store/actions.ts';
    const storePath = '/src/store/documentStore.ts';
    const { addCustomPanel } = await import(actionsPath);
    const { useDocumentStore } = await import(storePath);
    addCustomPanel('eneryda-knob', { point: { x: 0.4, y: 0.8, z: 0.3 }, normal: { x: 0, y: 0, z: 1 } });
    const state = useDocumentStore.getState();
    return state.transforms[state.customParts[0].id].position;
  });
  expect(placement).toEqual([0.4, 0.8, 0.312]);
});
