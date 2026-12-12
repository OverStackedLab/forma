import type { GizmoMode } from '@/store/uiStore';

/** Keep keyboard mappings and the toolbar labels in sync. */
export const TRANSFORM_TOOLS = [
  { mode: 'select', icon: 'select', label: 'Select', key: 'Q' },
  { mode: 'pan', icon: 'pan', label: 'Pan', key: 'H' },
  { mode: 'translate', icon: 'move', label: 'Move', key: 'W' },
  { mode: 'rotate', icon: 'rotate', label: 'Rotate', key: 'E' },
  { mode: 'scale', icon: 'scale', label: 'Scale', key: 'R' },
] as const satisfies readonly { mode: GizmoMode; icon: string; label: string; key: string }[];

export function transformModeForKey(key: string): GizmoMode | undefined {
  return TRANSFORM_TOOLS.find((tool) => tool.key === key.toUpperCase())?.mode;
}
