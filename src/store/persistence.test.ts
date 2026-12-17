import { describe, expect, it } from 'vitest';
import { createDefaultDocument } from './documentStore';
import { documentEnvelope, loadFormaText, migrate, normalize, SCHEMA_VERSION } from './persistence';

describe('saved knobs', () => {
  it('keeps a BAGGANÄS knob when a file is reopened', () => {
    const saved = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      doc: {
        ...createDefaultDocument(),
        customParts: [{
          id: 'knob-1',
          label: 'BAGGANÄS knob black 21 mm',
          w: 30,
          h: 30,
          d: 28,
          shape: 'bagganas',
          category: 'hardware',
          presetId: 'bagganas',
          grainAxis: null,
          edgeBanding: [],
        }],
        transforms: {
          'knob-1': {
            position: [0.4, 0.8, 0.314],
            quaternion: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
        overrides: { 'knob-1': { material: 'metal', color: 'brass' } },
      },
    });
    const result = loadFormaText(saved);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.customParts[0]).toMatchObject({
      label: 'BAGGANÄS knob black 21 mm',
      w: 30,
      h: 30,
      d: 28,
      shape: 'bagganas',
      category: 'hardware',
      presetId: 'bagganas',
    });
    expect(result.doc.transforms['knob-1']?.position).toEqual([0.4, 0.8, 0.314]);
    expect(result.doc.overrides['knob-1']).toEqual({ material: 'metal', color: 'brass' });
  });

  it('keeps an older cylinder BAGGANÄS on the disc profile instead of ENERYDA', () => {
    const doc = normalize({
      ...createDefaultDocument(),
      customParts: [{
        id: 'knob-1',
        label: 'BAGGANÄS knob black 21 mm',
        w: 21,
        h: 21,
        d: 24,
        shape: 'cylinder',
        category: 'hardware',
        presetId: 'bagganas',
        grainAxis: null,
        edgeBanding: [],
      }],
    });
    expect(doc.customParts[0]).toMatchObject({
      shape: 'bagganas',
      presetId: 'bagganas',
      w: 21,
      h: 21,
      d: 24,
    });
  });

  it('keeps a saved ENERYDA bow pull separate from the knob', () => {
    const doc = normalize({
      ...createDefaultDocument(),
      customParts: [{
        id: 'pull-1',
        label: 'ENERYDA bow pull',
        w: 112,
        h: 17,
        d: 30,
        shape: 'eneryda',
        category: 'hardware',
        presetId: 'eneryda',
        grainAxis: null,
        edgeBanding: [],
      }],
    });
    expect(doc.customParts[0]).toMatchObject({
      label: 'ENERYDA bow pull',
      w: 112,
      h: 17,
      d: 30,
      shape: 'eneryda',
      category: 'hardware',
    });
  });
});

describe('design notes persistence', () => {
  it('loads a current-schema document without notes as an empty string', () => {
    const { notes: _notes, ...legacy } = createDefaultDocument();
    const doc = migrate({ schemaVersion: SCHEMA_VERSION, doc: legacy });
    expect(doc?.notes).toBe('');
  });

  it('defaults non-string notes to an empty string', () => {
    expect(normalize({ ...createDefaultDocument(), notes: 42 }).notes).toBe('');
  });

  it('round-trips notes through the saved envelope', () => {
    const text = 'Check fridge gap: 600 vs 610 mm\nClient wants walnut fronts';
    const saved = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      doc: { ...createDefaultDocument(), notes: text },
    });
    const result = loadFormaText(saved);
    expect(result.ok && result.doc.notes).toBe(text);
  });

  it('keeps notes on saved versions and omits them for older versions', () => {
    const base = createDefaultDocument();
    const { versions: _v, docTitle: _t, notes: _n, currentVersionId: _c, ...snapshot } = base;
    const doc = normalize({
      ...base,
      versions: [
        { id: 'v1', label: 'Version 1', createdAt: 1, doc: snapshot },
        { id: 'v2', label: 'Version 2', createdAt: 2, doc: snapshot, notes: 'walnut' },
      ],
    });
    expect(doc.versions[0]).not.toHaveProperty('notes');
    expect(doc.versions[1]?.notes).toBe('walnut');
  });
});

describe('file format compatibility', () => {
  const legacy = createDefaultDocument();
  const version = { id: 'v1', label: 'First', createdAt: 1, doc: legacy };
  const design = { ...legacy, versions: [version], currentVersionId: 'v1' };

  it.each(['pipe', 'vattudalen'])('upgrades existing schema 5 %s files on their next export', shape => {
    const part = { id: 'part', label: shape, shape, w: 690, h: 180, d: 470 };
    const snapshot = { ...legacy, customParts: [part] };
    for (const scene of [legacy, snapshot]) {
      const saved = migrate({ schemaVersion: 5, doc: {
        ...scene, versions: [{ ...version, doc: snapshot }],
      } });
      expect(saved?.customParts).toHaveLength(scene.customParts.length);
      expect(saved?.versions[0]?.doc.customParts[0]?.shape).toBe(shape);
      expect(documentEnvelope(saved!).schemaVersion).toBe(6);
    }
    expect(documentEnvelope(design).schemaVersion).toBe(5);
  });

  it.each([3, 4, 5, 6, '3', '4', '5', '6'])('reads schema %s with history', schemaVersion => {
    for (const key of ['doc', 'document']) {
      expect(migrate({ schemaVersion, [key]: design })?.versions[0]?.label).toBe('First');
    }
  });

  it.each([2, 7, '7', '6.1', null, {}, -1])('rejects unsupported or malformed version %j', schemaVersion => {
    expect(migrate({ schemaVersion, doc: design })).toBeNull();
  });

  it('reads historical unenveloped, aliased and double-encoded files', () => {
    for (const input of [design, { document: design }, { doc: design }]) {
      expect(loadFormaText('\uFEFF' + JSON.stringify(JSON.stringify(input))).ok).toBe(true);
    }
  });

  it('rejects unknown part shapes in either the scene or its history', () => {
    const newer = { ...legacy, customParts: [{ id: 'p', shape: 'future-shape' }] };
    for (const doc of [newer, { ...legacy, versions: [{ ...version, doc: newer }] }]) {
      expect(migrate({ schemaVersion: 6, doc })).toBeNull();
    }
  });
});
