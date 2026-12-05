import { expect, test, type Page } from '@playwright/test';
import type { SceneManager } from '../src/viewport/SceneManager';

type FrameRead = {
  projection: string;
  back: number[];
  targetX: number;
  scale: number;
  visible: { x: number; fits: boolean }[];
  selection: string[];
};

type FrameWindow = Window & {
  readFrame?: () => FrameRead;
  beforeFrameClick?: FrameRead;
};

type PartFixture = { x: number; z: number; selected?: boolean; hidden?: boolean };

async function setup(page: Page, parts: PartFixture[]) {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.evaluate(async (parts) => {
    const actionsPath = '/src/store/actions.ts';
    const documentPath = '/src/store/documentStore.ts';
    const uiPath = '/src/store/uiStore.ts';
    const scenePath = '/src/viewport/SceneManager.ts';
    const boundsPath = '/src/viewport/bounds.ts';
    const { addCustomPanel, togglePartVisibility } = await import(actionsPath);
    const { useDocumentStore } = await import(documentPath);
    const { useUiStore } = await import(uiPath);
    const { SceneManager } = await import(scenePath);
    const { worldBoundsExcludingHalos } = await import(boundsPath);
    const win = window as FrameWindow;
    const observe = (scene: SceneManager) => {
      win.readFrame = () => {
        const { camera, controls } = scene;
        const back = camera.position.clone().sub(controls.target).normalize();
        const corner = back.clone();
        return {
          projection: camera.type,
          back: back.toArray().map((v) => Math.round(v * 100_000) / 100_000),
          targetX: Math.round(controls.target.x * 100) / 100,
          scale: 'zoom' in camera && 'top' in camera
            ? (camera.top - camera.bottom) / camera.zoom
            : camera.position.distanceTo(controls.target),
          visible: scene.partsGroup.children.filter((p) => p.visible).map((part) => {
            const box = worldBoundsExcludingHalos(part);
            let fits = Boolean(box);
            if (box) for (const x of [box.min.x, box.max.x]) {
              for (const y of [box.min.y, box.max.y]) {
                for (const z of [box.min.z, box.max.z]) {
                  corner.set(x, y, z).project(camera);
                  fits &&= Math.abs(corner.x) < 1 && Math.abs(corner.y) < 1 && Math.abs(corner.z) < 1;
                }
              }
            }
            return { x: Math.round(part.position.x), fits };
          }),
          selection: [...useUiStore.getState().selectedPartIds],
        };
      };
    };
    const usePerspective = SceneManager.prototype.usePerspective;
    SceneManager.prototype.usePerspective = function (this: SceneManager) {
      usePerspective.call(this);
      observe(this);
    };
    const useOrthographic = SceneManager.prototype.useOrthographic;
    SceneManager.prototype.useOrthographic = function (
      this: SceneManager, ...args: Parameters<SceneManager['useOrthographic']>
    ) {
      useOrthographic.apply(this, args);
      observe(this);
    };

    const selected: string[] = [];
    for (const part of parts) {
      addCustomPanel('countertop-jarstorp-white-1860', {
        point: { x: part.x, y: 0, z: part.z },
        normal: { x: 0, y: 1, z: 0 },
      });
      const id = useDocumentStore.getState().customParts.at(-1).id;
      if (part.hidden) togglePartVisibility(id);
      if (part.selected) selected.push(id);
    }
    useUiStore.getState().setSelection(selected);
  }, parts);
}

const viewButton = (page: Page, name: string) =>
  page.getByRole('button', { name: 'Frame', exact: true }).locator('..')
    .getByRole('button', { name, exact: true });

const readFrame = (page: Page) => page.evaluate(() => (window as FrameWindow).readFrame!());

// Read the pose that OrbitControls actually rendered after the preset change.
const renderedFrame = (page: Page) => page.evaluate(() => new Promise<FrameRead>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve((window as FrameWindow).readFrame!())));
}));

test('Frame and F keep Top, Front, and Side views while fitting their selection', async ({ page }) => {
  await setup(page, [{ x: -7, z: -3 }, { x: 4, z: -1, selected: true }, { x: 8, z: 2, selected: true }]);
  for (const view of ['Top', 'Front', 'Side']) {
    await viewButton(page, view).click();
    await page.evaluate(async (count) => {
      const documentPath = '/src/store/documentStore.ts';
      const uiPath = '/src/store/uiStore.ts';
      const { useDocumentStore } = await import(documentPath);
      const { useUiStore } = await import(uiPath);
      const ids = useDocumentStore.getState().customParts.slice(-count).map((part: { id: string }) => part.id);
      useUiStore.getState().setSelection(ids);
    }, view === 'Top' ? 1 : 2);
    const before = await renderedFrame(page);
    if (view === 'Top') await page.keyboard.press('f');
    else await page.getByRole('button', { name: 'Frame', exact: true }).click();
    await expect.poll(async () => {
      const after = await readFrame(page);
      return {
        projection: after.projection,
        back: after.back,
        targetX: after.targetX,
        selection: after.selection,
        selectedFit: after.visible.filter(({ x }) => x === 8 || (view !== 'Top' && x === 4)).every(({ fits }) => fits),
        tighter: after.scale < before.scale,
      };
    }).toEqual({
      projection: 'OrthographicCamera', back: before.back, targetX: view === 'Top' ? 8 : 6,
      selection: before.selection, selectedFit: true, tighter: true,
    });
  }
});

test('Frame preserves a custom orbit and fits all visible parts with only hidden selection', async ({ page }) => {
  await setup(page, [{ x: 4, z: -1 }, { x: 8, z: 2 }, { x: -9, z: -4, hidden: true, selected: true }]);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const original = await readFrame(page);
  const canvas = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(canvas.x + canvas.width * 0.25, canvas.y + canvas.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.42, canvas.y + canvas.height * 0.50, { steps: 8 });
  await page.mouse.up();

  // Capture the orbit immediately before the actual Frame command handles the click.
  await page.getByRole('button', { name: 'Frame', exact: true }).evaluate((button) => {
    button.addEventListener('click', () => {
      const win = window as FrameWindow;
      win.beforeFrameClick = win.readFrame!();
    }, { once: true, capture: true });
  });
  await page.getByRole('button', { name: 'Frame', exact: true }).click();
  const before = await page.evaluate(() => (window as FrameWindow).beforeFrameClick!);
  expect(before.back).not.toEqual(original.back);
  await expect.poll(async () => {
    const { projection, back, targetX, visible, selection } = await readFrame(page);
    return { projection, back, targetX, visible, selection };
  }, { timeout: 15_000 }).toEqual({
    projection: 'PerspectiveCamera', back: before.back, targetX: 6,
    visible: [{ x: 4, fits: true }, { x: 8, fits: true }], selection: before.selection,
  });
});

test('Frame leaves the camera unchanged when all geometry is hidden', async ({ page }) => {
  await setup(page, [{ x: 8, z: 2, hidden: true, selected: true }]);
  await viewButton(page, 'Side').click();
  const before = await renderedFrame(page);
  await page.getByRole('button', { name: 'Frame', exact: true }).click();
  expect(await renderedFrame(page)).toEqual(before);
});
