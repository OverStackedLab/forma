import * as THREE from 'three';
import type { SceneLight } from '@/domain/types';
import type { ViewMode } from '@/store/uiStore';
import type { SceneManager } from './SceneManager';

type LightNode = {
  root: THREE.Group;
  marker: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  light: THREE.PointLight;
};

/** Scene lights live outside the part tree: they cannot affect bounds or BOM. */
export class SceneLights {
  private readonly group = new THREE.Group();
  private readonly markers = new Map<string, LightNode>();
  private readonly geometry = new THREE.SphereGeometry(0.075, 12, 8);
  private readonly ordinary = new THREE.MeshBasicMaterial({ color: '#bc7212', wireframe: true });
  private readonly selected = new THREE.MeshBasicMaterial({ color: '#067cbe', wireframe: true });
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  constructor(private readonly scene: SceneManager) {
    this.group.name = 'Forma scene lights';
    scene.scene.add(this.group);
  }

  root(id: string): THREE.Object3D | undefined {
    return this.markers.get(id)?.root;
  }

  sync(lights: readonly SceneLight[], mode: ViewMode, selected: string | null): void {
    const ids = new Set(lights.map((light) => light.id));
    for (const [id, node] of this.markers) {
      if (ids.has(id)) continue;
      node.root.removeFromParent();
      node.light.dispose();
      this.markers.delete(id);
    }

    for (const light of lights) {
      let node = this.markers.get(light.id);
      if (!node) {
        const root = new THREE.Group();
        const point = new THREE.PointLight();
        const marker = new THREE.Mesh(this.geometry, this.ordinary);
        marker.userData.sceneLightId = light.id;
        root.add(point, marker);
        this.group.add(root);
        node = { root, marker, light: point };
        this.markers.set(light.id, node);
      }
      node.root.position.fromArray(light.position);
      node.marker.material = light.id === selected ? this.selected : this.ordinary;
      node.marker.visible = mode === 'model';
      node.light.visible = mode === 'render' && light.enabled && light.intensity > 0;
      node.light.intensity = light.intensity;
      node.light.color.set(light.color);
    }
  }

  pick(e: { clientX: number; clientY: number }): string | undefined {
    const { renderer, camera } = this.scene;
    const rect = renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, camera);
    const markers = [...this.markers.values()].map((node) => node.marker).filter((marker) => marker.visible);
    return this.raycaster.intersectObjects(markers, false)[0]?.object.userData.sceneLightId as string | undefined;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const node of this.markers.values()) node.light.dispose();
    this.geometry.dispose();
    this.ordinary.dispose();
    this.selected.dispose();
    this.markers.clear();
  }
}
