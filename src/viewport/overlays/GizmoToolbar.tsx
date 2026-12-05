import { useUiStore } from '@/store/uiStore';
import { Icon } from '@/ui/primitives/Icon';
import { TRANSFORM_TOOLS } from '@/ui/transformTools';

function buttonClass(active: boolean): string {
  return [
    'flex h-[34px] w-[34px] items-center justify-center rounded-lg border text-canvas',
    active ? 'border-accent bg-accent' : 'border-canvas/12 bg-white/60',
  ].join(' ');
}

export function GizmoToolbar() {
  const gizmoMode = useUiStore((s) => s.gizmoMode);
  const gridVisible = useUiStore((s) => s.gridVisible);
  const snapEnabled = useUiStore((s) => s.snapEnabled);
  const setGizmoMode = useUiStore((s) => s.setGizmoMode);
  const toggleGrid = useUiStore((s) => s.toggleGrid);
  const toggleSnap = useUiStore((s) => s.toggleSnap);

  return (
    <div className="absolute top-3 left-3 z-5 flex items-center gap-1.5">
      {TRANSFORM_TOOLS.map(({ mode, icon, label, key }) => (
        <button
          key={mode}
          type="button"
          aria-pressed={gizmoMode === mode}
          aria-label={`${label} (${key})`}
          aria-keyshortcuts={key}
          title={mode === 'translate' ? `${label} — ${key} · arrow keys nudge` : `${label} — ${key}`}
          className={buttonClass(gizmoMode === mode)}
          onClick={() => setGizmoMode(mode)}
        >
          <Icon name={icon} size={18} />
        </button>
      ))}

      <div className="mx-1 h-5 w-px bg-canvas/15" />

      <button
        type="button"
        aria-pressed={gridVisible}
        aria-label="Toggle grid"
        title="Grid"
        className={buttonClass(gridVisible)}
        onClick={toggleGrid}
      >
        <Icon name="grid" size={18} />
      </button>
      <button
        type="button"
        aria-pressed={snapEnabled}
        aria-label="Toggle object snapping"
        title="Snap to objects — hold Shift for 100 mm grid"
        className={buttonClass(snapEnabled)}
        onClick={toggleSnap}
      >
        <Icon name="snap" size={18} />
      </button>
    </div>
  );
}
