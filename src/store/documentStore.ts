import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import {
  DEFAULT_COLOR_ID,
  DEFAULT_HARDWARE_FINISH_ID,
  DEFAULT_MATERIAL_ID,
} from '@/domain/catalog';
import type { DocumentSnapshot, FormaDocument, SavedVersion, Transform } from '@/domain/types';

export const DOC_KEYS = [
  'defaultMaterialId',
  'defaultColorId',
  'defaultHardwareFinishId',
  'overrides',
  'customParts',
  'hiddenIds',
  'transforms',
  'groups',
  'lights',
] as const satisfies readonly (keyof DocumentSnapshot)[];

/** An empty scene — geometry enters through explicit library items and cabinets. */
export function createDefaultDocument(): FormaDocument {
  return {
    defaultMaterialId: DEFAULT_MATERIAL_ID,
    defaultColorId: DEFAULT_COLOR_ID,
    defaultHardwareFinishId: DEFAULT_HARDWARE_FINISH_ID,
    overrides: {},
    customParts: [],
    hiddenIds: [],
    transforms: {},
    groups: [],
    lights: [],
    docTitle: 'Untitled Design',
    notes: '',
    versions: [],
    currentVersionId: null,
  };
}

/** Local autosave metadata; never part of a file export or cloud snapshot. */
export type DraftCloudLink = {
  project: string;
  owner: string;
  id: string;
  revision: number;
  title: string;
};

export type DocumentStore = FormaDocument & {
  /** Ephemeral identity of the current locally open design (never serialized). */
  documentEpoch: number;
  cloudLink?: DraftCloudLink;
  /** Replaces the whole undoable slice — used by undo, redo and version restore. */
  replaceSnapshot: (snapshot: DocumentSnapshot) => void;
  setVersions: (versions: SavedVersion[], currentVersionId: string | null) => void;
  setDocTitle: (title: string) => void;
  setNotes: (notes: string) => void;
  hydrate: (doc: FormaDocument, replacement?: { cloudLink?: DraftCloudLink }) => void;
};

export const useDocumentStore = create<DocumentStore>()(
  subscribeWithSelector((set) => ({
    ...createDefaultDocument(),
    documentEpoch: 0,
    replaceSnapshot: (snapshot) => set({ ...snapshot }),
    setVersions: (versions, currentVersionId) => set({ versions, currentVersionId }),
    setDocTitle: (docTitle) => set({ docTitle }),
    setNotes: (notes) => set({ notes }),
    hydrate: (doc, replacement) => set((state) => ({
      ...doc,
      ...(replacement && { documentEpoch: state.documentEpoch + 1, cloudLink: replacement.cloudLink }),
    })),
  })),
);

/** A structural clone of everything undo, autosave and versions must capture. */
export function snapshotDocument(
  state: FormaDocument = useDocumentStore.getState(),
): DocumentSnapshot {
  return {
    defaultMaterialId: state.defaultMaterialId,
    defaultColorId: state.defaultColorId,
    defaultHardwareFinishId: state.defaultHardwareFinishId,
    overrides: structuredClone(state.overrides),
    customParts: structuredClone(state.customParts),
    hiddenIds: [...state.hiddenIds],
    transforms: structuredClone(state.transforms),
    groups: structuredClone(state.groups),
    lights: structuredClone(state.lights),
  };
}

export const IDENTITY_TRANSFORM: Transform = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
  scale: [1, 1, 1],
};
