import { useEffect, useRef } from 'react';
import { Vector3 } from 'three';
import { gizmoPartIds } from '@/domain/parts';
import {
  addCabinetPreset,
  addCustomPanel,
  addDrawerPreset,
  commitTransforms,
  nudgeSelected,
  resizeCabinetFromGizmo,
  setSelectedOverallDim,
} from '@/store/actions';
import { addSceneLight, editSceneLight } from '@/store/sceneLights';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { combinedWorldBounds } from './bounds';
import { CameraController } from './CameraController';
import { DragCursor } from './DragCursor';
import { GizmoController } from './GizmoController';
import { MeasureController } from './MeasureController';
import { ModelBuilder } from './ModelBuilder';
import { SelectionDimensions } from './SelectionDimensions';
import { PickController } from './PickController';
import { SceneManager } from './SceneManager';
import { SceneLights } from './SceneLights';
import { SelectionOverlay } from './SelectionOverlay';
import { computeFloorSnapTransforms } from './floorSnap';
import { computeGroupResizeTransforms } from './groupResize';
import { computeAlignTransforms } from './align';
import { computeSnapTogetherTransforms } from './snapTogether';
import { setViewportApi } from './viewportApi';
import { MarqueeRect } from './overlays/MarqueeRect';
import { MeasureBanner } from './overlays/MeasureBanner';
import { GizmoToolbar } from './overlays/GizmoToolbar';
import { ViewportHint } from './overlays/ViewportHint';
import { RenderBar } from './overlays/RenderBar';
import { FrameButton } from './overlays/FrameButton';
import { NotesPanel } from './overlays/NotesPanel';

/**
 * World-space bounds of a selection in millimetres, with selection halos
 * excluded so they don't inflate the reported size by 4.5%.
 */
function measureBounds(builder: ModelBuilder, ids: readonly string[]) {
  const box = combinedWorldBounds(ids.map((id) => builder.getRoot(id)));
  if (!box) return null;
  const size = box.getSize(new Vector3());
  return {
    w: Math.round(size.x * 1000),
    h: Math.round(size.y * 1000),
    d: Math.round(size.z * 1000),
  };
}

export function Viewport() {
  const containerRef = useRef<HTMLDivElement>(null);
  const addLightRef = useRef<() => void>(() => {});
  const measureLabelRef = useRef<HTMLDivElement>(null);
  const gapLabelsRef = useRef<HTMLDivElement>(null);
  const viewMode = useUiStore((s) => s.viewMode);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new SceneManager(container);
    const lights = new SceneLights(scene);
    addLightRef.current = () => {
      // Start just above the point being viewed, without orbiting or zooming.
      const camera = scene.camera;
      const target = scene.controls.target;
      const span = camera.type === 'OrthographicCamera' && 'top' in camera
        ? (camera.top - camera.bottom) / camera.zoom
        : 'getEffectiveFOV' in camera
          ? 2 * camera.position.distanceTo(target) * Math.tan(camera.getEffectiveFOV() * Math.PI / 360)
          : 3;
      addSceneLight([target.x, target.y + Math.min(0.6, span * 0.2), target.z]);
    };
    const dragCursor = new DragCursor(scene.renderer.domElement);
    const builder = new ModelBuilder(scene.partsGroup);
    const overlay = new SelectionOverlay(builder);
    const camera = new CameraController(scene, builder);
    const measure = new MeasureController(scene);
    measure.setLabelElement(measureLabelRef.current);
    const dimensions = new SelectionDimensions(scene, (edit) => {
      if (edit.kind === 'nudge') nudgeSelected(edit.deltaMm);
      else setSelectedOverallDim(edit.axis, edit.millimetres);
    });
    dimensions.setLabelRoot(gapLabelsRef.current);

    const gizmo = new GizmoController(scene, builder, (transforms, context) => {
      const lightId = useUiStore.getState().selectedLightId;
      if (lightId && transforms[lightId]) {
        editSceneLight(lightId, { position: transforms[lightId].position });
        return;
      }
      if (
        context.mode === 'scale' &&
        context.groupScale &&
        resizeCabinetFromGizmo(Object.keys(transforms), context.groupScale)
      ) return;
      commitTransforms(transforms);
    });

    const effectiveGizmoMode = () => {
      const { gizmoMode, temporaryPan } = useUiStore.getState();
      return temporaryPan ? 'pan' : gizmoMode;
    };

    const pick = new PickController(scene, builder, {
      isMeasureActive: () => {
        const state = useUiStore.getState();
        return state.viewMode === 'model' && state.measureActive && !state.temporaryPan;
      },
      isSnapEnabled: () => useUiStore.getState().snapEnabled,
      measureAnchor: () => {
        const points = useUiStore.getState().measurePoints;
        return points.length === 1 ? points[0] ?? null : null;
      },
      isPanMode: () => effectiveGizmoMode() === 'pan',
      isTemporaryPan: () => useUiStore.getState().temporaryPan,
      isGizmoDragging: () => gizmo.isDragging,
      selectSceneLight: (event) => {
        const ui = useUiStore.getState();
        if (ui.viewMode !== 'model' || effectiveGizmoMode() === 'pan') return false;
        const id = lights.pick(event);
        if (!id) return false;
        ui.selectLight(id);
        return true;
      },
      onSelect: (partId, additive) => {
        const ui = useUiStore.getState();
        if (additive) ui.toggleSelection(partId);
        else ui.setSelection([partId]);
      },
      onClearSelection: () => useUiStore.getState().clearSelection(),
      onMarqueeChange: (marquee) => useUiStore.getState().setMarquee(marquee),
      onMarqueeCommit: (ids, additive) => {
        const ui = useUiStore.getState();
        const selectedIds = [...new Set(ids)];
        if (!selectedIds.length) {
          if (!additive) ui.clearSelection();
          return;
        }
        const next = additive ? [...new Set([...ui.selectedPartIds, ...selectedIds])] : selectedIds;
        ui.setSelection(next);
        ui.showToast(`${selectedIds.length} part${selectedIds.length > 1 ? 's' : ''} selected`);
      },
      onMeasurePoint: (point) =>
        useUiStore.getState().addMeasurePoint(point),
      onMeasureHover: (point) => measure.setPreview(point),
      onDropLibraryItem: (kind, presetId, placement) => {
        if (kind === 'cabinet') addCabinetPreset(presetId, placement ?? undefined);
        else if (kind === 'drawer') addDrawerPreset(presetId, placement ?? undefined);
        else addCustomPanel(presetId, placement ?? undefined);
      },
    });

    // Rebuild discipline: geometry first, then visibility (already applied
    // inside sync), then the selection highlight, then the gizmo attachment.
    // Render is a clean presentation view: no halos, no gizmo, so neither ends
    // up baked into the exported PNG.
    const decorated = () => {
      const ui = useUiStore.getState();
      return ui.viewMode === 'render' ? [] : ui.selectedPartIds;
    };

    const gizmoSelection = () => {
      const ui = useUiStore.getState();
      if (ui.viewMode === 'render') return [];
      return gizmoPartIds(useDocumentStore.getState().groups, ui.selectedPartIds);
    };

    // The witness pass needs the visible-id list and the world bounds of every
    // neighbour. Both only change when the document changes or a gizmo drag is
    // moving meshes, so they are derived here and stamped with a revision the
    // per-frame pass can compare against, instead of being rebuilt 60×/second
    // over the whole document (IMP-016).
    let visibleIds: string[] = [];
    let sceneRevision = 0;

    const refreshVisibleIds = () => {
      const doc = useDocumentStore.getState();
      const hidden = new Set(doc.hiddenIds);
      visibleIds = doc.customParts
        .map((part) => part.id)
        .filter((id) => !hidden.has(id));
      sceneRevision += 1;
    };

    const syncLights = () => {
      const ui = useUiStore.getState();
      lights.sync(useDocumentStore.getState().lights, ui.viewMode, ui.selectedLightId);
    };
    const refreshGizmo = (mode = effectiveGizmoMode()) => {
      const ui = useUiStore.getState();
      const id = ui.viewMode === 'model' ? ui.selectedLightId : null;
      const root = id ? lights.root(id) : undefined;
      gizmo.sync(mode, gizmoSelection(), id && root ? { id, root } : null);
    };

    const syncScene = () => {
      const doc = useDocumentStore.getState();
      builder.sync({
        overrides: doc.overrides,
        customParts: doc.customParts,
        transforms: doc.transforms,
        hiddenIds: doc.hiddenIds,
        defaultMaterialId: doc.defaultMaterialId,
        defaultColorId: doc.defaultColorId,
        defaultHardwareFinishId: doc.defaultHardwareFinishId,
      });
      overlay.apply(decorated());
      syncLights();
      refreshGizmo();
      refreshVisibleIds();
    };

    syncScene();
    gizmo.setSnapEnabled(useUiStore.getState().snapEnabled);
    // Viewport is lazy-loaded, so App has normally hydrated the preference by
    // now — but that ordering is incidental, hence the subscription below too.
    scene.setGridSize(useUiStore.getState().gridSizeM);
    // Reload / first paint: fit every restored part instead of the empty-scene camera.
    camera.frameAll();
    const syncPresentationVisibility = () => {
      const state = useUiStore.getState();
      const editing = state.viewMode !== 'render';
      scene.setGridVisible(editing && state.gridVisible);
      measure.setVisible(editing);
      dimensions.setVisible(editing);
    };
    syncPresentationVisibility();

    const unsubDoc = useDocumentStore.subscribe(syncScene);

    const unsubSelection = useUiStore.subscribe(
      (s) => s.selectedPartIds,
      () => {
        overlay.apply(decorated());
        refreshGizmo();
      },
    );
    const unsubLightSelection = useUiStore.subscribe(
      (s) => s.selectedLightId,
      () => { syncLights(); refreshGizmo(); },
    );
    const unsubGizmoMode = useUiStore.subscribe(
      (s) => s.temporaryPan ? 'pan' : s.gizmoMode,
      (mode) => {
        refreshGizmo(mode);
        scene.setPanMode(mode === 'pan');
      },
    );
    const unsubTemporaryPan = useUiStore.subscribe(
      (s) => s.temporaryPan,
      (active) => {
        dragCursor.setTemporaryPan(active);
        if (active) measure.setPreview(null);
      },
      { fireImmediately: true },
    );
    scene.setPanMode(effectiveGizmoMode() === 'pan');
    const unsubViewMode = useUiStore.subscribe(
      (s) => s.viewMode,
      () => {
        overlay.apply(decorated());
        syncLights();
        refreshGizmo();
        syncPresentationVisibility();
        scene.resize();
      },
    );
    const unsubSnap = useUiStore.subscribe(
      (s) => s.snapEnabled,
      (enabled) => gizmo.setSnapEnabled(enabled),
    );
    const unsubGrid = useUiStore.subscribe(
      (s) => s.gridVisible,
      () => syncPresentationVisibility(),
    );
    const unsubGridSize = useUiStore.subscribe(
      (s) => s.gridSizeM,
      (size) => scene.setGridSize(size),
    );
    const unsubMeasure = useUiStore.subscribe(
      (s) => s.measurePoints,
      (points) => measure.setPoints(points),
    );

    const unsubFrame = scene.onBeforeRender(() => {
      camera.update();
      measure.updateLabel();
      const ui = useUiStore.getState();
      const doc = useDocumentStore.getState();
      // A drag moves meshes without touching the document, so the cached
      // bounds have to be treated as stale for the length of the gesture.
      if (gizmo.isDragging) sceneRevision += 1;
      dimensions.sync(
        builder,
        ui.viewMode === 'render' ? [] : ui.selectedPartIds,
        doc.groups,
        visibleIds,
        sceneRevision,
      );
      dimensions.updateLabels();
    });

    setViewportApi({
      frameCurrentView: (ids) => {
        camera.frameCurrentView(ids);
        refreshGizmo();
      },
      frameSelection: (ids) => {
        if (ids.length) camera.frameSelection(ids);
        else camera.frameAll();
        refreshGizmo();
      },
      frameAll: () => {
        camera.frameAll();
        refreshGizmo();
      },
      goToPreset: (preset) => {
        const ui = useUiStore.getState();
        camera.goTo(preset, ui.viewMode === 'model' ? ui.selectedPartIds : []);
        refreshGizmo();
      },
      exportImage: () => {
        scene.renderNow();
        return scene.renderer.domElement.toDataURL('image/png');
      },
      selectionSize: (ids) => measureBounds(builder, ids),
      computeFloorSnap: (ids) => computeFloorSnapTransforms(builder, ids),
      computeGroupResize: (ids, axis, targetMillimetres) =>
        computeGroupResizeTransforms(builder, ids, axis, targetMillimetres),
      computeSnapTogether: (targetIds, movingIds) =>
        computeSnapTogetherTransforms(builder, targetIds, movingIds),
      computeAlign: (targetIds, movingIds, edge) =>
        computeAlignTransforms(builder, targetIds, movingIds, edge),
      isGizmoDragging: () => gizmo.isDragging,
      cancelGizmoDrag: () => gizmo.cancelDrag(),
      viewNudgeFrame: () => {
        const camera = scene.camera;
        camera.updateMatrixWorld();
        const right = new Vector3();
        const up = new Vector3();
        const back = new Vector3();
        camera.matrixWorld.extractBasis(right, up, back);
        const look = back.clone().negate();
        return {
          right: { x: right.x, y: right.y, z: right.z },
          up: { x: up.x, y: up.y, z: up.z },
          look: { x: look.x, y: look.y, z: look.z },
          plane: scene.isOrthographic && Math.abs(look.y) < 0.5 ? 'view' : 'floor',
        };
      },
    });

    return () => {
      setViewportApi(null);
      unsubDoc();
      unsubSelection();
      unsubLightSelection();
      unsubGizmoMode();
      unsubTemporaryPan();
      unsubViewMode();
      unsubSnap();
      unsubGrid();
      unsubGridSize();
      unsubMeasure();
      unsubFrame();
      pick.dispose();
      dragCursor.dispose();
      gizmo.dispose();
      measure.dispose();
      dimensions.dispose();
      overlay.dispose();
      camera.dispose();
      builder.dispose();
      lights.dispose();
      addLightRef.current = () => {};
      scene.dispose();
    };
  }, []);

  // Sidebars hiding in Render mode resizes the container; SceneManager's
  // ResizeObserver picks that up on its own.
  return (
    <div
      ref={containerRef}
      className="relative min-w-0 flex-1 overflow-hidden bg-[linear-gradient(160deg,#E9E5DC_0%,#C9C3B6_100%)]"
    >
      {viewMode !== 'render' && (
        <>
          <div className="absolute inset-x-3 top-3 z-5 flex flex-wrap items-start gap-1.5">
            <GizmoToolbar onAddLight={viewMode === 'model' ? () => addLightRef.current() : undefined} />
            <FrameButton />
          </div>
          <MeasureBanner />
          <ViewportHint />
        </>
      )}
      {viewMode === 'model' && <NotesPanel />}
      {viewMode === 'render' && <RenderBar />}
      <MarqueeRect />
      <div
        ref={measureLabelRef}
        className="pointer-events-none absolute hidden -translate-x-1/2 -translate-y-[130%] whitespace-pre-line rounded-[5px] border border-select/40 bg-canvas px-1.5 py-0.5 text-center font-mono text-[11px] text-select"
      />
      <div ref={gapLabelsRef} className="pointer-events-none absolute inset-0" />
    </div>
  );
}
