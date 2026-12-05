import { formatShortcut } from '@/ui/shortcuts';

export function ViewportHint() {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 font-mono text-[11px] text-canvas/50">
      Drag empty space to orbit · W + drag selected parts to move · Shift-drag to box select · Shift-move for grid · Q select · E rotate · R scale · arrows
      nudge · H pan · Esc exit tool · F frame · {formatShortcut('mod+D')} duplicate ·{' '}
      {formatShortcut('mod+A')} select all · Del delete
    </div>
  );
}
