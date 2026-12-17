import { clampPipeWallMm } from '@/domain/pipe';
import { DISPLAY_UNITS, type DisplayUnit } from '@/domain/units';
import { isGridSizeM, type GridSizeM } from '@/domain/workspace';
import { isLeftSidebarWidth } from '@/ui/sidebarWidth';
import { loadedGeneratedGroup } from '@/domain/cabinetLifecycle';
import { dividerPositions, MAX_SHELF_COUNT, shelfPositions } from '@/domain/cabinets';
import { DRAWER_DIM_LIMITS, resolveDrawerPresetId } from '@/domain/drawers';
import {
  CUSTOM_PANEL_LIMITS,
  findPanelPreset,
  isColorId,
  isHardwareFinishId,
  isMaterialId,
  isReferenceShape,
  PANEL_PRESETS,
  resolveCabinetPresetId,
} from '@/domain/catalog';
import type {
  CabinetConfig,
  CustomPart,
  DimensionAxis,
  DocumentSnapshot,
  EdgeBandSide,
  FormaDocument,
  Group,
  PartOverride,
  SavedVersion,
  Transform,
} from '@/domain/types';
import { createDefaultDocument, useDocumentStore, type DraftCloudLink } from './documentStore';
import { useUiStore } from './uiStore';
import { normalizeSceneLights } from '@/domain/sceneLights';

// Old clients replace their draft even after failing to read it. Keep their key read-only.
const LEGACY_STORAGE_KEY = 'forma:doc';
const STORAGE_KEY = 'forma:doc:v6';
/** A display preference, not document data — its own key, no schema versioning. */
const DISPLAY_UNIT_KEY = 'forma:displayUnit';
/** Likewise a view setting: which grid the viewport draws, not part of the design. */
const GRID_SIZE_KEY = 'forma:gridSize';
/** Assembly / Library column width. A chrome preference, not document data. */
const LEFT_SIDEBAR_WIDTH_KEY = 'forma:leftSidebarWidth';
/**
 * Schema 5 adopts the KNOXHULT/ASPUDDEN appearance defaults (white panels,
 * matte-black hardware). Schema 4 gives parts explicit manufacturing metadata
 * and world-aligned dimensions. Schema 3 saves are migrated, including their
 * rotated side panels and Y-axis cylinders. Older parametric formats still
 * have no safe mapping onto the empty-canvas designer.
 */
const SCHEMA_VERSION = 6;
const DEBOUNCE_MS = 600;

type Envelope = { schemaVersion: number; doc: FormaDocument };
/** Select the minimum safe reader for the complete design, including checkpoints. */
export function documentEnvelope(doc: FormaDocument): Envelope {
  const needsV6 = (snapshot: DocumentSnapshot) =>
    snapshot.customParts.some(part => part.shape === 'vattudalen' || part.shape === 'pipe');
  const extended = needsV6(doc) || doc.versions.some(version => needsV6(version.doc));
  return { schemaVersion: extended ? SCHEMA_VERSION : 5, doc };
}

type AutosaveEnvelope = Envelope & { cloudLink?: DraftCloudLink };
type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

/** One-time catalog rebrand: replace whatever design defaults were saved. */
function withProductAppearanceDefaults(doc: FormaDocument): FormaDocument {
  const base = createDefaultDocument();
  return {
    ...doc,
    defaultMaterialId: base.defaultMaterialId,
    defaultColorId: base.defaultColorId,
    defaultHardwareFinishId: base.defaultHardwareFinishId,
  };
}

function readSchemaVersion(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

function looksLikeDocument(value: unknown): value is UnknownRecord {
  const record = asRecord(value);
  return Boolean(record && (Array.isArray(record.customParts) || Array.isArray(record.groups)));
}

/** Accepts `{ schemaVersion, doc }`, a string version, `document` as an alias, or a bare doc. */
function coerceEnvelope(raw: unknown): { schemaVersion: number; doc: unknown } | null {
  const record = asRecord(raw);
  if (!record) return null;
  const version = readSchemaVersion(record.schemaVersion);
  const nested = record.doc ?? record.document;
  if ('schemaVersion' in record) {
    return version !== null && looksLikeDocument(nested) ? { schemaVersion: version, doc: nested } : null;
  }
  if (looksLikeDocument(nested)) {
    return { schemaVersion: SCHEMA_VERSION, doc: nested };
  }
  if (looksLikeDocument(record)) {
    return { schemaVersion: SCHEMA_VERSION, doc: record };
  }
  return null;
}

export type FormaLoadFailure = 'empty' | 'invalid-json' | 'unsupported';
export type FormaLoadResult =
  | { ok: true; doc: FormaDocument }
  | { ok: false; reason: FormaLoadFailure };

function parseFormaText(raw: string): { ok: true; value: unknown } | Extract<FormaLoadResult, { ok: false }> {
  const text = raw.replace(/^\uFEFF/, '').trim();
  if (!text) return { ok: false, reason: 'empty' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return { ok: false, reason: 'invalid-json' };
    }
  }
  return { ok: true, value: parsed };
}

/** Parses an imported design without restoring local autosave metadata. */
export function loadFormaText(raw: string): FormaLoadResult {
  const parsed = parseFormaText(raw);
  if (!parsed.ok) return parsed;
  const doc = migrate(parsed.value);
  return doc ? { ok: true, doc } : { ok: false, reason: 'unsupported' };
}

function migrate(raw: unknown): FormaDocument | null {
  const envelope = coerceEnvelope(raw);
  if (!envelope) return null;

  const doc = asRecord(envelope.doc);
  if (hasUnknownShape(doc) || (Array.isArray(doc?.versions)
    && doc.versions.some(version => hasUnknownShape(asRecord(version)?.doc)))) return null;

  switch (envelope.schemaVersion) {
    case SCHEMA_VERSION:
    case 5:
      return normalize(envelope.doc);
    case 4:
      return withProductAppearanceDefaults(normalize(envelope.doc));
    case 3:
      return withProductAppearanceDefaults(normalize(envelope.doc, true));
    default:
      // Older sideboard-shaped saves, or a version we no longer understand.
      return null;
  }
}

function validTuple(value: unknown, length: number): number[] | null {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite)
    ? value as number[]
    : null;
}

const EDGE_BAND_SIDES: readonly EdgeBandSide[] = [
  'w-min', 'w-max', 'h-min', 'h-max', 'd-min', 'd-max',
];

function inferredPreset(label: string) {
  const normalized = label.toLowerCase();
  if (normalized.includes('enhet'))
    return PANEL_PRESETS.find((preset) => preset.id === 'enhet-leg');
  if (normalized.includes('borghamn'))
    return PANEL_PRESETS.find((preset) => preset.id === 'borghamn');
  if (normalized.includes('eneryda') || normalized.includes('handle'))
    return PANEL_PRESETS.find((preset) => preset.id === 'eneryda');
  if (normalized.includes('baggan')) return findPanelPreset('bagganas');
  if (normalized.includes('knob')) return PANEL_PRESETS.find((preset) => preset.id === 'knob');
  if (normalized.includes('fridge') || normalized.includes('freezer'))
    return PANEL_PRESETS.find((preset) => preset.id === 'fridge-600');
  if (normalized.includes('hob') || normalized.includes('matm'))
    return PANEL_PRESETS.find((preset) => preset.id === 'matmassig-590');
  if (normalized.includes('dishwasher'))
    return PANEL_PRESETS.find((preset) => preset.id === 'lagan-dishwasher-600');
  if (normalized.includes('oven') || normalized.includes('horno'))
    return PANEL_PRESETS.find((preset) => preset.id === 'lagan-oven-white-600');
  if (normalized.includes('lagan'))
    return PANEL_PRESETS.find((preset) => preset.id === 'lagan-dishwasher-600');
  if (normalized.includes('axstad'))
    return PANEL_PRESETS.find((preset) => preset.id === 'axstad-glass-400');
  if (normalized.includes('bodbyn') && normalized.includes('glass'))
    return PANEL_PRESETS.find((preset) => preset.id === 'bodbyn-glass-400-400');
  if (normalized.includes('bodbyn') && normalized.includes('drawer'))
    return PANEL_PRESETS.find((preset) => preset.id === 'bodbyn-drawer-600-200');
  if (normalized.includes('bodbyn'))
    return PANEL_PRESETS.find((preset) => preset.id === 'bodbyn-450');
  if (normalized.includes('glass'))
    return PANEL_PRESETS.find((preset) => preset.id === 'axstad-glass-400');
  if (normalized.includes('door')) return PANEL_PRESETS.find((preset) => preset.id === 'door');
  if (normalized.includes('back')) return PANEL_PRESETS.find((preset) => preset.id === 'back');
  if (normalized.includes('divider')) return PANEL_PRESETS.find((preset) => preset.id === 'divider');
  if (normalized.includes('side')) return PANEL_PRESETS.find((preset) => preset.id === 'flat');
  if (normalized.includes('shelf')) return PANEL_PRESETS.find((preset) => preset.id === 'shelf');
  return undefined;
}

const FILE_SHAPES = new Set<string>([
  'box',
  'cylinder',
  'pipe',
  'bagganas',
  'eneryda-knob',
  'eneryda',
  'borghamn',
  'enhet-leg',
  'glass-door',
  'bodbyn-door',
  'bodbyn-glass',
  'bodbyn-muntin-glass',
  'bodbyn-eight-pane-glass',
  'fridge',
  'vattudalen',
  'hob',
  'dishwasher',
  'oven',
]);
function isPanelShape(value: unknown): value is CustomPart['shape'] {
  return typeof value === 'string' && FILE_SHAPES.has(value);
}

function hasUnknownShape(snapshot: unknown): boolean {
  const parts = asRecord(snapshot)?.customParts;
  return Array.isArray(parts) && parts.some(part => {
    const shape = asRecord(part)?.shape;
    return typeof shape === 'string' && !isPanelShape(shape);
  });
}

function normalizePart(value: unknown): CustomPart | null {
  const part = asRecord(value);
  if (!part || typeof part.id !== 'string' || !part.id || typeof part.label !== 'string') return null;
  if (!isPanelShape(part.shape)) return null;
  const clampDimension = (axis: 'w' | 'h' | 'd') => {
    const raw = part[axis];
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null;
    const limits = CUSTOM_PANEL_LIMITS[axis];
    return Math.min(limits.max, Math.max(limits.min, raw));
  };
  const w = clampDimension('w');
  const h = clampDimension('h');
  const d = clampDimension('d');
  if (w === null || h === null || d === null) return null;
  const thicknessAxis = part.thicknessAxis;
  const validAxis = thicknessAxis === 'w' || thicknessAxis === 'h' || thicknessAxis === 'd';
  const label = part.label.trim() || 'Untitled Part';
  const explicitPreset = typeof part.presetId === 'string' ? findPanelPreset(part.presetId) : undefined;
  const preset = explicitPreset ?? inferredPreset(label);
  // Prefer the catalog shape so older BAGGANÄS saves (stored as cylinder) pick up the disc profile.
  const shape = explicitPreset?.shape ?? part.shape;
  const category =
    part.category === 'panel' || part.category === 'front' || part.category === 'hardware'
      ? part.category
      : preset?.category ?? (shape === 'cylinder' || shape === 'bagganas' || shape === 'eneryda-knob' || shape === 'eneryda' || shape === 'borghamn' || shape === 'enhet-leg' ? 'hardware' : 'panel');
  const reference = isReferenceShape({ shape, presetId: explicitPreset?.id });
  const grainAxis = reference ? null :
    part.grainAxis === 'w' || part.grainAxis === 'h' || part.grainAxis === 'd'
      ? part.grainAxis
      : category === 'hardware'
        ? null
        : preset?.grainAxis ?? 'w';
  const edgeBanding = Array.isArray(part.edgeBanding)
    ? [...new Set(part.edgeBanding.filter((edge): edge is EdgeBandSide =>
        typeof edge === 'string' && (EDGE_BAND_SIDES as readonly string[]).includes(edge),
      ))]
    : [...(preset?.edgeBanding ?? [])];
  return {
    id: part.id,
    label,
    category,
    presetId: explicitPreset?.id,
    bomLabel: typeof part.bomLabel === 'string' && part.bomLabel.trim() ? part.bomLabel : undefined,
    w,
    h: shape === 'pipe' ? w : h,
    d,
    shape,
    ...(shape === 'pipe' ? { wallMm: clampPipeWallMm(w, part.wallMm) } : {}),
    thicknessAxis: reference || category === 'hardware' || shape === 'cylinder' || shape === 'bagganas' || shape === 'eneryda-knob' || shape === 'eneryda' || shape === 'borghamn' || shape === 'enhet-leg'
      ? null
      : validAxis ? thicknessAxis as DimensionAxis : undefined,
    grainAxis,
    edgeBanding,
  };
}

function multiplyQuaternion(
  a: Transform['quaternion'],
  b: Transform['quaternion'],
): Transform['quaternion'] {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Converts schema-3 local-axis parts to the world-axis convention. */
function normalizeLegacyAxes(part: CustomPart, transform: Transform): void {
  if (part.shape === 'cylinder') {
    [part.h, part.d] = [part.d, part.h];
    [transform.scale[1], transform.scale[2]] = [transform.scale[2], transform.scale[1]];
    transform.quaternion = multiplyQuaternion(
      transform.quaternion,
      [-Math.SQRT1_2, 0, 0, Math.SQRT1_2],
    );
    return;
  }
  if (!/(side|divider)/i.test(part.label)) return;
  [part.w, part.d] = [part.d, part.w];
  [transform.scale[0], transform.scale[2]] = [transform.scale[2], transform.scale[0]];
  part.thicknessAxis = 'w';
  part.grainAxis = 'h';
  part.edgeBanding = ['d-max'];
  transform.quaternion = multiplyQuaternion(
    transform.quaternion,
    [0, -Math.SQRT1_2, 0, Math.SQRT1_2],
  );
}

function normalizeTransform(value: unknown): Transform | null {
  const transform = asRecord(value);
  if (!transform) return null;
  const rawPosition = validTuple(transform.position, 3);
  const rawQuaternion = validTuple(transform.quaternion, 4);
  const rawScale = validTuple(transform.scale, 3);
  if (!rawPosition || !rawQuaternion || !rawScale) return null;
  const position = rawPosition.map((v) => Math.min(10, Math.max(-10, v))) as Transform['position'];
  const qLength = Math.hypot(...rawQuaternion);
  const quaternion: Transform['quaternion'] = qLength > 1e-8
    ? rawQuaternion.map((v) => v / qLength) as Transform['quaternion']
    : [0, 0, 0, 1];
  const scale = rawScale.map((v) => Math.min(100, Math.max(0.001, v))) as Transform['scale'];
  return { position, quaternion, scale };
}

function normalizeSnapshot(value: unknown, legacyAxes = false): DocumentSnapshot {
  const base = createDefaultDocument();
  const doc = asRecord(value) ?? {};
  const seenIds = new Set<string>();
  const customParts = (Array.isArray(doc.customParts) ? doc.customParts : [])
    .map(normalizePart)
    .filter((part): part is CustomPart => {
      if (!part || seenIds.has(part.id)) return false;
      seenIds.add(part.id);
      return true;
    });
  const liveIds = new Set(customParts.map((part) => part.id));

  const transforms: DocumentSnapshot['transforms'] = {};
  const rawTransforms = asRecord(doc.transforms);
  for (const [index, part] of customParts.entries()) {
    transforms[part.id] = normalizeTransform(rawTransforms?.[part.id]) ?? {
      position: [index * 0.1, part.h / 2000, 0],
      quaternion: [0, 0, 0, 1],
      scale: [1, 1, 1],
    };
    if (legacyAxes) normalizeLegacyAxes(part, transforms[part.id]!);
  }

  const overrides: DocumentSnapshot['overrides'] = {};
  const rawOverrides = asRecord(doc.overrides);
  for (const id of liveIds) {
    const raw = asRecord(rawOverrides?.[id]);
    if (!raw) continue;
    const override: PartOverride = {};
    if (typeof raw.material === 'string' && isMaterialId(raw.material)) override.material = raw.material;
    if (typeof raw.color === 'string' && isColorId(raw.color)) override.color = raw.color;
    if (override.material || override.color) overrides[id] = override;
  }

  const occupied = new Set<string>();
  const groups: Group[] = [];
  for (const value of Array.isArray(doc.groups) ? doc.groups : []) {
    const raw = asRecord(value);
    if (!raw || typeof raw.id !== 'string' || typeof raw.label !== 'string') continue;
    const partIds = Array.isArray(raw.partIds)
      ? [...new Set(raw.partIds.filter((id): id is string => typeof id === 'string' && liveIds.has(id)))]
          .filter((id) => !occupied.has(id))
      : [];
    if (partIds.length < 2) continue;
    partIds.forEach((id) => occupied.add(id));
    const label = raw.label.trim() || 'Group';
    const rawCabinet = asRecord(raw.cabinet);
    let cabinet: CabinetConfig | undefined;
    const dimensionsValid = rawCabinet &&
      typeof rawCabinet.width === 'number' && Number.isFinite(rawCabinet.width) &&
      typeof rawCabinet.height === 'number' && Number.isFinite(rawCabinet.height) &&
      typeof rawCabinet.depth === 'number' && Number.isFinite(rawCabinet.depth) &&
      typeof rawCabinet.shelfCount === 'number' && Number.isInteger(rawCabinet.shelfCount);
    if (dimensionsValid) {
      const height = Math.min(3000, Math.max(100, rawCabinet.height as number));
      const width = Math.min(3000, Math.max(100, rawCabinet.width as number));
      const shelfPositionsMm = Array.isArray(rawCabinet.shelfPositionsMm)
        ? shelfPositions({
            height,
            shelfCount: 0,
            shelfPositionsMm: rawCabinet.shelfPositionsMm.filter(
              (y): y is number => typeof y === 'number' && Number.isFinite(y),
            ),
          })
        : undefined;
      const dividerPositionsMm = Array.isArray(rawCabinet.dividerPositionsMm)
        ? dividerPositions({
            width,
            dividerPositionsMm: rawCabinet.dividerPositionsMm.filter(
              (x): x is number => typeof x === 'number' && Number.isFinite(x),
            ),
          })
        : undefined;
      cabinet = {
        presetId: resolveCabinetPresetId(
          typeof rawCabinet.presetId === 'string' ? rawCabinet.presetId : undefined,
        ),
        width,
        height,
        depth: Math.min(1500, Math.max(100, rawCabinet.depth as number)),
        shelfCount: shelfPositionsMm?.length
          ? shelfPositionsMm.length
          : Math.min(MAX_SHELF_COUNT, Math.max(0, rawCabinet.shelfCount as number)),
        shelfPositionsMm: shelfPositionsMm?.length ? shelfPositionsMm : undefined,
        dividerPositionsMm: dividerPositionsMm?.length ? dividerPositionsMm : undefined,
      };
    }
    const rawDrawer = asRecord(raw.drawer);
    const drawerDimensionsValid = rawDrawer &&
      typeof rawDrawer.width === 'number' && Number.isFinite(rawDrawer.width) &&
      typeof rawDrawer.height === 'number' && Number.isFinite(rawDrawer.height) &&
      typeof rawDrawer.depth === 'number' && Number.isFinite(rawDrawer.depth);
    const drawer = drawerDimensionsValid
      ? {
          presetId: resolveDrawerPresetId(
            typeof rawDrawer.presetId === 'string' ? rawDrawer.presetId : undefined,
          ),
          width: Math.min(DRAWER_DIM_LIMITS.width.max, Math.max(DRAWER_DIM_LIMITS.width.min, rawDrawer.width as number)),
          height: Math.min(DRAWER_DIM_LIMITS.height.max, Math.max(DRAWER_DIM_LIMITS.height.min, rawDrawer.height as number)),
          depth: Math.min(DRAWER_DIM_LIMITS.depth.max, Math.max(DRAWER_DIM_LIMITS.depth.min, rawDrawer.depth as number)),
        }
      : undefined;
    const loaded = loadedGeneratedGroup({
      label,
      partIds,
      parts: customParts,
      cabinet,
      drawer,
      legacyAxes,
    });
    loaded.parts.forEach((part, index) => {
      customParts[index] = part;
    });
    groups.push({
      id: raw.id,
      label,
      partIds,
      cabinet: loaded.cabinet,
      drawer: loaded.drawer,
    });
  }

  return {
    defaultMaterialId:
      typeof doc.defaultMaterialId === 'string' && isMaterialId(doc.defaultMaterialId)
        ? doc.defaultMaterialId
        : base.defaultMaterialId,
    defaultColorId:
      typeof doc.defaultColorId === 'string' && isColorId(doc.defaultColorId)
        ? doc.defaultColorId
        : base.defaultColorId,
    defaultHardwareFinishId:
      typeof doc.defaultHardwareFinishId === 'string' && isHardwareFinishId(doc.defaultHardwareFinishId)
        ? doc.defaultHardwareFinishId
        : base.defaultHardwareFinishId,
    overrides,
    customParts,
    hiddenIds: Array.isArray(doc.hiddenIds)
      ? [...new Set(doc.hiddenIds.filter((id): id is string => typeof id === 'string' && liveIds.has(id)))]
      : [],
    transforms,
    groups,
    lights: normalizeSceneLights(doc.lights),
  };
}

/** Guards against a hand-edited or partially-written payload. */
function normalize(value: unknown, legacyAxes = false): FormaDocument {
  const base = createDefaultDocument();
  const raw = asRecord(value) ?? {};
  const snapshot = normalizeSnapshot(raw, legacyAxes);
  const versions: SavedVersion[] = [];
  for (const value of Array.isArray(raw.versions) ? raw.versions : []) {
    const version = asRecord(value);
    if (
      !version ||
      typeof version.id !== 'string' ||
      typeof version.label !== 'string' ||
      typeof version.createdAt !== 'number' ||
      !Number.isFinite(version.createdAt)
    ) continue;
    versions.push({
      id: version.id,
      label: version.label,
      createdAt: version.createdAt,
      doc: normalizeSnapshot(version.doc, legacyAxes),
      ...(typeof version.notes === 'string' ? { notes: version.notes } : {}),
    });
  }
  const currentVersionId =
    typeof raw.currentVersionId === 'string' && versions.some((version) => version.id === raw.currentVersionId)
      ? raw.currentVersionId
      : null;
  return {
    ...snapshot,
    docTitle: typeof raw.docTitle === 'string' && raw.docTitle.trim() ? raw.docTitle : base.docTitle,
    // Optional field: documents saved before notes existed load with none.
    notes: typeof raw.notes === 'string' ? raw.notes : base.notes,
    versions,
    currentVersionId,
  };
}

function readCloudLink(value: unknown): DraftCloudLink | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const { project, owner, id, revision, title } = record;
  if (typeof project !== 'string' || !project || typeof owner !== 'string' || !owner
    || typeof id !== 'string' || !id || typeof title !== 'string'
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) return undefined;
  return { project, owner, id, revision, title };
}

export function loadDocument(): { doc: FormaDocument; cloudLink?: DraftCloudLink } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = parseFormaText(raw);
    if (!parsed.ok) return null;
    const doc = migrate(parsed.value);
    if (!doc) return null;
    return { doc, cloudLink: readCloudLink(asRecord(parsed.value)?.cloudLink) };
  } catch {
    return null;
  }
}

// Revalidate external changes before replacing a draft. A newer or unreadable
// payload must survive even if startup opened an empty editor.
let lastReadableDraft: string | null = null;
function write(doc: FormaDocument, cloudLink?: DraftCloudLink): void {
  const ui = useUiStore.getState();
  try {
    const previous = localStorage.getItem(STORAGE_KEY);
    if (previous !== null && previous !== lastReadableDraft && !loadFormaText(previous).ok) {
      ui.setSaveStatus('error');
      return;
    }
    const envelope: AutosaveEnvelope = { ...documentEnvelope(doc), cloudLink };
    const serialized = JSON.stringify(envelope);
    localStorage.setItem(STORAGE_KEY, serialized);
    lastReadableDraft = serialized;
    ui.setSaveStatus('saved', Date.now());
  } catch {
    // Quota exceeded, private-mode restrictions, or serialization failure.
    ui.setSaveStatus('error');
  }
}

/**
 * Debounced autosave. Returns an unsubscribe function. The status bar reports
 * the real result — in the prototype "Autosaved" was hardcoded text.
 */
export function startAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const unsubscribe = useDocumentStore.subscribe((state) => {
    useUiStore.getState().setSaveStatus('saving');
    clearTimeout(timer);
    timer = setTimeout(() => write(stripActions(state), state.cloudLink), DEBOUNCE_MS);
  });

  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    const state = useDocumentStore.getState();
    write(stripActions(state), state.cloudLink);
  };
  window.addEventListener('beforeunload', flush);

  return () => {
    clearTimeout(timer);
    window.removeEventListener('beforeunload', flush);
    unsubscribe();
  };
}

/** The store carries its own action functions; only the data is persisted. */
function stripActions(state: FormaDocument & Record<string, unknown>): FormaDocument {
  return {
    defaultMaterialId: state.defaultMaterialId,
    defaultColorId: state.defaultColorId,
    defaultHardwareFinishId: state.defaultHardwareFinishId,
    overrides: state.overrides,
    customParts: state.customParts,
    hiddenIds: state.hiddenIds,
    transforms: state.transforms,
    groups: state.groups,
    lights: state.lights,
    docTitle: state.docTitle,
    notes: state.notes,
    versions: state.versions,
    currentVersionId: state.currentVersionId,
  };
}

export function loadDisplayUnit(): DisplayUnit | null {
  try {
    const raw = localStorage.getItem(DISPLAY_UNIT_KEY);
    return (DISPLAY_UNITS as readonly string[]).includes(raw ?? '') ? (raw as DisplayUnit) : null;
  } catch {
    return null;
  }
}

/** Saves immediately — a deliberate, rare toggle, not a per-keystroke stream. */
export function startDisplayUnitSync(): () => void {
  return useUiStore.subscribe(
    (s) => s.displayUnit,
    (unit) => {
      try {
        localStorage.setItem(DISPLAY_UNIT_KEY, unit);
      } catch {
        // Quota exceeded or private-mode restrictions — the preference just
        // won't survive a reload; nothing else depends on it succeeding.
      }
    },
  );
}

/** Null rather than the default for an unknown value, so App can skip the setter entirely. */
export function loadGridSize(): GridSizeM | null {
  try {
    const raw = localStorage.getItem(GRID_SIZE_KEY);
    if (raw === null) return null;
    const value = Number(raw);
    // Reject corrupt or out-of-range preferences rather than loading them unchecked.
    return isGridSizeM(value) ? value : null;
  } catch {
    return null;
  }
}

/** Saves immediately — a deliberate, rare change, like the display unit. */
export function startGridSizeSync(): () => void {
  return useUiStore.subscribe(
    (s) => s.gridSizeM,
    (size) => {
      try {
        localStorage.setItem(GRID_SIZE_KEY, String(size));
      } catch {
        // Same rationale as the display-unit sync: the preference just won't
        // survive a reload, and nothing else depends on it succeeding.
      }
    },
  );
}

/** Null rather than the default for an unknown value, so App can skip the setter. */
export function loadLeftSidebarWidth(): number | null {
  try {
    const raw = localStorage.getItem(LEFT_SIDEBAR_WIDTH_KEY);
    if (raw === null) return null;
    const value = Number(raw);
    return isLeftSidebarWidth(value) ? value : null;
  } catch {
    return null;
  }
}

/** Saves on each committed width — the drag handle writes the same integer many times. */
export function startLeftSidebarWidthSync(): () => void {
  return useUiStore.subscribe(
    (s) => s.leftSidebarWidth,
    (width) => {
      try {
        localStorage.setItem(LEFT_SIDEBAR_WIDTH_KEY, String(width));
      } catch {
        // Same rationale as the other chrome prefs: a failed write only
        // means the width will not survive a reload.
      }
    },
  );
}

export { SCHEMA_VERSION, STORAGE_KEY, migrate, normalize };
