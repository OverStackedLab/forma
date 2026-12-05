import type { SceneLight } from '@/domain/types';
import { MAX_LIGHT_INTENSITY } from '@/domain/sceneLights';
import { convertedValue, convertRange, toMm, DISPLAY_UNIT_NAMES } from '@/domain/units';
import { deleteSceneLight, editSceneLight } from '@/store/sceneLights';
import { useUiStore } from '@/store/uiStore';
import { Button } from './primitives/Button';
import { SliderField } from './primitives/SliderField';

const AXES = ['X', 'Y', 'Z'] as const;
const POSITION_RANGE = { min: -10_000, max: 10_000, step: 1 };

export function LightProperties({ light }: { light: SceneLight }) {
  const unit = useUiStore((s) => s.displayUnit);
  const range = convertRange(POSITION_RANGE, unit);
  return (
    <section className="space-y-3" aria-label="Point light properties">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink/45">Point light</h3>
      <label className="flex items-center justify-between text-[12px] text-ink/75">
        Light enabled
        <input
          type="checkbox"
          checked={light.enabled}
          onChange={(event) => editSceneLight(light.id, { enabled: event.target.checked })}
        />
      </label>
      <label className="flex items-center justify-between text-[12px] text-ink/75">
        Light color
        <input
          type="color"
          value={light.color}
          onChange={(event) => editSceneLight(light.id, { color: event.target.value })}
        />
      </label>
      <SliderField
        label="Brightness"
        value={light.intensity}
        min={0}
        max={MAX_LIGHT_INTENSITY}
        step={1}
        unit="cd"
        unitName="candela"
        onChange={(intensity) => editSceneLight(light.id, { intensity })}
      />
      {AXES.map((axis, index) => (
        <SliderField
          key={axis}
          label={`Light ${axis} Position`}
          value={convertedValue(light.position[index]! * 1000, unit)}
          {...range}
          unit={unit}
          unitName={DISPLAY_UNIT_NAMES[unit]}
          onChange={(value) => {
            const position = [...light.position] as SceneLight['position'];
            position[index] = toMm(value, unit) / 1000;
            editSceneLight(light.id, { position });
          }}
        />
      ))}
      <p className="text-[11px] text-ink/50">Switch to Render to preview the lighting.</p>
      <Button variant="danger" onClick={() => deleteSceneLight(light.id)}>Delete light</Button>
    </section>
  );
}
