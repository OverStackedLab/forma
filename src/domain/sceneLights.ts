import type { SceneLight } from './types';

export const MAX_SCENE_LIGHTS = 16;
export const MAX_LIGHT_INTENSITY = 500;

export function normalizeLightPosition(position: unknown): SceneLight['position'] | null {
  if (!Array.isArray(position) || position.length !== 3 ||
      !position.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  return position.map((v) => Math.max(-10, Math.min(10, v))) as SceneLight['position'];
}

/** Validate the additive scene-light field in existing and hand-edited files. */
export function normalizeSceneLights(value: unknown): SceneLight[] {
  if (!Array.isArray(value)) return [];
  const lights: SceneLight[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (lights.length >= MAX_SCENE_LIGHTS) break;
    if (!item || typeof item !== 'object') continue;
    const { id, position, intensity, color, enabled } = item;
    const normalizedPosition = normalizeLightPosition(position);
    if (typeof id !== 'string' || !id || ids.has(id) || !normalizedPosition ||
      typeof intensity !== 'number' || !Number.isFinite(intensity) ||
      typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color) ||
      typeof enabled !== 'boolean') continue;
    ids.add(id);
    lights.push({
      id,
      position: normalizedPosition,
      intensity: Math.max(0, Math.min(intensity, MAX_LIGHT_INTENSITY)),
      color: color.toLowerCase(),
      enabled,
    });
  }
  return lights;
}
