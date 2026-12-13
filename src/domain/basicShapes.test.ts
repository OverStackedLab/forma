import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BASIC_SHAPE_PRESETS } from './catalog';
import { createPartNode, GeometryCache, MaterialCache } from './geometry';
import { clampPipeWallMm } from './pipe';

describe('basic shape presets', () => {
  it('uses the requested metric defaults', () => {
    expect(BASIC_SHAPE_PRESETS).toMatchObject([
      { label: 'Panel', w: 600, h: 400, d: 18 },
      { label: 'Pipe', w: 32, h: 32, d: 300, wallMm: 2 },
      { label: 'Cube', w: 100, h: 100, d: 100 },
    ]);
  });

  it('draws an open pipe with visible rims, and updates its inner wall', () => {
    const geometry = new GeometryCache(THREE);
    const materials = new MaterialCache(THREE);
    const spec = {
      id: 'pipe', label: 'Pipe', shape: 'pipe', category: 'panel',
      size: { x: 32, y: 32, z: 300 }, wallMm: 2,
    } as const;
    const node = createPartNode(THREE, geometry, materials, spec, materials.body('metal', 'natural'));
    const mesh = node.highlightTarget;
    node.root.updateMatrixWorld(true);

    function ray(x: number, side: number) {
      return new THREE.Raycaster(new THREE.Vector3(x, 0, side), new THREE.Vector3(0, 0, -side))
        .intersectObject(mesh);
    }

    expect(ray(0, 1)).toHaveLength(0);
    expect(ray(0, -1)).toHaveLength(0);
    expect(ray(0.015, 1)[0]?.point.z).toBeCloseTo(0.15, 5);
    expect(ray(0.015, -1)[0]?.point.z).toBeCloseTo(-0.15, 5);
    expect(ray(0.013, 1)).toHaveLength(0);
    const fromInside = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(1, 0, 0));
    expect(fromInside.intersectObject(mesh)[0]?.point.x).toBeCloseTo(0.014, 5);

    node.update({ ...spec, wallMm: 4 });
    expect(ray(0.013, 1)[0]?.point.z).toBeCloseTo(0.15, 5);
    expect(fromInside.intersectObject(mesh)[0]?.point.x).toBeCloseTo(0.012, 5);
    node.dispose?.();
    geometry.dispose();
    materials.dispose();
  });

  it('never fills the bore when loading an invalid wall', () => {
    expect(clampPipeWallMm(32, Number.NaN)).toBe(2);
    expect(clampPipeWallMm(32, 99)).toBe(15.5);
    expect(clampPipeWallMm(3, -2)).toBe(0.5);
  });
});
