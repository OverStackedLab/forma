import { resolveAppearance } from './catalog';
import { OAK_GRAIN_URL } from './oakGrain';
import { WALNUT_GRAIN_URL } from './walnutGrain';
import {
  BORGHAMN_BAR_MM,
  BORGHAMN_CENTRES_MM,
  BORGHAMN_FOOT_MM,
  BORGHAMN_LENGTH_MM,
  BORGHAMN_PROJECTION_MM,
  borghamnCenterline,
} from './borghamn';
import { bodbynPieces, glassFrontPieces } from './bodbyn';
import { dishwasherPieces } from './dishwasher';
import { fridgePieces } from './fridge';
import { sinkPieces } from './vattudalen';
import { hobPieces } from './hob';
import type { PanelShape, PartSpec } from './types';

/**
 * three.js is injected rather than imported so this module stays unit-testable
 * in Node and three.js stays code-splittable. `import type` is fully erased.
 */
export type ThreeModule = typeof import('three');
type TObject3D = import('three').Object3D;
type TMesh = import('three').Mesh;
type TBufferGeometry = import('three').BufferGeometry;
type TMaterial = import('three').MeshStandardMaterial;
type TTexture = import('three').Texture;

/** Millimetres to three.js world units (metres). */
import { clampPipeWallMm } from './pipe';

const MM = 1 / 1000;

/**
 * Every part shares one unit geometry per shape, scaled per instance, so
 * changing a dimension is a scale write rather than a geometry allocation.
 * The cache owns the geometry; never dispose it from a rebuild loop.
 */
export class GeometryCache {
  private sink: TBufferGeometry | null = null;
  private box: TBufferGeometry | null = null;
  private cylinder: TBufferGeometry | null = null;
  private bagganas: TBufferGeometry | null = null;
  private enerydaKnob: TBufferGeometry | null = null;
  private eneryda: TBufferGeometry | null = null;
  private borghamn: TBufferGeometry | null = null;
  private enhetLeg: TBufferGeometry | null = null;

  constructor(private readonly THREE: ThreeModule) {}

  /** 1×1×1 box centred on the origin, shared by every box-shaped part. */
  unitBox(): TBufferGeometry {
    if (!this.box) this.box = new this.THREE.BoxGeometry(1, 1, 1);
    return this.box;
  }

  /** Soft rounded knob centred on the origin, projecting along world Z. */
  unitCylinder(): TBufferGeometry {
    if (!this.cylinder) {
      this.cylinder = this.lathe([
        [0, -0.5],
        [0.42, -0.5],
        [0.48, -0.45],
        [0.5, -0.35],
        [0.5, 0.35],
        [0.48, 0.45],
        [0.42, 0.5],
        [0, 0.5],
      ]);
    }
    return this.cylinder;
  }

  /**
   * IKEA BAGGANÄS (903.384.17): flat Ø21 mm disc, long concave trumpet neck,
   * and a Ø5 mm mounting stem. Unit space maps diameter→X/Y and projection→Z.
   */
  unitBagganas(): TBufferGeometry {
    if (!this.bagganas) {
      const stem = (5 / 21) * 0.5;
      this.bagganas = this.lathe([
        [0, -0.5],
        [stem, -0.5],
        [stem, -0.22],
        [stem * 1.05, -0.1],
        [0.18, 0.02],
        [0.28, 0.14],
        [0.4, 0.24],
        [0.48, 0.3],
        [0.5, 0.34],
        [0.5, 0.5],
        [0, 0.5],
      ], 64);
    }
    return this.bagganas;
  }

  /**
   * IKEA ENERYDA knob (803.475.06): traditional mushroom, Ø27 mm head and
   * 24 mm projection. A thick domed head, short neck and flared foot — not
   * the flat BAGGANÄS disc, and not the ENERYDA bow pull. Unit space maps
   * diameter→X/Y and projection→Z, with the mounting face at Z = -0.5.
   */
  unitEnerydaKnob(): TBufferGeometry {
    if (!this.enerydaKnob) {
      this.enerydaKnob = this.lathe([
        [0, -0.5],
        [0.16, -0.5],
        [0.24, -0.44],
        [0.31, -0.37],
        [0.24, -0.28],
        [0.19, -0.16],
        [0.2, -0.04],
        [0.3, 0.06],
        [0.42, 0.14],
        [0.5, 0.22],
        [0.5, 0.32],
        [0.46, 0.38],
        [0.38, 0.44],
        [0.22, 0.48],
        [0, 0.5],
      ], 64);
    }
    return this.enerydaKnob;
  }

  /**
   * IKEA ENERYDA (703.475.16): bow pull with Ø feet, 96 mm centres, 30 mm
   * projection and 112 mm overall length. Built in mm, then normalized into
   * the unit box so anisotropic part scale recovers the real proportions.
   */
  unitEneryda(): TBufferGeometry {
    if (!this.eneryda) {
      const length = 112;
      const projection = 30;
      const height = 17;
      const centres = 96;
      const half = centres / 2;
      const tubeR = 5.2;
      const footR = 7;
      const footH = 2.4;

      const curve = new this.THREE.CatmullRomCurve3([
        new this.THREE.Vector3(-half, 0, tubeR * 0.6),
        new this.THREE.Vector3(-half, 0, projection * 0.38),
        new this.THREE.Vector3(-half * 0.72, 0, projection * 0.88),
        new this.THREE.Vector3(0, 0, projection - tubeR * 0.55),
        new this.THREE.Vector3(half * 0.72, 0, projection * 0.88),
        new this.THREE.Vector3(half, 0, projection * 0.38),
        new this.THREE.Vector3(half, 0, tubeR * 0.6),
      ], false, 'catmullrom', 0.35);

      const tube = new this.THREE.TubeGeometry(curve, 72, tubeR, 20, false);
      const foot = new this.THREE.CylinderGeometry(footR, footR, footH, 28);
      foot.rotateX(Math.PI / 2);

      const leftFoot = foot.clone();
      leftFoot.translate(-half, 0, footH / 2);
      const rightFoot = foot.clone();
      rightFoot.translate(half, 0, footH / 2);
      foot.dispose();

      const merged = this.mergeGeometries([tube, leftFoot, rightFoot]);
      tube.dispose();
      leftFoot.dispose();
      rightFoot.dispose();

      this.normalizeToUnitBox(merged, length, height, projection);
      this.eneryda = merged;
    }
    return this.eneryda;
  }

  /**
   * IKEA BORGHAMN (203.160.46): 10×10 mm square bar bent into a U, 170 mm
   * overall, 160 mm centres, 36 mm projection. Built in mm, then packed into
   * the unit box like ENERYDA.
   */
  unitBorghamn(): TBufferGeometry {
    if (!this.borghamn) {
      const half = BORGHAMN_BAR_MM / 2;
      const points = borghamnCenterline();
      const a = points[0];
      const b = points[1];
      const c = points[2];
      const d = points[3];
      const e = points[4];
      const f = points[5];
      if (!a || !b || !c || !d || !e || !f) return this.unitBox();
      const vec = (point: { x: number; y: number; z: number }) =>
        new this.THREE.Vector3(point.x, point.y, point.z);

      const path = new this.THREE.CurvePath<import('three').Vector3>();
      path.add(new this.THREE.LineCurve3(vec(a), vec(b)));
      path.add(new this.THREE.QuadraticBezierCurve3(
        vec(b),
        new this.THREE.Vector3(a.x, 0, c.z),
        vec(c),
      ));
      path.add(new this.THREE.LineCurve3(vec(c), vec(d)));
      path.add(new this.THREE.QuadraticBezierCurve3(
        vec(d),
        new this.THREE.Vector3(e.x, 0, d.z),
        vec(e),
      ));
      path.add(new this.THREE.LineCurve3(vec(e), vec(f)));

      const shape = new this.THREE.Shape();
      shape.moveTo(-half, -half);
      shape.lineTo(half, -half);
      shape.lineTo(half, half);
      shape.lineTo(-half, half);
      shape.closePath();

      const bar = new this.THREE.ExtrudeGeometry(shape, {
        steps: 72,
        bevelEnabled: false,
        extrudePath: path,
      });

      const foot = new this.THREE.BoxGeometry(BORGHAMN_BAR_MM, BORGHAMN_BAR_MM, BORGHAMN_FOOT_MM);
      const leftFoot = foot.clone();
      leftFoot.translate(-BORGHAMN_CENTRES_MM / 2, 0, BORGHAMN_FOOT_MM / 2);
      const rightFoot = foot.clone();
      rightFoot.translate(BORGHAMN_CENTRES_MM / 2, 0, BORGHAMN_FOOT_MM / 2);
      foot.dispose();

      const merged = this.mergeGeometries([bar, leftFoot, rightFoot]);
      bar.dispose();
      leftFoot.dispose();
      rightFoot.dispose();

      this.normalizeToUnitBox(merged, BORGHAMN_LENGTH_MM, BORGHAMN_BAR_MM, BORGHAMN_PROJECTION_MM);
      this.borghamn = merged;
    }
    return this.borghamn;
  }

  /**
   * IKEA ENHET cabinet leg (104.490.18): Ø50 mm mounting plate, steel tube,
   * threaded adjuster and plastic foot. Nominal height 125 mm (adjustable
   * 110–135). Built in mm with Y up, then packed into the unit box.
   */
  unitEnhetLeg(): TBufferGeometry {
    if (!this.enhetLeg) {
      const width = 50;
      const height = 125;
      const depth = 50;
      const plateR = 25;
      const plateH = 3;
      const tubeR = 14;
      const collarH = 5;
      const footR = 16;
      const footH = 11;
      const stemR = 5.5;
      const stemH = 15;
      const tubeH = height - plateH - footH - stemH;
      const segs = 32;

      const plate = new this.THREE.CylinderGeometry(plateR, plateR, plateH, segs);
      plate.translate(0, height - plateH / 2, 0);

      const collar = new this.THREE.CylinderGeometry(tubeR + 3, tubeR, collarH, segs);
      collar.translate(0, height - plateH - collarH / 2, 0);

      const tube = new this.THREE.CylinderGeometry(tubeR, tubeR, tubeH, segs);
      tube.translate(0, footH + stemH + tubeH / 2, 0);

      const stem = new this.THREE.CylinderGeometry(stemR, stemR, stemH, segs);
      stem.translate(0, footH + stemH / 2, 0);

      const foot = new this.THREE.CylinderGeometry(footR * 0.88, footR, footH, segs);
      foot.translate(0, footH / 2, 0);

      const merged = this.mergeGeometries([plate, collar, tube, stem, foot]);
      plate.dispose();
      collar.dispose();
      tube.dispose();
      stem.dispose();
      foot.dispose();

      merged.translate(0, -height / 2, 0);
      merged.scale(1 / width, 1 / height, 1 / depth);
      merged.computeVertexNormals();
      this.enhetLeg = merged;
    }
    return this.enhetLeg;
  }

  forShape(shape: PanelShape): TBufferGeometry {
    if (shape === 'vattudalen') {
      if (!this.sink) {
        const pieces = sinkPieces(this.THREE);
        this.sink = this.mergeGeometries(pieces).scale(1 / 690, 1 / 180, 1 / 470);
        pieces.forEach(piece => piece.dispose());
      }
      return this.sink;
    }
    if (shape === 'bagganas') return this.unitBagganas();
    if (shape === 'eneryda-knob') return this.unitEnerydaKnob();
    if (shape === 'eneryda') return this.unitEneryda();
    if (shape === 'borghamn') return this.unitBorghamn();
    if (shape === 'enhet-leg') return this.unitEnhetLeg();
    if (shape === 'cylinder') return this.unitCylinder();
    return this.unitBox();
  }

  private lathe(
    points: readonly (readonly [number, number])[],
    segments = 48,
  ): TBufferGeometry {
    const profile = points.map(([x, y]) => new this.THREE.Vector2(x, y));
    const geometry = new this.THREE.LatheGeometry(profile, segments);
    geometry.rotateX(Math.PI / 2);
    geometry.computeVertexNormals();
    return geometry;
  }

  /** Packs mm-space geometry into the shared unit cube centred on the origin. */
  private normalizeToUnitBox(
    geometry: TBufferGeometry,
    length: number,
    height: number,
    projection: number,
  ): void {
    geometry.translate(0, 0, -projection / 2);
    geometry.scale(1 / length, 1 / height, 1 / projection);
    geometry.computeVertexNormals();
  }

  private mergeGeometries(geometries: TBufferGeometry[]): TBufferGeometry {
    let vertexCount = 0;
    let indexCount = 0;
    for (const geometry of geometries) {
      const position = geometry.getAttribute('position');
      vertexCount += position.count;
      const index = geometry.getIndex();
      indexCount += index ? index.count : position.count;
    }

    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const indices = new Uint32Array(indexCount);
    const normal = new this.THREE.Vector3();
    let vertexOffset = 0;
    let indexOffset = 0;

    for (const geometry of geometries) {
      geometry.computeVertexNormals();
      const position = geometry.getAttribute('position');
      const normalAttr = geometry.getAttribute('normal');
      for (let i = 0; i < position.count; i++) {
        const dst = (vertexOffset + i) * 3;
        positions[dst] = position.getX(i);
        positions[dst + 1] = position.getY(i);
        positions[dst + 2] = position.getZ(i);
        if (normalAttr) {
          normals[dst] = normalAttr.getX(i);
          normals[dst + 1] = normalAttr.getY(i);
          normals[dst + 2] = normalAttr.getZ(i);
        } else {
          normal.set(0, 0, 1);
          normals[dst] = normal.x;
          normals[dst + 1] = normal.y;
          normals[dst + 2] = normal.z;
        }
      }

      const index = geometry.getIndex();
      if (index) {
        for (let i = 0; i < index.count; i++) {
          indices[indexOffset + i] = index.getX(i) + vertexOffset;
        }
        indexOffset += index.count;
      } else {
        for (let i = 0; i < position.count; i++) {
          indices[indexOffset + i] = vertexOffset + i;
        }
        indexOffset += position.count;
      }
      vertexOffset += position.count;
    }

    const merged = new this.THREE.BufferGeometry();
    merged.setAttribute('position', new this.THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new this.THREE.BufferAttribute(normals, 3));
    merged.setIndex(new this.THREE.BufferAttribute(indices, 1));
    return merged;
  }

  dispose(): void {
    this.box?.dispose();
    this.box = null;
    this.cylinder?.dispose();
    this.cylinder = null;
    this.sink?.dispose();
    this.sink = null;
    this.bagganas?.dispose();
    this.bagganas = null;
    this.enerydaKnob?.dispose();
    this.enerydaKnob = null;
    this.eneryda?.dispose();
    this.eneryda = null;
    this.borghamn?.dispose();
    this.borghamn = null;
    this.enhetLeg?.dispose();
    this.enhetLeg = null;
  }
}

/**
 * Shared PBR materials keyed by material + color id. The prototype allocated
 * one material per mesh; these are owned here and must be exempt from any
 * traverse-and-dispose loop.
 */
export class MaterialCache {
  private readonly cache = new Map<string, TMaterial>();
  private oakMap: TTexture | null = null;
  private walnutMap: TTexture | null = null;
  private glassMat: TMaterial | null = null;
  private ghostMat: TMaterial | null = null;

  constructor(private readonly THREE: ThreeModule) {}

  body(materialId: string | undefined, colorId: string | undefined): TMaterial {
    const appearance = resolveAppearance(materialId, colorId);
    const key = `${materialId ?? ''}:${colorId ?? ''}`;
    let m = this.cache.get(key);
    if (!m) {
      const grain = this.naturalGrain(materialId, colorId);
      m = new this.THREE.MeshStandardMaterial({
        // Texture already carries the wood color; keep white so the map reads true.
        color: grain ? '#ffffff' : appearance.color,
        map: grain,
        roughness: appearance.roughness,
        metalness: appearance.metalness,
      });
      this.cache.set(key, m);
    }
    return m;
  }

  /**
   * Clear inset pane. Opacity instead of transmission so it reads without an
   * environment map — transmission goes black in this studio lighting.
   */
  glass(): TMaterial {
    if (!this.glassMat) {
      this.glassMat = new this.THREE.MeshStandardMaterial({
        color: '#c5dde8',
        roughness: 0.08,
        metalness: 0.18,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
    }
    return this.glassMat;
  }

  /** Full-door pick/halo target that does not occlude the glass. */
  ghost(): TMaterial {
    if (!this.ghostMat) {
      this.ghostMat = new this.THREE.MeshStandardMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      });
    }
    return this.ghostMat;
  }

  private naturalGrain(materialId: string | undefined, colorId: string | undefined): TTexture | null {
    if (colorId && colorId !== 'natural') return null;
    if (materialId === 'oak') return this.grainTexture('oak');
    if (materialId === 'walnut') return this.grainTexture('walnut');
    return null;
  }

  private grainTexture(species: 'oak' | 'walnut'): TTexture {
    const existing = species === 'oak' ? this.oakMap : this.walnutMap;
    if (existing) return existing;
    const texture = new this.THREE.TextureLoader().load(
      species === 'oak' ? OAK_GRAIN_URL : WALNUT_GRAIN_URL,
    );
    texture.colorSpace = this.THREE.SRGBColorSpace;
    texture.wrapS = this.THREE.RepeatWrapping;
    texture.wrapT = this.THREE.RepeatWrapping;
    texture.anisotropy = 8;
    // Close-up fills a face once if left at 1×. Walnut's stave joints are
    // large in that photo, so 2× reads as grain instead of one worktop print.
    if (species === 'walnut') texture.repeat.set(2, 2);
    if (species === 'oak') this.oakMap = texture;
    else this.walnutMap = texture;
    return texture;
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    this.cache.clear();
    this.glassMat?.dispose();
    this.ghostMat?.dispose();
    this.glassMat = null;
    this.ghostMat = null;
    this.oakMap?.dispose();
    this.walnutMap?.dispose();
    this.oakMap = null;
    this.walnutMap = null;
  }
}

/**
 * A part in the scene. `root` carries placement (and is what the gizmo
 * attaches to and the manual transform is written onto); the mesh beneath it
 * carries size via scale.
 */
export type PartNode = {
  id: string;
  root: TObject3D;
  /** The mesh a selection halo attaches to. */
  highlightTarget: TMesh;
  update(spec: PartSpec): void;
  /** Optional cleanup for a node's private geometry; shared geometry stays in the cache. */
  dispose?(): void;
  setMaterial(material: TMaterial): void;
};

export function createPartNode(
  THREE: ThreeModule,
  geometries: GeometryCache,
  materials: MaterialCache,
  spec: PartSpec,
  material: TMaterial,
): PartNode {
  if (spec.shape === 'pipe') return createPipeNode(THREE, spec, material);
  if (spec.shape === 'glass-door' || spec.shape === 'bodbyn-glass' || spec.shape === 'bodbyn-muntin-glass' || spec.shape === 'bodbyn-eight-pane-glass') {
    return createGlassDoorNode(THREE, geometries, materials, spec, material);
  }
  if (spec.shape === 'bodbyn-door') {
    return createBodbynDoorNode(THREE, geometries, materials, spec, material);
  }
  if (spec.shape === 'fridge') {
    return createFridgeNode(THREE, geometries, materials, spec, material);
  }
  if (spec.shape === 'dishwasher' || spec.shape === 'oven') {
    return createDishwasherNode(THREE, geometries, materials, spec, material);
  }
  if (spec.shape === 'hob') {
    return createHobNode(THREE, geometries, materials, spec, material);
  }
  const root = new THREE.Group();
  const geometry = geometries.forShape(spec.shape);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  root.name = spec.id;
  root.userData.partId = spec.id;
  mesh.userData.partId = spec.id;

  const node: PartNode = {
    id: spec.id,
    root,
    highlightTarget: mesh,
    update(next) {
      mesh.scale.set(next.size.x * MM, next.size.y * MM, next.size.z * MM);
    },
    setMaterial(m) {
      mesh.material = m;
    },
  };
  node.update(spec);
  return node;
}

function createPipeNode(THREE: ThreeModule, spec: PartSpec, material: TMaterial): PartNode {
  function makeGeometry(ratio: number) {
    const inner = 0.5 - ratio;
    // Closed annular profile: outer wall, rim, inner wall, rim. No disk caps.
    const profile = [
      [0.5, -0.5], [0.5, 0.5], [inner, 0.5], [inner, -0.5], [0.5, -0.5],
    ].map(([r, z]) => new THREE.Vector2(r, z));
    return new THREE.LatheGeometry(profile, 48).rotateX(Math.PI / 2);
  }

  let ratio = clampPipeWallMm(spec.size.x, spec.wallMm) / spec.size.x;
  const mesh = new THREE.Mesh(makeGeometry(ratio), material);
  const root = new THREE.Group();
  root.name = spec.id;
  root.userData.partId = mesh.userData.partId = spec.id;
  mesh.castShadow = mesh.receiveShadow = true;
  root.add(mesh);
  const node: PartNode = {
    id: spec.id,
    root,
    highlightTarget: mesh,
    update(next) {
      const nextRatio = clampPipeWallMm(next.size.x, next.wallMm) / next.size.x;
      if (nextRatio !== ratio) {
        mesh.geometry.dispose();
        mesh.geometry = makeGeometry(nextRatio);
        ratio = nextRatio;
      }
      mesh.scale.set(next.size.x * MM, next.size.y * MM, next.size.z * MM);
    },
    setMaterial(m) { mesh.material = m; },
    dispose() { mesh.geometry.dispose(); },
  };
  node.update(spec);
  return node;
}

function createGlassDoorNode(
  THREE: ThreeModule,
  geometries: GeometryCache,
  materials: MaterialCache,
  spec: PartSpec,
  material: TMaterial,
): PartNode {
  const root = new THREE.Group();
  const box = geometries.unitBox();
  const highlight = new THREE.Mesh(box, materials.ghost());
  highlight.castShadow = false;
  highlight.receiveShadow = false;
  highlight.userData.partId = spec.id;
  const frames: TMesh[] = [];
  for (let i = 0; i < 4; i++) {
    const frame = new THREE.Mesh(box, material);
    frame.castShadow = true;
    frame.receiveShadow = true;
    frame.userData.partId = spec.id;
    root.add(frame);
    frames.push(frame);
  }
  const muntins: TMesh[] = [];
  // The eight-pane front uses one vertical and three horizontal bars.
  for (let i = 0; i < 4; i++) {
    const muntin = new THREE.Mesh(box, material);
    muntin.castShadow = true;
    muntin.receiveShadow = true;
    muntin.userData.partId = spec.id;
    muntin.visible = false;
    root.add(muntin);
    muntins.push(muntin);
  }
  const glass = new THREE.Mesh(box, materials.glass());
  glass.castShadow = false;
  glass.receiveShadow = true;
  glass.renderOrder = 2;
  glass.userData.partId = spec.id;
  root.add(glass);
  root.add(highlight);
  root.name = spec.id;
  root.userData.partId = spec.id;

  const node: PartNode = {
    id: spec.id,
    root,
    highlightTarget: highlight,
    update(next) {
      highlight.scale.set(next.size.x * MM, next.size.y * MM, next.size.z * MM);
      const pieces = glassFrontPieces(next.shape, next.size.x, next.size.y, next.size.z);
      let frameIndex = 0;
      let muntinIndex = 0;
      for (const muntin of muntins) muntin.visible = false;
      for (const piece of pieces) {
        const mesh =
          piece.role === 'glass'
            ? glass
            : piece.role === 'muntin'
              ? muntins[muntinIndex++]
              : frames[frameIndex++];
        if (!mesh) continue;
        mesh.visible = true;
        mesh.scale.set(piece.size.x * MM, piece.size.y * MM, piece.size.z * MM);
        mesh.position.set(piece.position.x * MM, piece.position.y * MM, piece.position.z * MM);
      }
    },
    setMaterial(m) {
      for (const frame of frames) frame.material = m;
      for (const muntin of muntins) muntin.material = m;
    },
  };
  node.update(spec);
  return node;
}

/**
 * Placeholder hob: cutout body, glass top and four zone discs. The discs use
 * the shared knob lathe laid on its back, so their local Z carries the relief
 * while local X/Y carry the diameter.
 */
function createHobNode(
  THREE: ThreeModule,
  geometries: GeometryCache,
  materials: MaterialCache,
  spec: PartSpec,
  material: TMaterial,
): PartNode {
  const root = new THREE.Group();
  const box = geometries.unitBox();
  const highlight = new THREE.Mesh(box, materials.ghost());
  highlight.castShadow = false;
  highlight.receiveShadow = false;
  highlight.userData.partId = spec.id;
  const slabs: TMesh[] = [];
  for (let i = 0; i < 2; i++) {
    const mesh = new THREE.Mesh(box, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.partId = spec.id;
    root.add(mesh);
    slabs.push(mesh);
  }
  const zones: TMesh[] = [];
  for (let i = 0; i < 4; i++) {
    const zone = new THREE.Mesh(geometries.unitCylinder(), material);
    zone.rotation.x = -Math.PI / 2;
    zone.castShadow = false;
    zone.receiveShadow = true;
    zone.userData.partId = spec.id;
    root.add(zone);
    zones.push(zone);
  }
  root.add(highlight);
  root.name = spec.id;
  root.userData.partId = spec.id;

  const node: PartNode = {
    id: spec.id,
    root,
    highlightTarget: highlight,
    update(next) {
      highlight.scale.set(next.size.x * MM, next.size.y * MM, next.size.z * MM);
      let slabIndex = 0;
      let zoneIndex = 0;
      for (const piece of hobPieces(next.size.x, next.size.y, next.size.z)) {
        if (piece.role === 'zone') {
          const zone = zones[zoneIndex++];
          if (!zone) continue;
          // Laid on its back, so the lathe's length axis carries the relief.
          zone.scale.set(piece.size.x * MM, piece.size.z * MM, piece.size.y * MM);
          zone.position.set(piece.position.x * MM, piece.position.y * MM, piece.position.z * MM);
          continue;
        }
        const slab = slabs[slabIndex++];
        if (!slab) continue;
        slab.scale.set(piece.size.x * MM, piece.size.y * MM, piece.size.z * MM);
        slab.position.set(piece.position.x * MM, piece.position.y * MM, piece.position.z * MM);
      }
    },
    setMaterial(m) {
      for (const slab of slabs) slab.material = m;
      for (const zone of zones) zone.material = m;
    },
  };
  node.update(spec);
  return node;
}

/** Placeholder appliance: one body slab and two door faces, all one material. */
function createFridgeNode(
  THREE: ThreeModule,
  geometries: GeometryCache,
  materials: MaterialCache,
  spec: PartSpec,
  material: TMaterial,
): PartNode {
  return createSlabApplianceNode(THREE, geometries, materials, spec, material, 3, fridgePieces);
}

/** Placeholder single-door appliance (dishwasher / oven): body + one door face. */
function createDishwasherNode(
  THREE: ThreeModule,
  geometries: GeometryCache,
  materials: MaterialCache,
  spec: PartSpec,
  material: TMaterial,
): PartNode {
  return createSlabApplianceNode(THREE, geometries, materials, spec, material, 2, dishwasherPieces);
}

function createSlabApplianceNode(
  THREE: ThreeModule,
  geometries: GeometryCache,
  materials: MaterialCache,
  spec: PartSpec,
  material: TMaterial,
  meshCount: number,
  piecesFor: (w: number, h: number, d: number) => readonly {
    size: { x: number; y: number; z: number };
    position: { x: number; y: number; z: number };
  }[],
): PartNode {
  const root = new THREE.Group();
  const box = geometries.unitBox();
  const highlight = new THREE.Mesh(box, materials.ghost());
  highlight.castShadow = false;
  highlight.receiveShadow = false;
  highlight.userData.partId = spec.id;
  const meshes: TMesh[] = [];
  for (let i = 0; i < meshCount; i++) {
    const mesh = new THREE.Mesh(box, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.partId = spec.id;
    root.add(mesh);
    meshes.push(mesh);
  }
  root.add(highlight);
  root.name = spec.id;
  root.userData.partId = spec.id;

  const node: PartNode = {
    id: spec.id,
    root,
    highlightTarget: highlight,
    update(next) {
      highlight.scale.set(next.size.x * MM, next.size.y * MM, next.size.z * MM);
      for (const [index, piece] of piecesFor(next.size.x, next.size.y, next.size.z).entries()) {
        const mesh = meshes[index];
        if (!mesh) continue;
        mesh.scale.set(piece.size.x * MM, piece.size.y * MM, piece.size.z * MM);
        mesh.position.set(piece.position.x * MM, piece.position.y * MM, piece.position.z * MM);
      }
    },
    setMaterial(m) {
      for (const mesh of meshes) mesh.material = m;
    },
  };
  node.update(spec);
  return node;
}

function createBodbynDoorNode(
  THREE: ThreeModule,
  geometries: GeometryCache,
  materials: MaterialCache,
  spec: PartSpec,
  material: TMaterial,
): PartNode {
  const root = new THREE.Group();
  const box = geometries.unitBox();
  const highlight = new THREE.Mesh(box, materials.ghost());
  highlight.castShadow = false;
  highlight.receiveShadow = false;
  highlight.userData.partId = spec.id;
  const frames: TMesh[] = [];
  for (let i = 0; i < 4; i++) {
    const frame = new THREE.Mesh(box, material);
    frame.castShadow = true;
    frame.receiveShadow = true;
    frame.userData.partId = spec.id;
    root.add(frame);
    frames.push(frame);
  }
  const bevels: TMesh[] = [];
  for (let i = 0; i < 4; i++) {
    const bevel = new THREE.Mesh(box, material);
    bevel.castShadow = true;
    bevel.receiveShadow = true;
    bevel.userData.partId = spec.id;
    root.add(bevel);
    bevels.push(bevel);
  }
  const panel = new THREE.Mesh(box, material);
  panel.castShadow = true;
  panel.receiveShadow = true;
  panel.userData.partId = spec.id;
  root.add(panel);
  root.add(highlight);
  root.name = spec.id;
  root.userData.partId = spec.id;

  const node: PartNode = {
    id: spec.id,
    root,
    highlightTarget: highlight,
    update(next) {
      highlight.scale.set(next.size.x * MM, next.size.y * MM, next.size.z * MM);
      const pieces = bodbynPieces(next.size.x, next.size.y, next.size.z);
      let frameIndex = 0;
      let bevelIndex = 0;
      for (const piece of pieces) {
        const mesh =
          piece.role === 'panel'
            ? panel
            : piece.role === 'bevel'
              ? bevels[bevelIndex++]
              : frames[frameIndex++];
        if (!mesh) continue;
        const vanished = piece.size.x < 1 || piece.size.y < 1 || piece.size.z < 1;
        mesh.visible = !vanished;
        if (vanished) continue;
        mesh.scale.set(piece.size.x * MM, piece.size.y * MM, piece.size.z * MM);
        mesh.position.set(piece.position.x * MM, piece.position.y * MM, piece.position.z * MM);
      }
    },
    setMaterial(m) {
      for (const frame of frames) frame.material = m;
      for (const bevel of bevels) bevel.material = m;
      panel.material = m;
    },
  };
  node.update(spec);
  return node;
}
