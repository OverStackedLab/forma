import * as THREE from 'three';
import { expect, it } from 'vitest';
import { CAMERA_PRESETS, CameraController } from './CameraController';
import type { ModelBuilder } from './ModelBuilder';
import type { SceneManager } from './SceneManager';

it.each([false, true])('3D uses the default camera with no visible parts (hidden part: %s)', (hidden) => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(8, 6, 2);
  const controls = { target: new THREE.Vector3(8, 0, 0), addEventListener() {} };
  const scene = { camera, controls, usePerspective() {} };
  const root = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  root.position.x = 8;
  root.visible = false;
  const builder = {
    visibleIds: () => [],
    getRoot: () => hidden ? root : undefined,
  };
  const controller = new CameraController(scene as unknown as SceneManager, builder as unknown as ModelBuilder);

  controller.goTo('angle', hidden ? ['part'] : []);
  for (let i = 0; i < 180; i++) controller.update();

  expect(camera.position.toArray()).toEqual(CAMERA_PRESETS.angle.pos);
  expect(controls.target.toArray()).toEqual(CAMERA_PRESETS.angle.target);
});

it('3D recenters the visible selection without tightening the previous zoom', () => {
  const ortho = new THREE.OrthographicCamera(-10, 10, 5, -5);
  ortho.position.set(0, 8, 0);
  const perspective = new THREE.PerspectiveCamera(45, 1.5);
  const controls = { target: new THREE.Vector3(), maxDistance: 30, addEventListener() {} };
  let active: THREE.Camera = ortho;
  const scene = {
    get camera() { return active; },
    controls,
    usePerspective() {
      perspective.position.copy(active.position);
      active = perspective;
    },
    viewportScale: { minDistance: 1.2, maxDistance: 30, cameraFar: 80 },
  };
  const selected = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  selected.position.set(8, 0, 0);
  const other = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  other.position.set(-5, 0, 0);
  const builder = {
    visibleIds: () => ['part', 'other'],
    getRoot: (id: string) => id === 'part' ? selected : other,
  };
  const controller = new CameraController(scene as unknown as SceneManager, builder as unknown as ModelBuilder);

  controller.goTo('angle', ['part']);
  for (let i = 0; i < 180; i++) controller.update();

  expect(controls.target.toArray()).toEqual([8, 0, 0]);
  expect(perspective.position.distanceTo(controls.target)).toBeCloseTo(5 / Math.tan(Math.PI / 8), 5);
});
