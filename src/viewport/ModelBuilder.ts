import * as THREE from 'three';
import { findFinish } from '@/domain/catalog';
import { createPartNode, GeometryCache, MaterialCache, type PartNode } from '@/domain/geometry';
import { computePartSpecs } from '@/domain/parts';
import type {
  ColorId,
  CustomPart,
  HardwareFinishId,
  MaterialId,
  Overrides,
  PartSpec,
  Transforms,
} from '@/domain/types';

export type SyncInput = {
  overrides: Overrides;
  customParts: readonly CustomPart[];
  transforms: Transforms;
  hiddenIds: readonly string[];
  defaultMaterialId: MaterialId;
  defaultColorId: ColorId;
  defaultHardwareFinishId: HardwareFinishId;
};

/**
 * Keeps the scene in step with the document.
 *
 * The prototype disposed and rebuilt every mesh and material on every change —
 * including every frame of a slider drag. Here, geometry is one shared unit
 * box and every part is positioned by transform, so a dimension change is a
 * scale write with no allocation. Nodes are only created or removed when a
 * part appears or disappears.
 */
export class ModelBuilder {
  private readonly geometries = new GeometryCache(THREE);
  private readonly materials = new MaterialCache(THREE);
  private readonly nodes = new Map<string, PartNode>();
  private specs: PartSpec[] = [];

  constructor(private readonly partsGroup: THREE.Group) {}

  /** The live part specs behind the current scene contents. */
  get partSpecs(): readonly PartSpec[] {
    return this.specs;
  }

  getRoot(partId: string): THREE.Object3D | undefined {
    return this.nodes.get(partId)?.root;
  }

  getHighlightTarget(partId: string): THREE.Mesh | undefined {
    return this.nodes.get(partId)?.highlightTarget;
  }

  get pickables(): THREE.Object3D[] {
    return [this.partsGroup];
  }

  /** Visible part ids, in tree order — used by marquee hit-testing. */
  visibleIds(): string[] {
    const out: string[] = [];
    for (const [id, node] of this.nodes) if (node.root.visible) out.push(id);
    return out;
  }

  sync(input: SyncInput): void {
    const {
      overrides,
      transforms,
      hiddenIds,
      defaultMaterialId,
      defaultColorId,
      defaultHardwareFinishId,
    } = input;
    this.specs = computePartSpecs(input.customParts);

    const hidden = new Set(hiddenIds);
    const seen = new Set<string>();

    for (const spec of this.specs) {
      seen.add(spec.id);
      let node = this.nodes.get(spec.id);
      const hardwareDefault = findFinish(defaultHardwareFinishId);
      const baseMaterial = spec.category === 'hardware' ? hardwareDefault.materialId : defaultMaterialId;
      const baseColor = spec.category === 'hardware' ? hardwareDefault.colorId : defaultColorId;
      const material = this.materials.body(
        overrides[spec.id]?.material ?? baseMaterial,
        overrides[spec.id]?.color ?? baseColor,
      );

      if (node && node.root.userData.partShape !== spec.shape) {
        this.removeNode(spec.id, node);
        node = undefined;
      }
      if (!node) {
        node = createPartNode(THREE, this.geometries, this.materials, spec, material);
        node.root.userData.partShape = spec.shape;
        this.partsGroup.add(node.root);
        this.nodes.set(spec.id, node);
      } else {
        node.update(spec);
        node.setMaterial(material);
      }

      this.applyPlacement(node, spec, transforms);
      node.root.visible = !hidden.has(spec.id);
    }

    for (const [id, node] of this.nodes) {
      if (!seen.has(id)) this.removeNode(id, node);
    }
  }

  /**
   * A manual transform replaces the placement outright. Size lives on the
   * mesh beneath the root, so a gizmo scale never clobbers a dimension.
   */
  private applyPlacement(node: PartNode, spec: PartSpec, transforms: Transforms): void {
    const t = transforms[spec.id];
    if (!t) return;
    node.root.position.fromArray(t.position);
    node.root.quaternion.fromArray(t.quaternion);
    node.root.scale.fromArray(t.scale);
  }

  private removeNode(id: string, node: PartNode): void {
    node.root.removeFromParent();
    node.dispose?.(); // Release any private geometry without touching the shared cache.
    this.nodes.delete(id);
  }

  dispose(): void {
    for (const [id, node] of this.nodes) this.removeNode(id, node);
    this.geometries.dispose();
    this.materials.dispose();
  }
}
