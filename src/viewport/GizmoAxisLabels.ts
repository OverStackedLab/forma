import { Mesh, Vector2, Vector3, type Camera } from 'three';
import { TransformControlsGizmo, type TransformControls } from 'three/addons/controls/TransformControls.js';

const AXES = [
  { name: 'X', color: '#ff7777' },
  { name: 'Y', color: '#83e481' },
  { name: 'Z', color: '#8eaeff' },
] as const;
const MODES = ['translate', 'rotate', 'scale'] as const;
const LABEL_GAP = 11;

type AxisLabel = { element: HTMLSpanElement; mesh: Mesh; point: Vector3; alternate?: Vector3 };

/**
 * Project the gizmo's own drawn handles into a pointer-transparent DOM overlay.
 * Labels stay camera-facing at a fixed CSS size and leave WebGL picking alone.
 */
export class GizmoAxisLabels {
  private readonly root = document.createElement('div');
  private readonly labels = new Map<(typeof MODES)[number], AxisLabel[]>();
  private readonly pivot = new Vector3();
  private readonly projected = new Vector3();
  private readonly alternate = new Vector2();
  private readonly size = new Vector2();
  private readonly occupied = AXES.map(() => new Vector2());

  constructor(private readonly controls: TransformControls) {
    this.root.className = 'pointer-events-none absolute inset-0 z-[2]';
    this.root.setAttribute('aria-hidden', 'true');
    controls.domElement?.parentElement?.appendChild(this.root);

    const helper = controls.getHelper().children.find((child) => child instanceof TransformControlsGizmo);
    if (!helper) return;

    // The three.js helper bakes each colored handle into geometry and updates
    // its own visibility, size and world matrix. Cache the drawing meshes (not
    // the invisible pickers) so the overlay follows those same decisions.
    const elements = AXES.map(({ name, color }) => {
      const element = document.createElement('span');
      element.dataset.gizmoAxis = name;
      element.className = 'absolute left-0 top-0 rounded border border-white/30 bg-canvas/90 font-mono text-xs font-bold leading-none';
      element.style.color = color;
      element.style.width = '18px';
      element.style.height = '18px';
      element.style.textAlign = 'center';
      element.style.lineHeight = '16px';
      element.textContent = name;
      element.hidden = true;
      this.root.appendChild(element);
      return element;
    });
    for (const mode of MODES) {
      const labels: AxisLabel[] = [];
      for (const [index, { name }] of AXES.entries()) {
        const handles = helper.gizmo[mode].children.filter(
          (child): child is Mesh => child.name === name && child instanceof Mesh,
        );
        let mesh: Mesh | undefined;
        let tip = -Infinity;
        for (const handle of handles) {
          handle.geometry.computeBoundingBox();
          const bounds = handle.geometry.boundingBox!;
          const end = bounds.max.getComponent(index);
          if (end > tip) {
            mesh = handle;
            tip = end;
          }
        }
        if (!mesh) continue;
        const point = new Vector3().setComponent(index, tip);
        // For rotation, place beside a tip of the colored half-ring. Sample
        // both ends (slightly inward) to avoid labels overlapping at crossings.
        const arcPoint = (angle: number) => {
          const a = 0.5 * Math.cos(angle);
          const b = 0.5 * Math.sin(angle);
          return index === 0 ? new Vector3(0, a, b) :
            index === 1 ? new Vector3(a, 0, b) : new Vector3(b, a, 0);
        };
        labels.push({
          mesh,
          element: elements[index]!,
          point: mode === 'rotate' ? arcPoint(index === 1 ? Math.PI - 0.3 : 0.3) : point,
          alternate: mode === 'rotate' ? arcPoint(index === 1 ? 0.3 : Math.PI - 0.3) : undefined,
        });
      }
      this.labels.set(mode, labels);
    }
  }

  update(camera: Camera, size: Vector2): void {
    const helper = this.controls.getHelper();
    const labels = this.labels.get(this.controls.mode);
    if (!helper.visible || !labels?.length) {
      this.root.hidden = true;
      return;
    }
    this.root.hidden = false;
    this.size.copy(size).multiplyScalar(0.5);
    let count = 0;
    for (const { mesh, element, point, alternate } of labels) {
      if (!mesh.visible) {
        element.hidden = true;
        continue;
      }
      this.pivot.setFromMatrixPosition(mesh.matrixWorld).project(camera);
      const chosen = this.occupied[count]!;
      const primaryVisible = this.project(mesh, point, camera, chosen);
      const alternateVisible = alternate && this.project(mesh, alternate, camera, this.alternate);
      if (!primaryVisible && !alternateVisible) {
        element.hidden = true;
        continue;
      }
      if (!primaryVisible) chosen.copy(this.alternate);
      else if (alternateVisible) {
        const clearance = (pos: Vector2) => {
          let distance = Infinity;
          for (let i = 0; i < count; i += 1) {
            distance = Math.min(distance, this.occupied[i]!.distanceToSquared(pos));
          }
          return distance;
        };
        const distance = clearance(chosen);
        if (distance < 22 ** 2 && clearance(this.alternate) > distance) chosen.copy(this.alternate);
      }
      count += 1;
      element.hidden = false;
      const transform = `translate(${Math.round(chosen.x - 9)}px, ${Math.round(chosen.y - 9)}px)`;
      if (element.style.transform !== transform) element.style.transform = transform;
    }
  }

  private project(mesh: Mesh, point: Vector3, camera: Camera, out: Vector2): boolean {
    this.projected.copy(point).applyMatrix4(mesh.matrixWorld).project(camera);
    if (Math.abs(this.projected.z) > 1 || Math.abs(this.projected.x) > 1 || Math.abs(this.projected.y) > 1) {
      return false;
    }
    const dx = (this.projected.x - this.pivot.x) * this.size.x;
    const dy = (this.pivot.y - this.projected.y) * this.size.y;
    const distance = Math.hypot(dx, dy);
    const gap = distance > 1 ? LABEL_GAP / distance : 0;
    out.set(
      (this.projected.x + 1) * this.size.x + dx * gap,
      (1 - this.projected.y) * this.size.y + dy * gap,
    );
    return Number.isFinite(out.x + out.y);
  }

  dispose(): void {
    this.root.remove();
  }
}
