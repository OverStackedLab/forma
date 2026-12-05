import { expect, test, type Page } from '@playwright/test';

const counters = {
  preset: 'countertop-jarstorp-white-1860',
  uiModule: '/src/store/uiStore.ts',
  documentModule: '/src/store/documentStore.ts',
  actionModule: '/src/store/actions.ts',
};

async function prepareScene(page: Page, parts: { x: number; hidden?: true; selected?: true }[]) {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.evaluate(async ({ counters, parts }) => {
    // Set up geometry through the live editor stores; the test drives the
    // camera via the same buttons the user clicks.
    const { useDocumentStore } = await import(counters.documentModule);
    const { useUiStore } = await import(counters.uiModule);
    const actions = await import(counters.actionModule);
    const selection: string[] = [];
    for (const part of parts) {
      actions.addCustomPanel(counters.preset, {
        point: { x: part.x, y: 0, z: 0 },
        normal: { x: 0, y: 1, z: 0 },
      });
      const id = useDocumentStore.getState().customParts.at(-1).id;
      if (part.hidden) actions.togglePartVisibility(id);
      if (part.selected) selection.push(id);
    }
    useUiStore.getState().setSelection(selection);
  }, { counters, parts });
  await page.getByRole('button', { name: 'Toggle grid' }).click();
}

/** The white countertops are bright, unlike the transparent floor/shadow. */
function silhouette(page: Page) {
  return page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    let left = copy.width;
    let right = -1;
    let top = copy.height;
    let bottom = -1;
    let pixels = 0;
    for (let y = 0; y < copy.height; y++) {
      for (let x = 0; x < copy.width; x++) {
        const i = 4 * (y * copy.width + x);
        if (data[i + 3]! < 240 || Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < 130) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        pixels += 1;
      }
    }
    return {
      pixels,
      left: left / copy.width,
      right: right / copy.width,
      top: top / copy.height,
      bottom: bottom / copy.height,
      width: Math.max(0, right - left + 1) / copy.width,
    };
  });
}

test('Top to 3D fits distant visible parts and ignores a hidden outlier', async ({ page }) => {
  await prepareScene(page, [{ x: 4 }, { x: 8 }, { x: -9, hidden: true }]);
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect.poll(async () => {
    const { pixels, left, right, top, bottom, width } = await silhouette(page);
    return pixels > 1000 && left > 0.04 && right < 0.96 &&
      top > 0.05 && bottom < 0.95 && width > 0.45;
  }).toBe(true);
});

test('Top to 3D keeps the selected off-origin part visible and selected', async ({ page }) => {
  await prepareScene(page, [{ x: 4 }, { x: 8, selected: true }]);
  const position = page.getByRole('spinbutton', { name: 'X Position in centimetres' });
  await expect(position).toHaveValue('800');
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect.poll(async () => {
    const { pixels, top, bottom } = await silhouette(page);
    return pixels > 100 && top > 0.05 && bottom < 0.95;
  }).toBe(true);
  await expect(position).toHaveValue('800');
});
