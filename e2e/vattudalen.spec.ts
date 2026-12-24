import { expect, test } from '@playwright/test';

for (const side of ['right', 'left']) {
  const label = `VATTUDALEN sink · ${side} drainboard`;

  test(`${label} keeps its size, orientation and purchased finish after reopening`, async ({ page }) => {
    await page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
    await page.goto('/');
    await expect(page.locator('canvas')).toBeVisible();
    await page.evaluate(async () => {
      const path = '/src/store/documentStore.ts';
      const { useDocumentStore } = await import(path);
      useDocumentStore.setState({ defaultHardwareFinishId: 'brushed-brass' });
    });
    await page.getByRole('tab', { name: 'Library' }).click();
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
      return { part, transform: state.transforms[part.id], override: state.overrides[part.id], defaultFinish: state.defaultHardwareFinishId };
    });
    expect(restored.part).toMatchObject({
      label, w: 690, h: 180, d: 470, shape: 'vattudalen', category: 'hardware', presetId: `vattudalen-${side}`,
    });
    expect(restored.transform.quaternion).toEqual(side === 'right' ? [0, 0, 0, 1] : [0, 1, 0, 0]);
    expect(restored.defaultFinish).toBe('brushed-brass');
    expect(restored.override).toMatchObject({ material: 'metal', color: 'steel' });
    await page.getByRole('tab', { name: 'Cut List' }).click();
    await expect(page.getByText('Purchased Hardware', { exact: true })).toBeVisible();
    await expect(page.getByText('Sheet Goods', { exact: true })).toHaveCount(0);
    await expect(page.getByText(label, { exact: true }).last()).toBeVisible();
  });
}
