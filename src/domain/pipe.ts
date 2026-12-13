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
