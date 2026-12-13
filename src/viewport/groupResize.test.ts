import * as THREE from 'three';
import { expect, it } from 'vitest';
import { combinedWorldBounds } from './bounds';
import { computeGroupResizeTransforms } from './groupResize';
import type { ModelBuilder } from './ModelBuilder';

it('couples local pipe radii in a mixed group without constraining the other member', () => {
  const pipe = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.3));
  pipe.userData.partShape = 'pipe';
  pipe.rotation.z = Math.PI / 6;
  const cube = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
  cube.position.x = 0.5;
  const members = new Map([['pipe', pipe], ['cube', cube]]);
  const builder = { getRoot: (id: string) => members.get(id) } as ModelBuilder;
  const width = combinedWorldBounds([pipe, cube])!.getSize(new THREE.Vector3()).x;
  const result = computeGroupResizeTransforms(builder, ['pipe', 'cube'], 'x', 2 * width * 1000)!;
  const [x, y, z] = result.pipe!.scale;
  expect(x).toBeGreaterThan(1);
  expect(y).toBeCloseTo(x);
  expect(z).toBeCloseTo(1);
  expect(result.cube!.scale).toEqual([2, 1, 1]);
});
