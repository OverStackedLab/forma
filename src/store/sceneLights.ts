import {
  MAX_SCENE_LIGHTS,
  normalizeSceneLights,
} from '@/domain/sceneLights';
import type { SceneLight } from '@/domain/types';
import { useDocumentStore } from './documentStore';
import { commit } from './history';
import { useUiStore } from './uiStore';

export function addSceneLight(position: SceneLight['position']): void {
  const state = useDocumentStore.getState();
  const ui = useUiStore.getState();
  if (state.lights.length >= MAX_SCENE_LIGHTS) {
    ui.showToast(`A scene can have up to ${MAX_SCENE_LIGHTS} lights`);
    return;
  }
  const [light] = normalizeSceneLights([{
    id: crypto.randomUUID(),
    position,
    intensity: 60,
    color: '#ffffff',
    enabled: true,
  }]);
  if (!light) return;
  commit(() => useDocumentStore.setState((s) => ({ lights: [...s.lights, light] })));
  ui.selectLight(light.id);
  ui.setGizmoMode('translate');
}

export function editSceneLight(id: string, change: Partial<Omit<SceneLight, 'id'>>): void {
  const light = useDocumentStore.getState().lights.find((item) => item.id === id);
  if (!light) return;
  const [next] = normalizeSceneLights([{ ...light, ...change }]);
  if (!next) return;
  commit(() => useDocumentStore.setState((s) => ({
    lights: s.lights.map((item) => item.id === id ? next : item),
  })));
}

export function deleteSceneLight(id: string): void {
  commit(() => useDocumentStore.setState((s) => ({
    lights: s.lights.filter((item) => item.id !== id),
  })));
  const ui = useUiStore.getState();
  if (ui.selectedLightId === id) ui.clearSelection();
}
