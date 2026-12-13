import { describe, expect, it } from 'vitest';
import { pipeRadialScale } from './pipe';

describe('local pipe scale', () => {
  it('uses the changed radius for expansion and contraction on either handle', () => {
    expect(pipeRadialScale(2, 2, 1, 2)).toBe(1);
    expect(pipeRadialScale(2, 2, 2, -3)).toBe(3);
    expect(pipeRadialScale(2, 2, 4, 4)).toBe(4);
  });

  it('leaves a legacy oval alone on axial edits, then adopts the edited diameter', () => {
    expect(pipeRadialScale(2, 1, 2, 1 + 1e-12)).toBeUndefined();
    expect(pipeRadialScale(2, 1, 2, 1.5)).toBe(1.5);
  });
});
