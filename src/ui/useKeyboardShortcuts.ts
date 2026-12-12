import { useEffect } from 'react';
import { arrowNudgeDeltaMm, isArrowKey, NUDGE_GRID_MM, type NudgeFrame } from '@/domain/nudge';
import { toMm } from '@/domain/units';
import { deleteParts, duplicateSelected, nudgeSelected, selectAll } from '@/store/actions';
import { deleteSceneLight } from '@/store/sceneLights';
import { redo, undo } from '@/store/history';
import { useUiStore, type GizmoMode } from '@/store/uiStore';
import { viewportApi } from '@/viewport/viewportApi';

/** True when keystrokes belong to a field rather than the app. */
function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable === true
  );
}

const MODE_KEYS: Record<string, GizmoMode> = {
  q: 'select',
  h: 'pan',
  g: 'translate',
  m: 'translate',
  r: 'rotate',
  s: 'scale',
};

const FALLBACK_NUDGE_FRAME: NudgeFrame = {
  right: { x: 1, y: 0, z: 0 },
  up: { x: 0, y: 1, z: 0 },
  look: { x: 0, y: 0, z: -1 },
  plane: 'floor',
};

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    let keyboardControl: EventTarget | null = null;
    const clearKeyboardControl = () => { keyboardControl = null; };
    const releasePan = () => {
      const ui = useUiStore.getState();
      if (ui.temporaryPan) ui.setTemporaryPan(false);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') releasePan();
    };
    const onFocusIn = (e: FocusEvent) => {
      if (isEditable(e.target)) releasePan();
      // Capture focus modality when focus lands. Some browsers apply
      // :focus-visible to a mouse-focused button on the later Space keydown.
      keyboardControl = e.target instanceof HTMLElement &&
        e.target.matches(':focus-visible:is(button, [role="button"], [role="tab"], [role="checkbox"], [role="switch"])')
        ? e.target : null;
    };
    const onVisibility = () => {
      if (document.hidden) releasePan();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;

      const ui = useUiStore.getState();
      // Model is the only mode with a selection or gizmos to drive.
      if (ui.viewMode !== 'model') return;

      const key = e.key.toLowerCase();

      if (e.code === 'Space') {
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        // Keep Space available to activate a control reached by keyboard.
        if (e.target === keyboardControl) return;
        if (ui.marquee || viewportApi()?.isGizmoDragging()) return;
        e.preventDefault();
        if (!e.repeat && !ui.temporaryPan) ui.setTemporaryPan(true);
        return;
      }

      if (key === 'escape') {
        // A modal owns Escape while it is open. Editable controls are already
        // excluded above so their own cancel/revert behaviour wins too.
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        e.preventDefault();
        if (ui.temporaryPan) {
          releasePan();
          return;
        }
        viewportApi()?.cancelGizmoDrag();
        ui.deactivateTools();
        return;
      }

      if (e.metaKey || e.ctrlKey) {
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        } else if (key === 'a') {
          e.preventDefault();
          selectAll();
        } else if (key === 'd') {
          e.preventDefault();
          duplicateSelected();
        }
        return;
      }

      if (isArrowKey(e.key)) {
        if (ui.temporaryPan || ui.gizmoMode !== 'translate' || !ui.selectedPartIds.length) return;
        if (viewportApi()?.isGizmoDragging()) return;
        e.preventDefault();
        const stepMm = e.shiftKey ? NUDGE_GRID_MM : toMm(1, ui.displayUnit);
        const frame = viewportApi()?.viewNudgeFrame() ?? FALLBACK_NUDGE_FRAME;
        nudgeSelected(arrowNudgeDeltaMm(e.key, frame, stepMm));
        return;
      }

      if (key === 'f') {
        viewportApi()?.frameCurrentView(ui.selectedPartIds);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (ui.selectedLightId) {
          e.preventDefault();
          deleteSceneLight(ui.selectedLightId);
        } else if (ui.selectedPartIds.length) {
          e.preventDefault();
          deleteParts(ui.selectedPartIds);
        }
        return;
      }

      const mode = MODE_KEYS[key];
      if (mode) ui.setGizmoMode(mode);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', releasePan);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('pointerdown', clearKeyboardControl, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', releasePan);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('pointerdown', clearKeyboardControl, true);
      releasePan();
    };
  }, []);
}
