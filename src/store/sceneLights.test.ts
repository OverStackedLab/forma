import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultDocument, snapshotDocument, useDocumentStore } from './documentStore';
import { clearHistory, undo } from './history';
import { loadFormaText, SCHEMA_VERSION } from './persistence';
import { addSceneLight, deleteSceneLight, editSceneLight } from './sceneLights';
import { useUiStore } from './uiStore';

describe('scene lights', () => {
  beforeEach(() => {
    useDocumentStore.getState().hydrate(createDefaultDocument());
    useUiStore.getState().clearSelection();
    clearHistory();
  });

  it('keeps new lights separate from parts and makes placement undoable', () => {
    addSceneLight([1, 2, 3]);
    const light = useDocumentStore.getState().lights[0]!;
    expect(useUiStore.getState().selectedLightId).toBe(light.id);
    expect(useDocumentStore.getState().customParts).toEqual([]);
    editSceneLight(light.id, { position: [2, 2, 3] });
    expect(snapshotDocument().lights[0]?.position).toEqual([2, 2, 3]);
    expect(undo()).toBe(true);
    expect(snapshotDocument().lights[0]?.position).toEqual([1, 2, 3]);
    deleteSceneLight(light.id);
    expect(useUiStore.getState().selectedLightId).toBeNull();
    expect(snapshotDocument().lights).toEqual([]);
    expect(undo()).toBe(true);
    expect(snapshotDocument().lights).toEqual([light]);
  });

  it('loads older documents with no lights and preserves lights in saved versions', () => {
    const { lights: _lights, ...old } = createDefaultDocument();
    const parse = (doc: unknown) => loadFormaText(JSON.stringify({ schemaVersion: SCHEMA_VERSION, doc }));
    const oldResult = parse(old);
    expect(oldResult.ok && oldResult.doc.lights).toEqual([]);

    addSceneLight([1, 2, 3]);
    const id = useDocumentStore.getState().lights[0]!.id;
    editSceneLight(id, { intensity: 90, enabled: false, color: '#d4af37' });
    const lights = snapshotDocument().lights;
    const version = { id: 'v1', label: 'Version 1', createdAt: 0, doc: snapshotDocument() };
    const restored = parse({ ...old, lights, versions: [version] });
    expect(restored.ok && restored.doc.lights).toEqual(lights);
    expect(restored.ok && restored.doc.versions[0]?.doc.lights).toEqual(lights);
  });

  it('rejects malformed lights and clamps imported values', () => {
    const result = loadFormaText(JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      doc: {
        ...createDefaultDocument(),
        lights: [
          { id: 'invalid', position: [1, 2], intensity: 100, color: '#aabbcc', enabled: true },
          { id: 'valid', position: [11, 2, 3], intensity: 999, color: '#AABBCC', enabled: true },
          { id: 'valid', position: [1, 2, 3], intensity: 1, color: '#000000', enabled: false },
        ],
      },
    }));
    expect(result.ok && result.doc.lights).toEqual([
      { id: 'valid', position: [10, 2, 3], intensity: 500, color: '#aabbcc', enabled: true },
    ]);
  });
});
