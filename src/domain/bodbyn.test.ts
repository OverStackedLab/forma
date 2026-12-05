import { describe, expect, it } from 'vitest';
import { glassFrontPieces } from './bodbyn';
import { PANEL_PRESETS } from './catalog';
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
