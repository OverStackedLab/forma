import { expect, test, type Page } from '@playwright/test';
import type { SceneManager } from '../src/viewport/SceneManager';

type CameraProbe = {
  targetX: number;
  perspective: boolean;
  visible: { x: number; inFrame: boolean }[];
};

type ProbeWindow = Window & { readFraming?: () => CameraProbe };

const counters = {
  preset: 'countertop-jarstorp-white-1860',
  uiModule: '/src/store/uiStore.ts',
  documentModule: '/src/store/documentStore.ts',
  actionModule: '/src/store/actions.ts',
  sceneModule: '/src/viewport/SceneManager.ts',
  boundsModule: '/src/viewport/bounds.ts',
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
    const { SceneManager } = await import(counters.sceneModule);
    const { worldBoundsExcludingHalos } = await import(counters.boundsModule);
    const usePerspective = SceneManager.prototype.usePerspective;
    // Observe the live camera activated by the real UI, not the color or size
    // of a rendered silhouette (which can vary by GPU and animation timing).
    SceneManager.prototype.usePerspective = function (this: SceneManager) {
      usePerspective.call(this);
      (window as ProbeWindow).readFraming = () => {
        const camera = this.camera;
        const visible = this.partsGroup.children.filter((part) => part.visible).map((part) => {
          const box = worldBoundsExcludingHalos(part);
          const corner = this.controls.target.clone();
          let inFrame = Boolean(box);
          if (box) {
            for (const x of [box.min.x, box.max.x]) {
              for (const y of [box.min.y, box.max.y]) {
                for (const z of [box.min.z, box.max.z]) {
                  corner.set(x, y, z).project(camera);
                  inFrame &&= Math.abs(corner.x) < 1 && Math.abs(corner.y) < 1 && Math.abs(corner.z) < 1;
                }
              }
            }
          }
          return { x: Math.round(part.position.x), inFrame };
        });
        return {
          perspective: camera.type === 'PerspectiveCamera',
          targetX: Math.round(this.controls.target.x * 100) / 100,
          visible,
        };
      };
    };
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

function readFraming(page: Page) {
  return page.evaluate(() => (window as ProbeWindow).readFraming?.());
}

test('Top to 3D fits distant visible parts and ignores a hidden outlier', async ({ page }) => {
  await prepareScene(page, [{ x: 4 }, { x: 8 }, { x: -9, hidden: true }]);
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await page.getByRole('button', { name: '3D', exact: true }).click();

  await expect.poll(() => readFraming(page), { timeout: 15_000 }).toEqual({
    perspective: true,
    targetX: 6,
    visible: [{ x: 4, inFrame: true }, { x: 8, inFrame: true }],
  });
});

test('Top to 3D keeps the selected off-origin part visible and selected', async ({ page }) => {
  await prepareScene(page, [{ x: 4 }, { x: 8, selected: true }]);
  const position = page.getByRole('spinbutton', { name: 'X Position in centimetres' });
  await expect(position).toHaveValue('800');
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await page.getByRole('button', { name: '3D', exact: true }).click();

  await expect.poll(async () => {
    const view = await readFraming(page);
    return {
      perspective: view?.perspective,
      targetX: view?.targetX,
      selectedInFrame: view?.visible.find((part) => part.x === 8)?.inFrame,
    };
  }, { timeout: 15_000 }).toEqual({ perspective: true, targetX: 8, selectedInFrame: true });
  await expect(position).toHaveValue('800');
});
