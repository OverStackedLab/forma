import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { DisplayUnit } from '@/domain/units';
import { coerceGridSize, DEFAULT_GRID_SIZE_M, type GridSizeM } from '@/domain/workspace';
import { coerceLeftSidebarWidth, DEFAULT_LEFT_SIDEBAR_WIDTH } from '@/ui/sidebarWidth';

export type ViewMode = 'model' | 'cutlist' | 'render';
export type GizmoMode = 'select' | 'pan' | 'translate' | 'rotate' | 'scale';
export type LeftTab = 'assembly' | 'library';
export type RightTab = 'properties' | 'materials';
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type Marquee = { x: number; y: number; w: number; h: number };
/** `dismissible` opts a tool-triggered toast into the × button and click-away close. */
export type Toast = { id: string; message: string; dismissible?: boolean };
/** Measure points are three.js world coordinates (metres). */
export type MeasurePoint = { x: number; y: number; z: number };

export type UiStore = {
  selectedPartIds: string[];
  selectedLightId: string | null;
  gizmoMode: GizmoMode;
  temporaryPan: boolean;
  viewMode: ViewMode;
  leftTab: LeftTab;
  rightTab: RightTab;
  gridVisible: boolean;
  snapEnabled: boolean;
  measureActive: boolean;
  measurePoints: MeasurePoint[];
  marquee: Marquee | null;
  historyOpen: boolean;
  /** Design notes panel over the viewport. Ephemeral, like Version History. */
  notesOpen: boolean;
  leftSidebarOpen: boolean;
  /** Preferred Assembly / Library column width in CSS pixels. Not undoable. */
  leftSidebarWidth: number;
  rightSidebarOpen: boolean;
  toast: Toast | null;
  saveStatus: SaveStatus;
  lastSavedAt: number | null;
  /** A display preference, not document data — not undoable, not versioned. */
  displayUnit: DisplayUnit;
  /** Viewport grid extent in metres. A view setting, like displayUnit — not part of the design. */
  gridSizeM: GridSizeM;

  setSelection: (ids: string[]) => void;
  toggleSelection: (id: string) => void;
  clearSelection: () => void;
  selectLight: (id: string) => void;
  setGizmoMode: (mode: GizmoMode) => void;
  setTemporaryPan: (active: boolean) => void;
  deactivateTools: () => void;
  setViewMode: (mode: ViewMode) => void;
  setLeftTab: (tab: LeftTab) => void;
  setRightTab: (tab: RightTab) => void;
  toggleGrid: () => void;
  toggleSnap: () => void;
  toggleMeasure: () => void;
  addMeasurePoint: (point: MeasurePoint) => void;
  setMarquee: (marquee: Marquee | null) => void;
  toggleHistory: () => void;
  toggleNotes: () => void;
  setNotesOpen: (open: boolean) => void;
  toggleLeftSidebar: () => void;
  setLeftSidebarWidth: (width: number) => void;
  toggleRightSidebar: () => void;
  showToast: (message: string, options?: { dismissible?: boolean }) => void;
  dismissToast: (id: string) => void;
  setSaveStatus: (status: SaveStatus, at?: number) => void;
  setDisplayUnit: (unit: DisplayUnit) => void;
  setGridSize: (gridSizeM: GridSizeM) => void;
};

let toastSeq = 0;

/** Shown when Measure turns on (issue #36). */
export const MEASURE_HINT = 'Click two points to measure.';

export const useUiStore = create<UiStore>()(
  subscribeWithSelector((set, get) => ({
    selectedPartIds: [],
    selectedLightId: null,
    gizmoMode: 'select',
    temporaryPan: false,
    viewMode: 'model',
    leftTab: 'assembly',
    rightTab: 'properties',
    gridVisible: true,
    snapEnabled: true,
    measureActive: false,
    measurePoints: [],
    marquee: null,
    historyOpen: false,
    notesOpen: false,
    leftSidebarOpen: true,
    leftSidebarWidth: DEFAULT_LEFT_SIDEBAR_WIDTH,
    rightSidebarOpen: true,
    toast: null,
    saveStatus: 'idle',
    lastSavedAt: null,
    displayUnit: 'cm',
    gridSizeM: DEFAULT_GRID_SIZE_M,

    setSelection: (ids) => set({ selectedPartIds: ids, selectedLightId: null, rightTab: 'properties' }),
    toggleSelection: (id) =>
      set((s) => ({
        selectedPartIds: s.selectedPartIds.includes(id)
          ? s.selectedPartIds.filter((x) => x !== id)
          : [...s.selectedPartIds, id],
        selectedLightId: null,
        rightTab: 'properties',
      })),
    clearSelection: () => set({ selectedPartIds: [], selectedLightId: null }),
    selectLight: (selectedLightId) => set({
      selectedPartIds: [],
      selectedLightId,
      rightTab: 'properties',
    }),
    // Measure and the gizmos are independent tools. Forcing one off when the
    // other is picked meant a resize could never be measured while it was
    // happening, which is exactly when the number is wanted (BUG-040).
    // TransformControls consumes its own handle drags, so measure clicks that
    // miss a handle still land.
    setGizmoMode: (gizmoMode) => set({ gizmoMode }),
    setTemporaryPan: (temporaryPan) => set({ temporaryPan }),
    /** Escape returns to ordinary picking without discarding the selection. */
    deactivateTools: () =>
      set({
        gizmoMode: 'select',
        temporaryPan: false,
        measureActive: false,
        measurePoints: [],
        marquee: null,
      }),
    setViewMode: (viewMode) => set({ viewMode, temporaryPan: false }),
    setLeftTab: (leftTab) => set({ leftTab }),
    setRightTab: (rightTab) => set({ rightTab }),
    toggleGrid: () => set((s) => ({ gridVisible: !s.gridVisible })),
    toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
    // Guidance toast on enable only (a tool toast, so closeable); turning Measure off stays silent.
    toggleMeasure: () => {
      const turningOn = !get().measureActive;
      set({ measureActive: turningOn, measurePoints: [] });
      if (turningOn && get().viewMode === 'model') get().showToast(MEASURE_HINT, { dismissible: true });
    },
    // A third click starts a fresh measurement.
    addMeasurePoint: (point) =>
      set((s) => ({
        measurePoints: s.measurePoints.length >= 2 ? [point] : [...s.measurePoints, point],
      })),
    setMarquee: (marquee) => set({ marquee }),
    toggleHistory: () => set((s) => ({ historyOpen: !s.historyOpen })),
    toggleNotes: () => set((s) => ({ notesOpen: !s.notesOpen })),
    setNotesOpen: (notesOpen) => set({ notesOpen }),
    toggleLeftSidebar: () => set((s) => ({ leftSidebarOpen: !s.leftSidebarOpen })),
    setLeftSidebarWidth: (width) => set({ leftSidebarWidth: coerceLeftSidebarWidth(width) }),
    toggleRightSidebar: () => set((s) => ({ rightSidebarOpen: !s.rightSidebarOpen })),
    showToast: (message, options) =>
      set({ toast: { id: `t${++toastSeq}`, message, ...(options?.dismissible ? { dismissible: true } : {}) } }),
    dismissToast: (id) => set((s) => (s.toast?.id === id ? { toast: null } : {})),
    setSaveStatus: (saveStatus, at) =>
      set((s) => ({ saveStatus, lastSavedAt: at ?? s.lastSavedAt })),
    setDisplayUnit: (displayUnit) => set({ displayUnit }),
    setGridSize: (gridSizeM) => set({ gridSizeM: coerceGridSize(gridSizeM) }),
  })),
);

/** Drops ids that no longer exist — called after undo, redo and version restore. */
export function pruneSelection(liveIds: readonly string[]): void {
  const live = new Set(liveIds);
  const { selectedPartIds } = useUiStore.getState();
  const next = selectedPartIds.filter((id) => live.has(id));
  if (next.length !== selectedPartIds.length) useUiStore.setState({ selectedPartIds: next });
}
