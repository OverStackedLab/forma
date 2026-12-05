/** Pointer travel, in px, before a press counts as a viewport drag. */
export const DRAG_CURSOR_THRESHOLD_PX = 3;

export type DragCursorPointer = {
  pointerId: number;
  clientX: number;
  clientY: number;
  button: number;
};

export type DragCursorPhase = {
  pointerId: number | null;
  originX: number;
  originY: number;
  grabbing: boolean;
};

export const IDLE_DRAG_CURSOR: DragCursorPhase = {
  pointerId: null,
  originX: 0,
  originY: 0,
  grabbing: false,
};

/**
 * Arms a gesture for the left, middle, or right button. A second pointer
 * does not replace the one already tracked.
 */
export function beginDragCursor(phase: DragCursorPhase, event: DragCursorPointer): DragCursorPhase {
  if (phase.pointerId !== null) return phase;
  if (event.button < 0 || event.button > 2) return phase;
  return { pointerId: event.pointerId, originX: event.clientX, originY: event.clientY, grabbing: false };
}

/** Closed hand once the pointer has actually moved; a click stays the arrow. */
export function moveDragCursor(phase: DragCursorPhase, event: DragCursorPointer): DragCursorPhase {
  if (phase.pointerId !== event.pointerId || phase.grabbing) return phase;
  const travel = Math.hypot(event.clientX - phase.originX, event.clientY - phase.originY);
  if (travel < DRAG_CURSOR_THRESHOLD_PX) return phase;
  return { ...phase, grabbing: true };
}

/** Ends the gesture for this pointer. A different pointer leaves it alone. */
export function endDragCursor(phase: DragCursorPhase, pointerId: number): DragCursorPhase {
  if (phase.pointerId !== pointerId) return phase;
  return IDLE_DRAG_CURSOR;
}

export function dragCursorStyle(phase: DragCursorPhase, temporaryPan = false): '' | 'grab' | 'grabbing' {
  if (phase.grabbing) return 'grabbing';
  return temporaryPan ? 'grab' : '';
}

/**
 * Shows an open hand while temporary pan is ready and a closed hand during
 * any viewport drag (orbit, pan, or a gizmo).
 *
 * The inline style lives on the canvas only, so text inputs, clearance
 * labels (`cursor-text`), and the Measure tool keep their own cursors.
 * OrbitControls' `cursorStyle = 'grab'` is not used: it leaves an open hand
 * as the resting cursor, and it never runs during a gizmo drag because orbit
 * is disabled for that gesture.
 */
export class DragCursor {
  private phase: DragCursorPhase = IDLE_DRAG_CURSOR;
  private temporaryPan = false;
  private readonly restingCursor: string;

  private readonly onPointerDown = (event: PointerEvent) => {
    const next = beginDragCursor(this.phase, event);
    if (next === this.phase) return;
    this.phase = next;
    window.addEventListener('pointerup', this.onPointerEnd);
    window.addEventListener('pointercancel', this.onPointerEnd);
    this.element.addEventListener('lostpointercapture', this.onPointerEnd);
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    this.apply(moveDragCursor(this.phase, event));
  };

  private readonly onPointerEnd = (event: PointerEvent) => {
    const next = endDragCursor(this.phase, event.pointerId);
    if (next === this.phase) return;
    this.phase = next;
    this.updateStyle();
    this.unlistenEnd();
  };

  private readonly onBlur = () => {
    this.phase = IDLE_DRAG_CURSOR;
    this.temporaryPan = false;
    this.unlistenEnd();
    this.updateStyle();
  };

  constructor(private readonly element: HTMLElement) {
    this.restingCursor = element.style.cursor;
    element.addEventListener('pointerdown', this.onPointerDown);
    element.addEventListener('pointermove', this.onPointerMove);
    element.addEventListener('pointerup', this.onPointerEnd);
    element.addEventListener('pointercancel', this.onPointerEnd);
    window.addEventListener('blur', this.onBlur);
  }

  setTemporaryPan(active: boolean): void {
    if (this.temporaryPan === active) return;
    this.temporaryPan = active;
    this.updateStyle();
  }

  private apply(next: DragCursorPhase): void {
    if (next === this.phase) return;
    this.phase = next;
    this.updateStyle();
  }

  private updateStyle(): void {
    this.element.style.cursor = dragCursorStyle(this.phase, this.temporaryPan) || this.restingCursor;
  }

  private unlistenEnd(): void {
    window.removeEventListener('pointerup', this.onPointerEnd);
    window.removeEventListener('pointercancel', this.onPointerEnd);
    this.element.removeEventListener('lostpointercapture', this.onPointerEnd);
  }

  dispose(): void {
    this.element.removeEventListener('pointerdown', this.onPointerDown);
    this.element.removeEventListener('pointermove', this.onPointerMove);
    this.element.removeEventListener('pointerup', this.onPointerEnd);
    this.element.removeEventListener('pointercancel', this.onPointerEnd);
    window.removeEventListener('blur', this.onBlur);
    this.onBlur();
  }
}
