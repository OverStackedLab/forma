import type { BufferGeometry } from 'three';
import type { ThreeModule } from './geometry';

// IKEA 891.581.72 publishes the 690 × 470 deck and 330 × 400 × 180 bowl.
// Corner radii, taper, steel thickness, strainer and rib layout are visual estimates.
export function sinkPieces(T: ThreeModule): BufferGeometry[] {
  const bowlX = -154;
  const pieces: BufferGeometry[] = [];
  function outline(x: number, w: number, d: number, radius: number, y: number) {
    const points = [];
    for (let corner = 0; corner < 4; corner++) {
      const cx = x + (corner === 0 || corner === 3 ? 1 : -1) * (w / 2 - radius);
      const cz = (corner < 2 ? 1 : -1) * (d / 2 - radius);
      for (let step = 0; step <= 8; step++) {
        const angle = (corner + step / 8) * Math.PI / 2;
        points.push(new T.Vector3(cx + radius * Math.cos(angle), y, cz + radius * Math.sin(angle)));
      }
    }
    return points;
  }

  // Connected loops trace the stamped sheet from the outer lip down to the drain,
  // then back along its underside. Independent bands preserve the rim's crease.
  const loops = [
    outline(0, 690, 470, 13, 86),
    outline(0, 690, 470, 13, 90),
    outline(0, 678, 458, 11, 90),
    outline(0, 670, 450, 10, 87),
    outline(bowlX, 338, 408, 36, 87),
    outline(bowlX, 330, 400, 32, 90),
    outline(bowlX, 302, 372, 38, -65),
    outline(bowlX, 282, 352, 44, -80),
    outline(bowlX, 80, 80, 40, -90),
  ] as const;
  const underside = loops.slice(3, -1).reverse().map(loop =>
    loop.map(point => new T.Vector3(point.x, point.y - 1, point.z)));
  const profile = [...loops, ...underside, loops[0]];
  for (let band = 1; band < profile.length; band++) {
    const outer = profile[band - 1]!;
    const inner = profile[band]!;
    const indices = [];
    for (let i = 0; i < outer.length; i++) {
      const next = (i + 1) % outer.length;
      indices.push(i, i + outer.length, next, next, i + outer.length, next + outer.length);
    }
    const sheet = new T.BufferGeometry().setFromPoints([...outer, ...inner]);
    sheet.setIndex(indices);
    sheet.computeVertexNormals();
    pieces.push(sheet);
  }

  for (let z = -150; z <= 150; z += 50) {
    const rib = new T.CapsuleGeometry(2, 227, 4, 12);
    pieces.push(rib.rotateZ(Math.PI / 2).translate(178, 87, z));
  }
  for (const radius of [10, 23, 39]) {
    const ring = new T.TorusGeometry(radius, 2, 8, 48);
    pieces.push(ring.rotateX(Math.PI / 2).translate(bowlX, -87, 0));
  }
  for (let i = 0; i < 6; i++) {
    const spoke = new T.BoxGeometry(78, 2, 3);
    pieces.push(spoke.rotateY(i * Math.PI / 6).translate(bowlX, -88, 0));
  }
  return pieces;
}
