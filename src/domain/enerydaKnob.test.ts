import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findPanelPreset, PANEL_PRESETS } from './catalog';
import { createPartNode, GeometryCache, MaterialCache } from './geometry';

function maxRadius(geometry: THREE.BufferGeometry, zMin: number, zMax: number): number {
  const position = geometry.getAttribute('position');
  let radius = 0;
  for (let index = 0; index < position.count; index += 1) {
    const z = position.getZ(index);
    if (z < zMin || z > zMax) continue;
    radius = Math.max(radius, Math.hypot(position.getX(index), position.getY(index)));
  }
  return radius;
}

describe('ENERYDA knob', () => {
  it('is the hardware-library knob, and BAGGANÄS is only for saved designs', () => {
    const listed = PANEL_PRESETS.find((preset) => preset.id === 'eneryda-knob');
    expect(listed).toMatchObject({
      label: 'ENERYDA knob black 27 mm',
      w: 27,
      h: 27,
      d: 24,
      shape: 'eneryda-knob',
      category: 'hardware',
      finishId: 'matte-black',
    });
    expect(PANEL_PRESETS.some((preset) => preset.id === 'bagganas')).toBe(false);
    expect(findPanelPreset('bagganas')).toMatchObject({
      shape: 'bagganas',
      w: 21,
      h: 21,
      d: 24,
    });
  });

  it('draws a 27 mm by 24 mm mushroom, separate from the bow pull and BAGGANÄS', () => {
    const geometries = new GeometryCache(THREE);
    const materials = new MaterialCache(THREE);
    const knob = geometries.forShape('eneryda-knob');
    knob.computeBoundingBox();
    const box = knob.boundingBox;
    expect(box).toBeTruthy();
    if (!box) return;
    expect(box.max.x - box.min.x).toBeCloseTo(1, 2);
    expect(box.max.y - box.min.y).toBeCloseTo(1, 2);
    expect(box.max.z - box.min.z).toBeCloseTo(1, 2);
    expect(maxRadius(knob, 0.2, 0.36)).toBeGreaterThan(0.48);
    expect(maxRadius(knob, -0.2, -0.1)).toBeLessThan(0.25);
    const foot = maxRadius(knob, -0.42, -0.32);
    expect(foot).toBeGreaterThan(0.28);
    expect(foot).toBeLessThan(0.4);
    expect(maxRadius(geometries.forShape('bagganas'), -0.45, -0.3)).toBeLessThan(0.15);
    expect(geometries.forShape('eneryda')).not.toBe(knob);

    const node = createPartNode(THREE, geometries, materials, {
      id: 'knob',
      label: 'ENERYDA knob black 27 mm',
      shape: 'eneryda-knob',
      category: 'hardware',
      size: { x: 27, y: 27, z: 24 },
    }, materials.body('metal', 'matte-black'));
    const mesh = node.root.children[0];
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    if (!(mesh instanceof THREE.Mesh)) return;
    expect(mesh.scale.x).toBeCloseTo(0.027);
    expect(mesh.scale.y).toBeCloseTo(0.027);
    expect(mesh.scale.z).toBeCloseTo(0.024);
    geometries.dispose();
    materials.dispose();
  });
});
