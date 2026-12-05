import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { glassFrontPieces } from './bodbyn';
import { findFinish, PANEL_PRESETS } from './catalog';
import { createPartNode, GeometryCache, MaterialCache } from './geometry';
import { isFramedFrontShape } from './glassDoor';
import { createDefaultDocument } from '../store/documentStore';
import { normalize } from '../store/persistence';

describe('BODBYN 30×100 cm eight-pane front', () => {
  it('keeps the metric size and creates one vertical and three horizontal bars', () => {
    const preset = PANEL_PRESETS.find((item) => item.id === 'bodbyn-glass-300-1000')!;
    expect([preset.w, preset.h, preset.d]).toEqual([297, 997, 19]);
    expect(isFramedFrontShape(preset.shape)).toBe(true);
    const pieces = glassFrontPieces(preset.shape, preset.w, preset.h, preset.d);
    const pane = pieces.find((piece) => piece.role === 'glass')!;
    const bars = pieces.filter((piece) => piece.role === 'muntin');
    expect(bars.filter((bar) => bar.size.y === pane.size.y)).toHaveLength(1);
    const crossbars = bars.filter((bar) => bar.size.x === pane.size.x);
    expect(crossbars).toHaveLength(3);
    expect(crossbars.map((bar) => bar.position.y)).toEqual([-0.28 * pane.size.y, 0, 0.28 * pane.size.y]);
    expect(glassFrontPieces('bodbyn-muntin-glass', 400, 400, 19)
      .filter((piece) => piece.role === 'muntin')).toHaveLength(2);
  });

  it('uses White for the frame and muntins without tinting or obscuring the pane', () => {
    const preset = PANEL_PRESETS.find((item) => item.id === 'bodbyn-glass-300-1000')!;
    const finish = findFinish(preset.finishId);
    expect(finish.id).toBe('white');
    const geometry = new GeometryCache(THREE);
    const materials = new MaterialCache(THREE);
    const white = materials.body(finish.materialId, finish.colorId);
    const front = createPartNode(THREE, geometry, materials, {
      id: 'glass-front',
      label: preset.label,
      shape: preset.shape,
      category: preset.category,
      size: { x: preset.w, y: preset.h, z: preset.d },
    }, white);
    const visibleMeshes = front.root.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh && child.visible,
    );
    expect(visibleMeshes.filter((mesh) => mesh.material === white)).toHaveLength(8);
    const pane = materials.glass();
    expect(visibleMeshes.filter((mesh) => mesh.material === pane)).toHaveLength(1);
    expect(pane.transparent).toBe(true);
    expect(pane.opacity).toBeGreaterThan(0);
    expect(pane.opacity).toBeLessThan(1);

    front.setMaterial(materials.body('ash', 'dark-gray'));
    expect(visibleMeshes.filter((mesh) => mesh.material === pane)).toHaveLength(1);
    geometry.dispose();
    materials.dispose();
  });

  it('keeps the new profile when loading saves and upgrades the existing 30×100 preset', () => {
    const base = createDefaultDocument();
    const parts = ['bodbyn-muntin-glass', 'bodbyn-eight-pane-glass'].map((shape, index) => ({
      id: `door-${index}`, label: 'BODBYN glass door', shape,
      category: 'front', presetId: 'bodbyn-glass-300-1000', w: 297, h: 997, d: 19,
    }));
    expect(normalize({ ...base, customParts: parts }).customParts.map((part) => part.shape))
      .toEqual(['bodbyn-eight-pane-glass', 'bodbyn-eight-pane-glass']);
  });
});
