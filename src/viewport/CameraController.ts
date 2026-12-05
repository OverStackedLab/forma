import * as THREE from 'three';
import { combinedWorldBounds } from './bounds';
import type { ModelBuilder } from './ModelBuilder';
import {
  ORTHO_VIEWS,
  orthoCameraOffset,
  orthoFrustumHeight,
  type OrthoView,
} from './orthoView';
import type { SceneManager } from './SceneManager';

export type CameraPreset = OrthoView | 'angle';

export const CAMERA_PRESETS: Record<
  'angle',
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  angle: { pos: [2.5, 1.5, 2.7], target: [0, 0.4, 0] },
};

export function cameraPresetDistance(preset: 'angle'): number {
  const { pos, target } = CAMERA_PRESETS[preset];
  return Math.hypot(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]);
}

/** Empty-canvas stand-in so Front/Side/Top still have a sensible scale. */
const DEFAULT_ORTHO_SIZE = { x: 1.2, y: 1.2, z: 1.2 };
const DEFAULT_ORTHO_CENTRE = new THREE.Vector3(0, 0.6, 0);

/** Fraction of the remaining distance covered per frame. */
const EASE = 0.08;
const ARRIVAL_EPSILON = 0.002;
const ANGLE_PADDING = 1.15;
const ANGLE_DIRECTION = new THREE.Vector3(...CAMERA_PRESETS.angle.pos)
  .sub(new THREE.Vector3(...CAMERA_PRESETS.angle.target))
  .normalize();
const ANGLE_RIGHT = new THREE.Vector3(0, 1, 0).cross(ANGLE_DIRECTION).normalize();
const ANGLE_UP = ANGLE_DIRECTION.clone().cross(ANGLE_RIGHT);
const MIN_ORTHO_SPAN = 0.4;

/** A world AABB's half-span projected onto a unit axis. */
function halfSpan(half: THREE.Vector3, axis: THREE.Vector3): number {
  return half.x * Math.abs(axis.x) + half.y * Math.abs(axis.y) + half.z * Math.abs(axis.z);
}

function perspectiveFitDistance(
  camera: THREE.PerspectiveCamera,
  half: THREE.Vector3,
  back: THREE.Vector3,
  right: THREE.Vector3,
  up: THREE.Vector3,
  minDistance: number,
): number {
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
  const tanH = tanV * camera.aspect;
  const corner = new THREE.Vector3();
  let distance = minDistance;

  // Fit all eight corners, including on narrow viewports or at oblique angles.
  for (const x of [-half.x, half.x]) {
    for (const y of [-half.y, half.y]) {
      for (const z of [-half.z, half.z]) {
        corner.set(x, y, z);
        const fit = ANGLE_PADDING * Math.max(
          Math.abs(corner.dot(right)) / tanH,
          Math.abs(corner.dot(up)) / tanV,
        );
        distance = Math.max(distance, corner.dot(back) + Math.max(fit, camera.near));
      }
    }
  }
  return distance;
}

/** Eases the perspective camera between viewpoints rather than snapping. */
export class CameraController {
  private flight: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private expandedCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera | null = null;
  private readonly cancelFlight = () => {
    this.flight = null;
  };

  constructor(
    private readonly scene: SceneManager,
    private readonly builder: ModelBuilder,
  ) {
    // OrbitControls emits `start` for mouse, touch and wheel gestures. A user
    // gesture takes ownership immediately so an eased Frame flight cannot
    // keep pulling the camera back after the user scrolls to zoom.
    scene.controls.addEventListener('start', this.cancelFlight);
  }

  /** Called once per frame from the render loop. */
  update(): void {
    const f = this.flight;
    if (!f) return;
    this.scene.camera.position.lerp(f.pos, EASE);
    this.scene.controls.target.lerp(f.target, EASE);
    if (
      this.scene.camera.position.distanceTo(f.pos) < ARRIVAL_EPSILON &&
      this.scene.controls.target.distanceTo(f.target) < ARRIVAL_EPSILON
    ) {
      this.scene.camera.position.copy(f.pos);
      this.scene.controls.target.copy(f.target);
      this.flight = null;
    }
  }

  goTo(preset: CameraPreset, selectedIds: readonly string[] = []): void {
    if (preset === 'angle') {
      this.goToAngle(selectedIds);
      return;
    }
    this.goToOrtho(preset);
  }

  /** Fits every live part, falling back to the default view for an empty scene. */
  frameAll(): void {
    const ids = this.builder.partSpecs.map((part) => part.id);
    if (ids.length) this.frameSelection(ids);
    else this.goToDefaultAngle();
  }

  /**
   * Frames the current selection in the perspective ¾ view. Selection
   * halos are excluded — they are children scaled 1.045, so including them
   * inflated the box by 4.5%.
   */
  frameSelection(selectedIds: readonly string[]): void {
    this.restoreCameraEnvelope();
    const box = combinedWorldBounds(selectedIds.map((id) => this.builder.getRoot(id)));
    if (!box) {
      this.goToDefaultAngle();
      return;
    }

    this.scene.usePerspective();
    const centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.15);
    // Both bounds come from the orbit envelope, so the destination is always
    // one OrbitControls will accept. A fixed 0.9 floor sat below minDistance
    // (1.2), so framing a small part — a knob, most single panels — asked for
    // a distance the controls clamped away every frame while `update()` lerped
    // back toward it, and the flight never reached its arrival epsilon.
    const scale = this.scene.viewportScale;
    const distance = Math.min(Math.max(radius * 3.2, scale.frameMinDistance), scale.frameClamp);
    const direction = new THREE.Vector3(0.8, 0.55, 0.9).normalize();
    this.flyTo(centre.clone().add(direction.multiplyScalar(distance)), centre);
  }

  /** Explicit Frame/F: fit visible bounds without changing projection or angle. */
  frameCurrentView(selectedIds: readonly string[]): void {
    const { selection, box } = this.visibleBounds(selectedIds);
    const bounds = selection ?? box;
    if (!bounds) return;
    this.flight = null;
    this.scene.stopCameraDamping();

    const camera = this.scene.camera;
    const back = camera.position.clone().sub(this.scene.controls.target).normalize();
    const right = camera.up.clone().cross(back).normalize();
    const up = back.clone().cross(right);
    const centre = bounds.getCenter(new THREE.Vector3());
    const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);

    if (camera instanceof THREE.OrthographicCamera) {
      const aspect = Math.max(this.canvasAspect(), 0.01);
      const width = Math.max(2 * halfSpan(half, right), MIN_ORTHO_SPAN);
      const height = Math.max(2 * halfSpan(half, up), MIN_ORTHO_SPAN);
      const depth = halfSpan(half, back);
      const distance = Math.max(
        depth + camera.near + 0.15, camera.position.distanceTo(this.scene.controls.target),
      );
      this.fitCameraEnvelope(camera, distance, depth);
      this.scene.useOrthographic(
        centre.clone().addScaledVector(back, distance), centre, camera.up.clone(),
        ANGLE_PADDING * Math.max(height, width / aspect),
      );
      return;
    }

    const distance = perspectiveFitDistance(
      camera, half, back, right, up, this.scene.viewportScale.minDistance,
    );
    this.fitCameraEnvelope(camera, distance, halfSpan(half, back));
    this.flyTo(centre.clone().addScaledVector(back, distance), centre);
  }

  private visibleBounds(selectedIds: readonly string[]) {
    const ids = this.builder.visibleIds();
    const visible = new Set(ids);
    const selection = combinedWorldBounds(
      selectedIds.filter((id) => visible.has(id)).map((id) => this.builder.getRoot(id)),
    );
    const box = selection ? null : combinedWorldBounds(ids.map((id) => this.builder.getRoot(id)));
    return { selection, box };
  }

  /**
   * Switches to the 3D preset around the visible selection, or fits the
   * visible scene when nothing is selected. This is separate from Frame/F.
   */
  private goToAngle(selectedIds: readonly string[]): void {
    const { selection, box: visibleScene } = this.visibleBounds(selectedIds);
    const box = selection ?? visibleScene;
    if (!box) {
      this.goToDefaultAngle();
      return;
    }

    const previous = this.scene.camera;
    const previousSpan = previous instanceof THREE.OrthographicCamera
      ? (previous.top - previous.bottom) / previous.zoom
      : null;
    const previousDistance = previous.position.distanceTo(this.scene.controls.target);
    this.scene.usePerspective();
    // usePerspective activates the perspective camera before computing its frustum.
    const camera = this.scene.camera as THREE.PerspectiveCamera;
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
    const centre = box.getCenter(new THREE.Vector3());
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    let distance = perspectiveFitDistance(
      camera, half, ANGLE_DIRECTION, ANGLE_RIGHT, ANGLE_UP, this.scene.viewportScale.minDistance,
    );
    if (selection) {
      // Preserve the current scale unless the new angle needs more room.
      const equivalentDistance = previousSpan === null ? previousDistance : previousSpan / (2 * tanV);
      distance = Math.max(distance, equivalentDistance);
    }
    this.fitCameraEnvelope(camera, distance, half.length());
    this.flyTo(centre.clone().addScaledVector(ANGLE_DIRECTION, distance), centre);
  }

  private fitCameraEnvelope(
    camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    distance: number,
    depth: number,
  ): void {
    if (this.expandedCamera && this.expandedCamera !== camera) this.restoreCameraEnvelope();
    const { maxDistance, cameraFar } = this.scene.viewportScale;
    const far = Math.max(cameraFar, distance + depth + camera.near);
    this.scene.controls.maxDistance = Math.max(maxDistance, distance);
    if (camera.far !== far) {
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    this.expandedCamera = distance > maxDistance || far > cameraFar ? camera : null;
  }

  private restoreCameraEnvelope(): void {
    const camera = this.expandedCamera;
    if (!camera) return;
    const { maxDistance, cameraFar } = this.scene.viewportScale;
    this.scene.controls.maxDistance = maxDistance;
    camera.far = cameraFar;
    camera.updateProjectionMatrix();
    this.expandedCamera = null;
  }

  private goToDefaultAngle(): void {
    this.restoreCameraEnvelope();
    this.scene.usePerspective();
    const p = CAMERA_PRESETS.angle;
    this.flyTo(new THREE.Vector3(...p.pos), new THREE.Vector3(...p.target));
  }

  private goToOrtho(view: OrthoView): void {
    this.restoreCameraEnvelope();
    this.flight = null;
    const ids = this.builder.partSpecs.map((part) => part.id);
    const box = combinedWorldBounds(ids.map((id) => this.builder.getRoot(id)));
    const size = box?.getSize(new THREE.Vector3()) ?? new THREE.Vector3(
      DEFAULT_ORTHO_SIZE.x,
      DEFAULT_ORTHO_SIZE.y,
      DEFAULT_ORTHO_SIZE.z,
    );
    const centre = box?.getCenter(new THREE.Vector3()) ?? DEFAULT_ORTHO_CENTRE.clone();
    const frustumHeight = orthoFrustumHeight(
      view,
      { x: size.x, y: size.y, z: size.z },
      this.canvasAspect(),
    );
    const offset = orthoCameraOffset(view, { x: size.x, y: size.y, z: size.z });
    const position = centre.clone().add(new THREE.Vector3(...offset));
    const up = new THREE.Vector3(...ORTHO_VIEWS[view].up);
    this.scene.useOrthographic(position, centre, up, frustumHeight);
  }

  private canvasAspect(): number {
    const canvas = this.scene.renderer.domElement;
    return canvas.clientWidth / canvas.clientHeight || 1;
  }

  private flyTo(pos: THREE.Vector3, target: THREE.Vector3): void {
    this.flight = { pos, target };
  }

  dispose(): void {
    this.scene.controls.removeEventListener('start', this.cancelFlight);
    this.flight = null;
  }
}
