import * as THREE from 'three';
import {
  constrainMeasurePoint,
  MEASURE_SNAP_MM,
  snapMeasurePoint,
  viewLockAxisFromLook,
} from '@/domain/measure';
import type { Marquee, MeasurePoint } from '@/store/uiStore';
import type { FaceSnapAxis } from './faceSnap';
import { visibleMeasureFeatures } from './measureSnap';
import type { ModelBuilder } from './ModelBuilder';
import type { SceneManager } from './SceneManager';

/** Pointer travel, in px, before a shift-drag becomes a marquee. */
const MARQUEE_THRESHOLD = 5;
/** Pointer travel below which a pointerup still counts as a click. */
const CLICK_SLOP = 5;

export type PickCallbacks = {
  isMeasureActive: () => boolean;
  isSnapEnabled: () => boolean;
  measureAnchor: () => MeasurePoint | null;
  isPanMode: () => boolean;
  isGizmoDragging: () => boolean;
  canDragSelectedSurface: (partId: string) => boolean;
  isGizmoHandleAt: (x: number, y: number) => boolean;
  onSurfaceStart: () => boolean;
  onSurfaceMove: (delta: THREE.Vector3, axes: readonly FaceSnapAxis[]) => void;
  onSurfaceEnd: (commit: boolean) => void;
  onSelect: (partId: string, additive: boolean) => void;
  onClearSelection: () => void;
  onMarqueeChange: (marquee: Marquee | null) => void;
  onMarqueeCommit: (partIds: string[], additive: boolean) => void;
  onMeasurePoint: (point: MeasurePoint) => void;
  onMeasureHover: (point: MeasurePoint | null) => void;
  onDropLibraryItem: (
    kind: 'panel' | 'cabinet' | 'drawer',
    presetId: string,
    placement: { point: { x: number; y: number; z: number }; normal: { x: number; y: number; z: number } } | null,
  ) => void;
};

export class PickController {
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly element: HTMLElement;
  private readonly dropElement: HTMLElement;

  private surface: {
    pointerId: number;
    clientX: number;
    clientY: number;
    start: THREE.Vector3;
    plane: THREE.Plane;
    axes: readonly FaceSnapAxis[];
    controlsEnabled: boolean;
    started: boolean;
  } | null = null;

  private readonly onSurfaceDown = (e: PointerEvent) => {
    if (
      this.surface || e.button !== 0 || !e.isPrimary || e.altKey ||
      e.shiftKey || e.metaKey || e.ctrlKey || this.callbacks.isGizmoDragging() ||
      this.callbacks.isMeasureActive()
    ) return;
    const hit = this.raycast(e);
    if (!hit?.partId || !this.callbacks.canDragSelectedSurface(hit.partId)) return;
    if (this.callbacks.isGizmoHandleAt(this.pointer.x, this.pointer.y)) return;

    // In perspective, drag parallel to the floor. In elevations/plan, use
    // the view plane, like arrow-key nudging and familiar CAD editors.
    const normal = this.scene.isOrthographic
      ? this.scene.camera.getWorldDirection(new THREE.Vector3())
      : new THREE.Vector3(0, 1, 0);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
    const start = this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (!start) return;
    const axes = (['x', 'y', 'z'] as const).filter((axis) => Math.abs(normal[axis]) < 0.5);
    this.surface = {
      pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, start, plane, axes,
      controlsEnabled: this.scene.controls.enabled, started: false,
    };
    // Capture phase beats OrbitControls' pointerdown without suppressing
    // the existing drag cursor or TransformControls' native handle events.
    this.scene.controls.enabled = false;
    this.element.setPointerCapture(e.pointerId);
  };

  private finishSurface(pointerId: number, commit: boolean): boolean {
    const drag = this.surface;
    if (!drag || drag.pointerId !== pointerId) return false;
    this.surface = null;
    this.scene.controls.enabled = drag.controlsEnabled;
    if (drag.started) this.callbacks.onSurfaceEnd(commit);
    if (this.element.hasPointerCapture(pointerId)) this.element.releasePointerCapture(pointerId);
    return true;
  }

  private downAt: { x: number; y: number } | null = null;
  private marqueePending: { x: number; y: number } | null = null;
  private marqueeStart: { x: number; y: number } | null = null;
  private marqueeAdditive = false;
  private marqueeBox: Marquee | null = null;
  private lastClient: { clientX: number; clientY: number } | null = null;

  private readonly handlers: Array<[HTMLElement, string, EventListener]> = [];
  private readonly onShift = (event: KeyboardEvent) => {
    if (event.key !== 'Shift' || !this.callbacks.isMeasureActive() || !this.lastClient) return;
    this.callbacks.onMeasureHover(
      this.resolveMeasurePoint({ ...this.lastClient, shiftKey: event.shiftKey }),
    );
  };

  constructor(
    private readonly scene: SceneManager,
    private readonly builder: ModelBuilder,
    private readonly callbacks: PickCallbacks,
  ) {
    // Pointer events are scoped to the canvas itself, not its container. The
    // gizmo toolbar, Frame button and render bar are siblings of the canvas
    // inside that container, so listening on the container caught their
    // clicks too — bubbling into a raycast that hit nothing and cleared the
    // selection every time a tool button was pressed. Drag/drop doesn't touch
    // selection, so it stays on the container for a more forgiving drop area.
    this.element = scene.renderer.domElement;
    this.dropElement = this.element.parentElement ?? this.element;

    this.element.addEventListener('pointerdown', this.onSurfaceDown, true);
    this.on(this.element, 'pointercancel', (e) => this.finishSurface((e as PointerEvent).pointerId, false));
    this.on(this.element, 'lostpointercapture', (e) => this.finishSurface((e as PointerEvent).pointerId, false));
    this.on(this.element, 'pointerdown', (e) => this.onPointerDown(e as PointerEvent));
    this.on(this.element, 'pointermove', (e) => this.onPointerMove(e as PointerEvent));
    this.on(this.element, 'pointerup', (e) => this.onPointerUp(e as PointerEvent));
    this.on(this.element, 'pointerleave', () => this.onPointerLeave());
    this.on(this.dropElement, 'dragover', (e) => e.preventDefault());
    this.on(this.dropElement, 'drop', (e) => this.onDrop(e as DragEvent));
    window.addEventListener('keydown', this.onShift);
    window.addEventListener('keyup', this.onShift);
  }

  private on(target: HTMLElement, type: string, handler: EventListener): void {
    target.addEventListener(type, handler);
    this.handlers.push([target, type, handler]);
  }

  private localPoint(e: PointerEvent | DragEvent): { x: number; y: number } {
    const rect = this.element.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.surface || this.callbacks.isGizmoDragging()) return;
    this.downAt = { x: e.clientX, y: e.clientY };

    // The marquee is only *armed* here. Committing to it on pointerdown would
    // swallow shift-click additive selection, because a zero-movement
    // shift-click would then never reach the raycast path.
    const canMarquee = e.shiftKey && !this.callbacks.isPanMode() && !this.callbacks.isMeasureActive();
    if (canMarquee) {
      this.marqueePending = this.localPoint(e);
      this.marqueeAdditive = e.metaKey || e.ctrlKey;
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const drag = this.surface;
    if (drag?.pointerId === e.pointerId) {
      if (!drag.started) {
        if (Math.hypot(e.clientX - drag.clientX, e.clientY - drag.clientY) < CLICK_SLOP) return;
        if (!this.callbacks.onSurfaceStart()) {
          this.finishSurface(e.pointerId, false);
          return;
        }
        drag.started = true;
      }
      this.pointRay(e);
      const point = this.raycaster.ray.intersectPlane(drag.plane, new THREE.Vector3());
      if (!point) return;
      const delta = point.sub(drag.start);
      if (e.shiftKey) {
        for (const axis of drag.axes) delta[axis] = Math.round(delta[axis] * 10) / 10;
      }
      this.callbacks.onSurfaceMove(delta, drag.axes);
      return;
    }
    this.lastClient = { clientX: e.clientX, clientY: e.clientY };
    if (this.callbacks.isMeasureActive()) {
      this.callbacks.onMeasureHover(this.resolveMeasurePoint(e));
    }
    const p = this.localPoint(e);

    if (this.marqueePending && !this.marqueeStart) {
      const from = this.marqueePending;
      if (Math.hypot(p.x - from.x, p.y - from.y) < MARQUEE_THRESHOLD) return;
      this.marqueeStart = from;
      this.scene.controls.enabled = false;
    }

    if (!this.marqueeStart) return;
    const s = this.marqueeStart;
    this.marqueeBox = {
      x: Math.min(s.x, p.x),
      y: Math.min(s.y, p.y),
      w: Math.abs(p.x - s.x),
      h: Math.abs(p.y - s.y),
    };
    this.callbacks.onMarqueeChange(this.marqueeBox);
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.finishSurface(e.pointerId, true)) return;
    if (this.marqueeStart) {
      this.downAt = null;
      this.marqueePending = null;
      this.finishMarquee();
      return;
    }
    this.marqueePending = null;

    const down = this.downAt;
    this.downAt = null;
    if (!down) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLOP) return;

    if (this.callbacks.isMeasureActive()) {
      const point = this.resolveMeasurePoint(e);
      if (point) this.callbacks.onMeasurePoint(point);
      return;
    }

    const hit = this.raycast(e);
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    if (hit?.partId) this.callbacks.onSelect(hit.partId, additive);
    else if (!additive) this.callbacks.onClearSelection();
  }

  private onPointerLeave(): void {
    this.lastClient = null;
    this.callbacks.onMeasureHover(null);
    if (this.marqueeStart) this.finishMarquee();
    else this.marqueePending = null;
  }

  /**
   * Snap to a nearby vertex or edge, then lock the second point to the view
   * plane (ortho) and/or a world axis (Shift).
   */
  private resolveMeasurePoint(
    e: { clientX: number; clientY: number; shiftKey?: boolean },
  ): MeasurePoint | null {
    const hit = this.raycast(e);
    if (!hit) return null;
    const hitMm = { x: hit.point.x * 1000, y: hit.point.y * 1000, z: hit.point.z * 1000 };
    let snapped = hitMm;
    if (this.callbacks.isSnapEnabled()) {
      const features = visibleMeasureFeatures(this.builder);
      snapped = snapMeasurePoint(hitMm, features.vertices, features.edges, MEASURE_SNAP_MM);
    }
    const from = this.callbacks.measureAnchor();
    if (!from) return { x: snapped.x / 1000, y: snapped.y / 1000, z: snapped.z / 1000 };
    const fromMm = { x: from.x * 1000, y: from.y * 1000, z: from.z * 1000 };
    const look = new THREE.Vector3();
    this.scene.camera.getWorldDirection(look);
    const constrained = constrainMeasurePoint(fromMm, snapped, {
      viewLockAxis: this.scene.isOrthographic
        ? viewLockAxisFromLook({ x: look.x, y: look.y, z: look.z })
        : null,
      axisLock: Boolean(e.shiftKey),
    });
    return { x: constrained.x / 1000, y: constrained.y / 1000, z: constrained.z / 1000 };
  }

  private pointRay(e: { clientX: number; clientY: number }): void {
    const rect = this.element.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.scene.camera);
  }

  private raycast(
    e: { clientX: number; clientY: number },
  ): { partId?: string; point: THREE.Vector3; normal: THREE.Vector3 } | null {
    this.pointRay(e);
    // three.js raycasting ignores Object3D.visible, so a hidden part would
    // otherwise still receive clicks and block drops onto whatever is behind it.
    const visible = new Set(this.builder.visibleIds());
    const hits = this.raycaster.intersectObjects(this.builder.pickables, true);
    for (const h of hits) {
      const partId = h.object.userData.partId as string | undefined;
      if (partId && h.face && visible.has(partId)) {
        const normal = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
        return { partId, point: h.point, normal };
      }
    }
    return null;
  }

  /**
   * Hit-tests by projecting each visible part's world position into screen
   * space and testing containment.
   */
  private finishMarquee(): void {
    const box = this.marqueeBox;
    this.marqueeStart = null;
    this.marqueePending = null;
    this.marqueeBox = null;
    this.scene.controls.enabled = true;
    this.callbacks.onMarqueeChange(null);

    if (!box || (box.w < 4 && box.h < 4)) return;

    const width = this.element.clientWidth;
    const height = this.element.clientHeight;
    const projected = new THREE.Vector3();
    const hits: string[] = [];

    for (const id of this.builder.visibleIds()) {
      const root = this.builder.getRoot(id);
      if (!root) continue;
      root.updateMatrixWorld(true);
      root.getWorldPosition(projected).project(this.scene.camera);
      if (projected.z > 1) continue;
      const sx = (projected.x * 0.5 + 0.5) * width;
      const sy = (-projected.y * 0.5 + 0.5) * height;
      if (sx >= box.x && sx <= box.x + box.w && sy >= box.y && sy <= box.y + box.h) hits.push(id);
    }

    this.callbacks.onMarqueeCommit(hits, this.marqueeAdditive);
  }

  private onDrop(e: DragEvent): void {
    e.preventDefault();
    const data = e.dataTransfer?.getData('text/plain');
    if (!data) return;
    const [kind, id] = data.split(':');
    if ((kind !== 'panel' && kind !== 'cabinet' && kind !== 'drawer') || !id) return;

    const rect = this.element.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.scene.camera);
    const surfaceHit = this.raycast(e);
    if (surfaceHit) {
      this.callbacks.onDropLibraryItem(kind, id, {
        point: { x: surfaceHit.point.x, y: surfaceHit.point.y, z: surfaceHit.point.z },
        normal: { x: surfaceHit.normal.x, y: surfaceHit.normal.y, z: surfaceHit.normal.z },
      });
      return;
    }
    const groundHit = this.raycaster.intersectObject(this.scene.ground)[0];
    this.callbacks.onDropLibraryItem(
      kind,
      id,
      groundHit
        ? {
            point: { x: groundHit.point.x, y: groundHit.point.y, z: groundHit.point.z },
            normal: { x: 0, y: 1, z: 0 },
          }
        : null,
    );
  }

  dispose(): void {
    if (this.surface) this.finishSurface(this.surface.pointerId, false);
    this.element.removeEventListener('pointerdown', this.onSurfaceDown, true);
    window.removeEventListener('keydown', this.onShift);
    window.removeEventListener('keyup', this.onShift);
    for (const [target, type, handler] of this.handlers) target.removeEventListener(type, handler);
    this.handlers.length = 0;
  }
}
