import type { GizmoMode } from '@/store/uiStore';

/** Toolbar and keyboard share one list so the visible shortcuts cannot drift. */
export const TRANSFORM_TOOLS = [
  { mode: 'select', icon: 'select', label: 'Select', key: 'Q' },
  { mode: 'translate', icon: 'move', label: 'Move', key: 'W' },
  { mode: 'rotate', icon: 'rotate', label: 'Rotate', key: 'E' },
  { mode: 'scale', icon: 'scale', label: 'Scale', key: 'R' },
  { mode: 'pan', icon: 'pan', label: 'Pan', key: 'H' },
] as const satisfies readonly { mode: GizmoMode; icon: string; label: string; key: string }[];

export function transformModeForKey(key: string): GizmoMode | undefined {
  return TRANSFORM_TOOLS.find((tool) => tool.key === key.toUpperCase())?.mode;
}
