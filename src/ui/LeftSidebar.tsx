import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { BASIC_SHAPE_PRESETS, CABINET_PRESETS, isAppliancePreset, isBasicShapePreset, PANEL_PRESETS } from '@/domain/catalog';
import { DRAWER_PRESETS } from '@/domain/drawers';
import { groupInclusion } from '@/domain/parts';
import type { Group, PanelPreset, PartSpec } from '@/domain/types';
import {
  addCustomPanel,
  addCabinetPreset,
  addDrawerPreset,
  renameGroup,
  renamePart,
  reorderGroups,
  selectAll,
  selectGroup,
  toggleGroupSelection,
  togglePartVisibility,
  toggleGroupVisibility,
} from '@/store/actions';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { libraryDescriptionInCm } from './format';
import {
  DEFAULT_LEFT_SIDEBAR_WIDTH,
  LEFT_SIDEBAR_WIDTH_LIMITS,
} from './sidebarWidth';
import { Icon } from './primitives/Icon';
import { InlineRename } from './primitives/InlineRename';
import { OptionCard } from './primitives/OptionCard';
import { UnderlineTabs } from './primitives/UnderlineTabs';
import { usePartSpecs } from './useSelection';

const TABS = [
  { id: 'assembly', label: 'Assembly' },
  { id: 'library', label: 'Library' },
] as const;

export function LeftSidebar() {
  const leftTab = useUiStore((s) => s.leftTab);
  const setLeftTab = useUiStore((s) => s.setLeftTab);
  const width = useUiStore((s) => s.leftSidebarWidth);

  return (
    <aside
      aria-label="Assembly and Library"
      className="relative flex min-h-0 min-w-0 flex-none flex-col border-r border-hairline bg-panel"
      style={{ width }}
    >
      <UnderlineTabs tabs={TABS} value={leftTab} onChange={setLeftTab} ariaLabel="Left panel" />
      {leftTab === 'assembly' ? <AssemblyTree /> : <LibraryPanel />}
      <LeftSidebarResizeHandle width={width} />
    </aside>
  );
}

function LeftSidebarResizeHandle({ width }: { width: number }) {
  const setLeftSidebarWidth = useUiStore((s) => s.setLeftSidebarWidth);
  const dragging = useRef(false);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    const aside = e.currentTarget.parentElement;
    if (!aside) return;
    setLeftSidebarWidth(e.clientX - aside.getBoundingClientRect().left);
  }

  function endDrag(e: PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    dragging.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setLeftSidebarWidth(width - 16);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setLeftSidebarWidth(width + 16);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setLeftSidebarWidth(LEFT_SIDEBAR_WIDTH_LIMITS.min);
    } else if (e.key === 'End') {
      e.preventDefault();
      setLeftSidebarWidth(LEFT_SIDEBAR_WIDTH_LIMITS.max);
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize Assembly and Library panel"
      aria-valuemin={LEFT_SIDEBAR_WIDTH_LIMITS.min}
      aria-valuemax={LEFT_SIDEBAR_WIDTH_LIMITS.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => setLeftSidebarWidth(DEFAULT_LEFT_SIDEBAR_WIDTH)}
      onKeyDown={onKeyDown}
      className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none hover:bg-select/25 focus-visible:bg-select/25"
    />
  );
}

type TreeItem =
  | { kind: 'part'; spec: PartSpec }
  | { kind: 'group'; group: Group; members: PartSpec[] };

/** Groups in document order, then leftover loose parts. */
function buildTreeItems(specs: readonly PartSpec[], groups: readonly Group[]): TreeItem[] {
  const specById = new Map(specs.map((spec) => [spec.id, spec]));
  const grouped = new Set(groups.flatMap((group) => group.partIds));
  const items: TreeItem[] = [];
  for (const group of groups) {
    const members = group.partIds
      .map((id) => specById.get(id))
      .filter((spec): spec is PartSpec => Boolean(spec));
    if (members.length) items.push({ kind: 'group', group, members });
  }
  for (const spec of specs) {
    if (!grouped.has(spec.id)) items.push({ kind: 'part', spec });
  }
  return items;
}

/** Every part appears individually or inside a saved/generated group. */
function AssemblyTree() {
  const specs = usePartSpecs();
  const groups = useDocumentStore((s) => s.groups);
  const selectedPartIds = useUiStore((s) => s.selectedPartIds);
  const setSelection = useUiStore((s) => s.setSelection);
  const toggleSelection = useUiStore((s) => s.toggleSelection);
  const clearSelection = useUiStore((s) => s.clearSelection);
  const hiddenIds = useDocumentStore((s) => s.hiddenIds);
  const setLeftTab = useUiStore((s) => s.setLeftTab);

  const hidden = new Set(hiddenIds);
  const selected = new Set(selectedPartIds);
  const items = useMemo(() => buildTreeItems(specs, groups), [specs, groups]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; place: 'before' | 'after' } | null>(null);
  const groupItems = items.filter((item) => item.kind === 'group');
  const canReorder = groupItems.length > 1;

  return (
    <>
      <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
        <span className="font-mono text-[10.5px] text-ink/45">
          {selectedPartIds.length ? `${selectedPartIds.length} selected` : `${specs.length} parts`}
        </span>
        {specs.length > 0 && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              className="text-[11px] font-semibold text-select"
              onClick={selectAll}
            >
              Select All
            </button>
            {selectedPartIds.length > 0 && (
              <button
                type="button"
                className="text-[11px] font-semibold text-ink/50"
                onClick={clearSelection}
              >
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      <div role="tree" aria-label="Assembly" className="flex-1 overflow-y-auto px-1.5 py-2.5">
        {specs.length === 0 && (
          <p className="px-2 py-4 text-[11px] leading-relaxed text-ink/35">
            No parts yet.{' '}
            <button
              type="button"
              className="text-select underline-offset-2 hover:underline"
              onClick={() => setLeftTab('library')}
            >
              Insert one from the Library
            </button>{' '}
            to get started.
          </p>
        )}

        <LightRows />

        {items.map((item) =>
          item.kind === 'part' ? (
            <PartRow
              key={item.spec.id}
              spec={item.spec}
              isSelected={selected.has(item.spec.id)}
              isVisible={!hidden.has(item.spec.id)}
              onClick={(additive) =>
                additive ? toggleSelection(item.spec.id) : setSelection([item.spec.id])
              }
            />
          ) : (
            <GroupRow
              key={item.group.id}
              group={item.group}
              members={item.members}
              selectedPartIds={selectedPartIds}
              hidden={hidden}
              canReorder={canReorder}
              dropPlace={drop?.id === item.group.id ? drop.place : null}
              onToggleMember={(id, additive) =>
                additive ? toggleSelection(id) : setSelection([id])
              }
              onDragStart={() => setDragId(item.group.id)}
              onDragOver={(place) => {
                if (dragId && dragId !== item.group.id) setDrop({ id: item.group.id, place });
              }}
              onDrop={(place) => {
                if (dragId) reorderGroups(dragId, item.group.id, place);
                setDragId(null);
                setDrop(null);
              }}
              onDragEnd={() => {
                setDragId(null);
                setDrop(null);
              }}
            />
          ),
        )}
      </div>
    </>
  );
}

function LightRows() {
  const lights = useDocumentStore((s) => s.lights);
  const selected = useUiStore((s) => s.selectedLightId);
  const select = useUiStore((s) => s.selectLight);
  if (!lights.length) return null;

  return (
    <div role="group" aria-label="Scene lights" className="mb-2 border-b border-hairline pb-2">
      {lights.map((light, index) => (
        <button
          key={light.id}
          type="button"
          role="treeitem"
          aria-selected={selected === light.id}
          className={`block w-full rounded px-2 py-1.5 text-left text-[11px] ${selected === light.id ? 'bg-select/15 text-select' : 'text-ink/70 hover:text-ink'}`}
          onClick={() => select(light.id)}
        >
          Point light {index + 1}
          {!light.enabled && <span className="ml-1 text-ink/40">(off)</span>}
        </button>
      ))}
    </div>
  );
}

function PartRow({
  spec,
  isSelected,
  isVisible,
  indent = false,
  onClick,
}: {
  spec: PartSpec;
  isSelected: boolean;
  isVisible: boolean;
  indent?: boolean;
  onClick: (additive: boolean) => void;
}) {
  return (
    <div
      role="treeitem"
      aria-selected={isSelected}
      tabIndex={0}
      onClick={(e) => onClick(e.shiftKey || e.metaKey || e.ctrlKey)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(false);
        }
      }}
      className={`flex h-7 cursor-pointer items-center gap-2 rounded-md pr-2.5 text-[12.5px] ${
        indent ? 'pl-6' : 'pl-2.5'
      } ${isSelected ? 'bg-select/16 text-ink' : 'text-ink/75 hover:bg-white/4'}`}
    >
      <InlineRename
        value={spec.label}
        onRename={(v) => renamePart(spec.id, v)}
        ariaLabel={`Rename ${spec.label}`}
        className="min-w-0 flex-1 truncate"
        inputClassName="min-w-0 flex-1 rounded-[4px] border border-select bg-input px-1 text-[12.5px] text-ink outline-none"
      />
      <button
        type="button"
        aria-pressed={!isVisible}
        aria-label={`${isVisible ? 'Hide' : 'Show'} ${spec.label}`}
        // Must not bubble, or toggling visibility changes selection.
        onClick={(e) => {
          e.stopPropagation();
          togglePartVisibility(spec.id);
        }}
        className={`flex h-5 w-5 flex-none items-center justify-center ${
          isVisible ? 'text-ink/55' : 'text-ink/20'
        }`}
      >
        <Icon name={isVisible ? 'visibility' : 'visibility_off'} size={15} />
      </button>
    </div>
  );
}

function GroupRow({
  group,
  members,
  selectedPartIds,
  hidden,
  canReorder,
  dropPlace,
  onToggleMember,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  group: Group;
  members: PartSpec[];
  selectedPartIds: readonly string[];
  hidden: Set<string>;
  canReorder: boolean;
  dropPlace: 'before' | 'after' | null;
  onToggleMember: (id: string, additive: boolean) => void;
  onDragStart: () => void;
  onDragOver: (place: 'before' | 'after') => void;
  onDrop: (place: 'before' | 'after') => void;
  onDragEnd: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const selected = new Set(selectedPartIds);
  const inclusion = groupInclusion(group.partIds, selectedPartIds);
  const allSelected = inclusion === 'all';
  const anyVisible = group.partIds.some((id) => !hidden.has(id));

  return (
    <div>
      <div
        role="treeitem"
        aria-selected={allSelected}
        aria-expanded={expanded}
        tabIndex={0}
        onClick={(e) => {
          if (e.shiftKey || e.metaKey || e.ctrlKey) toggleGroupSelection(group.id);
          else selectGroup(group.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectGroup(group.id);
          }
        }}
        onDragOver={(e) => {
          if (!canReorder) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          onDragOver(e.clientY < rect.top + rect.height / 2 ? 'before' : 'after');
        }}
        onDrop={(e) => {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          onDrop(e.clientY < rect.top + rect.height / 2 ? 'before' : 'after');
        }}
        className={`flex h-7 cursor-pointer items-center gap-1 rounded-md pr-2.5 pl-1 text-[12.5px] font-semibold ${
          allSelected ? 'bg-select/16 text-ink' : 'text-ink/85 hover:bg-white/4'
        } ${
          dropPlace === 'before'
            ? 'border-t-2 border-select'
            : dropPlace === 'after'
              ? 'border-b-2 border-select'
              : ''
        }`}
      >
        {canReorder && (
          <div
            draggable
            role="button"
            aria-label={`Reorder ${group.label}`}
            title="Drag to reorder"
            onClick={(e) => e.stopPropagation()}
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', group.id);
              e.dataTransfer.effectAllowed = 'move';
              onDragStart();
            }}
            onDragEnd={onDragEnd}
            className="flex h-5 w-5 flex-none cursor-grab items-center justify-center text-ink/35 active:cursor-grabbing"
          >
            <Icon name="grip" size={14} />
          </div>
        )}
        <button
          type="button"
          aria-label={expanded ? 'Collapse group' : 'Expand group'}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
          className="flex h-5 w-5 flex-none items-center justify-center text-[16px] leading-none text-ink/55"
        >
          {expanded ? '▾' : '▸'}
        </button>
        <InlineRename
          value={group.label}
          onRename={(v) => renameGroup(group.id, v)}
          ariaLabel={`Rename ${group.label}`}
          className="min-w-0 flex-1 truncate"
          inputClassName="min-w-0 flex-1 rounded-[4px] border border-select bg-input px-1 text-[12.5px] font-semibold text-ink outline-none"
        />
        <span className="font-mono text-[10.5px] text-ink/35">{group.partIds.length}</span>
        <button
          type="button"
          aria-pressed={!anyVisible}
          aria-label={`${anyVisible ? 'Hide' : 'Show'} ${group.label}`}
          onClick={(e) => {
            e.stopPropagation();
            toggleGroupVisibility(group.id);
          }}
          className={`flex h-5 w-5 flex-none items-center justify-center ${
            anyVisible ? 'text-ink/55' : 'text-ink/20'
          }`}
        >
          <Icon name={anyVisible ? 'visibility' : 'visibility_off'} size={15} />
        </button>
      </div>

      {expanded &&
        members.map((spec) => (
          <PartRow
            key={spec.id}
            spec={spec}
            indent
            isSelected={selected.has(spec.id)}
            isVisible={!hidden.has(spec.id)}
            onClick={(additive) => onToggleMember(spec.id, additive)}
          />
        ))}
    </div>
  );
}

function LibrarySection({
  title,
  presets,
}: {
  title: string;
  presets: readonly PanelPreset[];
}) {
  return (
    <div>
      <h3 className="mb-2 text-[11px] font-semibold tracking-[.04em] text-ink/45 uppercase">
        {title}
      </h3>
      <div className="grid grid-cols-2 gap-1.5">
        {presets.map((preset) => (
          <OptionCard
            key={preset.id}
            label={preset.label}
            description={libraryDescriptionInCm(preset.description)}
            icon={preset.icon}
            dragPayload={`panel:${preset.id}`}
            onClick={() => addCustomPanel(preset.id)}
          />
        ))}
      </div>
    </div>
  );
}

/** Library entry point for cabinet assemblies, panels, fronts and hardware. */
function LibraryPanel() {
  const countertops = PANEL_PRESETS.filter((preset) =>
    preset.id.startsWith('countertop-'),
  );
  const panels = PANEL_PRESETS.filter(
    (preset) => preset.category === 'panel' && !preset.id.startsWith('countertop-') && !isBasicShapePreset(preset),
  );
  const fronts = PANEL_PRESETS.filter(
    (preset) => preset.category === 'front' && preset.id !== 'door',
  );
  const appliances = PANEL_PRESETS.filter(isAppliancePreset);
  const hardware = PANEL_PRESETS.filter(
    (preset) => preset.category === 'hardware' && !isAppliancePreset(preset),
  );
  const isEmpty =
    CABINET_PRESETS.length === 0 &&
    DRAWER_PRESETS.length === 0 &&
    PANEL_PRESETS.length === 0;

  if (isEmpty) {
    return (
      <div className="flex flex-col gap-3 overflow-y-auto px-3 py-3.5">
        <p className="text-[12px] leading-relaxed text-ink/45">
          The library is empty while the catalog is rebuilt. New cabinets, panels,
          fronts and hardware will show up here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[18px] overflow-y-auto px-3 py-3.5">
      {CABINET_PRESETS.length > 0 && (
        <div>
          <h3 className="mb-2 text-[11px] font-semibold tracking-[.04em] text-ink/45 uppercase">
            Cabinets
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {CABINET_PRESETS.map((preset) => (
              <OptionCard
                key={preset.id}
                label={preset.label}
                description={libraryDescriptionInCm(
                  `${preset.width}×${preset.height}×${preset.depth} mm`,
                )}
                icon={preset.icon}
                dragPayload={`cabinet:${preset.id}`}
                onClick={() => addCabinetPreset(preset.id)}
              />
            ))}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-ink/30">
            Standard METOD cabinet sizes. Heights exclude legs and worktops.
          </p>
        </div>
      )}

      {DRAWER_PRESETS.length > 0 && (
        <div>
          <h3 className="mb-2 text-[11px] font-semibold tracking-[.04em] text-ink/45 uppercase">
            Drawer Boxes
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {DRAWER_PRESETS.map((preset) => (
              <OptionCard
                key={preset.id}
                label={preset.label}
                description={libraryDescriptionInCm(preset.description)}
                icon={preset.icon}
                dragPayload={`drawer:${preset.id}`}
                onClick={() => addDrawerPreset(preset.id)}
              />
            ))}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-ink/30">
            MAXIMERA medium boxes for 15" SEKTION depth. AXSTAD fronts are added
            separately.
          </p>
        </div>
      )}

      <LibrarySection title="Basic Shapes" presets={BASIC_SHAPE_PRESETS} />
      {countertops.length > 0 && (
        <LibrarySection title="Countertops" presets={countertops} />
      )}
      {panels.length > 0 && <LibrarySection title="Panels" presets={panels} />}
      {fronts.length > 0 && <LibrarySection title="Fronts" presets={fronts} />}
      {appliances.length > 0 && <LibrarySection title="Appliances" presets={appliances} />}
      {hardware.length > 0 && <LibrarySection title="Hardware" presets={hardware} />}

      <p className="text-[11px] leading-relaxed text-ink/35">
        Click an item to add it to the scene, or drag it onto the viewport.
      </p>
    </div>
  );
}
