export const DEFAULT_PIPE_WALL_MM = 2;
export const MIN_PIPE_WALL_MM = 0.5;

/** Keep at least a 1 mm opening, including at the minimum part diameter. */
export function maxPipeWallMm(diameterMm: number): number {
  return diameterMm / 2 - 0.5;
}

export function clampPipeWallMm(diameterMm: number, wallMm: unknown): number {
  const wall = typeof wallMm === 'number' && Number.isFinite(wallMm)
    ? wallMm
    : DEFAULT_PIPE_WALL_MM;
  return Math.min(maxPipeWallMm(diameterMm), Math.max(MIN_PIPE_WALL_MM, wall));
}

/** The gizmo reports scale in the part's local axes, including after pivot decomposition. */
export function pipeRadialScale(startX: number, startY: number, x: number, y: number): number | undefined {
  const changeX = Math.abs(Math.abs(x) / startX - 1);
  const changeY = Math.abs(Math.abs(y) / startY - 1);
  // An axial gesture must leave even an older elliptical cross-section alone.
  if (Math.max(changeX, changeY) < 1e-8) return undefined;
  return Math.abs(changeX >= changeY ? x : y);
}
