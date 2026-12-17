import * as THREE from 'three';
import { expect, it } from 'vitest';
import { GeometryCache } from './geometry';

it('has a 690 × 470 rim, 330 × 400 opening and 180 mm recess in its nominal pose', () => {
  const cache = new GeometryCache(THREE);
  const geometry = cache.forShape('vattudalen');
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  mesh.scale.set(690, 180, 470);
  mesh.updateMatrixWorld();
  const bounds = new THREE.Box3().setFromObject(mesh);
  expect(bounds.getSize(new THREE.Vector3()).toArray()).toEqual([690, 180, 470]);
  const vertices = geometry.getAttribute('position');
  const lip = new THREE.Box3();
  for (let i = 0; i < vertices.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(vertices, i).multiply(mesh.scale);
    if (p.y === 90 && p.x > -325 && p.x < 20 && Math.abs(p.z) <= 201) lip.expandByPoint(p);
  }
  expect(lip.max.x - lip.min.x).toBeCloseTo(330);
  expect(lip.max.z - lip.min.z).toBeCloseTo(400);
  const heightAt = (x: number, z: number) =>
    new THREE.Raycaster(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0))
      .intersectObject(mesh)[0]?.point.y;
  expect(heightAt(-154, 60)).toBeLessThan(-80);
  expect(heightAt(178, 25)).toBeCloseTo(87);
  expect(heightAt(178, 0)).toBeCloseTo(89);
  mesh.material.dispose();
  cache.dispose();
});
