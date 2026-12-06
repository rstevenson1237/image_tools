// A6 (docs/BREADTH3D.md §6): flat faces decimated with the mesh closed and the picture kept, the field's solid buckets
// giving the same field, and levels of detail from reused samples under their budgets, on scenes made here.
import { describe, expect, test } from 'vitest';
import { parseColor } from 'artgen-primitives/lib/color.ts';
import { dirContext, parseDirection, type Direction } from '../direction.ts';
import { Scene3D, type V3 } from '../t2/scene3d.ts';
import { buildMesh } from './build.ts';
import { meshChecks } from './checks.ts';
import { contourBudget } from './contour.ts';
import { decimate } from './decimate.ts';
import { sceneField } from './field.ts';
import { orbitCamera, rasterMesh, viewBounds, viewOfMesh } from './view.ts';

const RAMPS = {
  stone: ['#c8ccd0', '#8e959c', '#5a6068', '#30343a'], wood: ['#c89860', '#8a6038', '#4a321e'], metal: ['#e0e4e8', '#a0a8b0', '#606870'],
  accent: ['#ffc060', '#e07020', '#802010'], cloth: ['#80a0d0', '#4060a0', '#203060'], skin: ['#f0c8a0', '#d09870', '#905838'],
};
const dir: Direction = parseDirection({ id: 'speed', version: 1, status: 'locked', camera: { view: 'iso' }, scale: { prop: 32, character: 32 }, palette: { ramps: RAMPS, outline: '#101014' }, shading: { bands: 3 } });
const dc = dirContext(dir);

const crate = (k = 2) => new Scene3D(dc, { k }).add({ type: 'box', name: 'crate', x: -6, y: -6, z: 0, w: 12, d: 12, h: 12, mat: 'wood' });

/** A small building: walls, a door cut out, a band of trim (a slab) and a pitched roof of boxes. */
function hut(k = 2): Scene3D {
  const s = new Scene3D(dc, { k });
  s.add({ type: 'subtract', name: 'walls', mat: 'stone', shapes: [{ type: 'box', x: 0, y: 0, z: 0, w: 14, d: 10, h: 8 }, { type: 'box', x: 5, y: 9, z: 0, w: 3, d: 2, h: 5 }] });
  s.add({ type: 'slab', name: 'trim', x: -1, y: -1, z: 6, w: 16, d: 12, h: 1, mat: 'wood' });
  s.add({ type: 'box', name: 'roof', x: -1, y: -1, z: 8, w: 16, d: 12, h: 2, mat: 'accent' });
  s.add({ type: 'box', name: 'chimney', x: 10, y: 2, z: 9, w: 2, d: 2, h: 4, mat: 'stone' });
  return s;
}

/** A figure of many parts (over the bucket threshold): capsules, ellipsoids, a slab. */
function figure(k = 3): Scene3D {
  const s = new Scene3D(dc, { k }), T = { shade: 'toon' as const };
  for (const x of [-1, 1]) {
    s.add({ type: 'capsule', name: 'thigh', a: [x, 0, 9], b: [x, 0.5, 5], r: 0.8, mat: 'cloth', ...T });
    s.add({ type: 'capsule', name: 'shin', a: [x, 0.5, 5], b: [x, 0.2, 1], r: 0.7, mat: 'wood', ...T });
    s.add({ type: 'capsule', name: 'arm', a: [x * 2.6, 0, 15], b: [x * 2.9, 0.8, 9.5], r: 0.65, mat: 'skin', ...T });
  }
  s.add({ type: 'ellipsoid', name: 'torso', cx: 0, cy: 0, cz: 12.5, rx: 2.4, ry: 1.5, rz: 3.6, mat: 'cloth', ...T });
  s.add({ type: 'ellipsoid', name: 'head', cx: 0, cy: 0.2, cz: 18, rx: 1.8, ry: 1.8, rz: 2, mat: 'skin', ...T });
  s.add({ type: 'box', name: 'belt', x: -2.5, y: -1.6, z: 9.5, w: 5, d: 3.2, h: 1, mat: 'metal' });
  s.add({ type: 'slab', name: 'hair', x: -2, y: -2, z: 18.6, w: 4, d: 3.4, h: 2, mat: 'stone' });
  return s;
}

describe('decimation (§6.3)', () => {
  test('a box at a prop\'s budget is 12 triangles, closed, and passes the mesh checks', () => {
    const r = buildMesh(crate(), { budget: 1500 }), full = buildMesh(crate(), { budget: 1500, decimate: false });
    expect(full.mesh.indices.length / 3).toBeGreaterThan(1000);
    expect(r.mesh.indices.length / 3).toBe(12);
    for (const c of meshChecks(r.mesh, { budget: 1500, atlas: r.atlas, texels: r.texels })) expect(c.status, `${c.id}: ${c.detail}`).not.toBe('fail');
  });

  test('a building keeps its shape closed with far fewer triangles; smooth parts keep theirs', () => {
    const r = buildMesh(hut(), { budget: 3000 }), full = buildMesh(hut(), { budget: 3000, decimate: false });
    expect(r.mesh.indices.length / 3).toBeLessThan(full.mesh.indices.length / 6);
    for (const c of meshChecks(r.mesh, { budget: 3000, atlas: r.atlas, texels: r.texels })) expect(c.status, `${c.id}: ${c.detail}`).not.toBe('fail');
    const f = buildMesh(figure(), { budget: 4000 }), ff = buildMesh(figure(), { budget: 4000, decimate: false });
    // only the belt (a flat box) joins: the toon parts are smooth
    expect(f.mesh.indices.length / 3).toBeGreaterThan(ff.mesh.indices.length / 3 - 400);
    expect(meshChecks(f.mesh, { budget: 4000, atlas: f.atlas, texels: f.texels }).find(c => c.id === 'mesh-closed')!.status).toBe('pass');
  });

  test('a decimated mesh\'s turntable has no pixel more than one ramp step from the undecimated one\'s', () => {
    // each palette colour as its ramp and step
    const step = new Map<string, [string, number]>();
    for (const [name, ramp] of Object.entries(RAMPS)) ramp.forEach((hex, i) => step.set(parseColor(hex).slice(0, 3).join(','), [name, i]));
    for (const scene of [hut(), crate()]) {
      const a = viewOfMesh(buildMesh(scene, { budget: 3000 })), b = viewOfMesh(buildMesh(scene, { budget: 3000, decimate: false })), { center, radius } = viewBounds(b);
      let compared = 0, far = 0;
      for (let i = 0; i < 8; i++) {
        const cam = orbitCamera({ target: center, yaw: i * 45, pitch: 25, w: 96, h: 96 }, radius), ga = rasterMesh(a, cam, { ambient: 1, ss: 1 }), gb = rasterMesh(b, cam, { ambient: 1, ss: 1 });
        for (let p = 0; p < 96 * 96; p++) {
          if (ga.d[p * 4 + 3] !== 255 || gb.d[p * 4 + 3] !== 255) continue;
          const sa = step.get([...ga.d.slice(p * 4, p * 4 + 3)].join(',')), sb = step.get([...gb.d.slice(p * 4, p * 4 + 3)].join(','));
          compared++;
          if (!sa || !sb || sa[0] !== sb[0] || Math.abs(sa[1] - sb[1]) > 1) far++;
        }
      }
      expect(compared).toBeGreaterThan(5000);
      expect(far).toBe(0);
    }
  });

  test('a vertex goes when only its region uses it, or when it lies on a straight seam between two regions', () => {
    // a 2 × 2 patch of squares in one plane (an open patch: its outline vertices are kept, as a closed mesh has none)
    const P = new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0, 1, 1, 0, 2, 1, 0, 0, 2, 0, 1, 2, 0, 2, 2, 0]);
    const q = (a: number, b: number, c: number, d: number) => [a, b, c, a, c, d];
    const I = new Uint32Array([...q(0, 1, 4, 3), ...q(1, 2, 5, 4), ...q(3, 4, 7, 6), ...q(4, 5, 8, 7)]);
    const has = (d: { positions: Float32Array }, x: number, y: number) => Array.from({ length: d.positions.length / 3 }, (_, i) => i).some(i => d.positions[i * 3] === x && d.positions[i * 3 + 1] === y);
    // one region: the centre goes, the outline of eight stays (six triangles)
    const one = decimate(P, I, new Int32Array(8), 1);
    expect(one.indices.length / 3).toBe(6);
    expect(has(one, 1, 1)).toBe(false);
    // left and right columns: the seam's middle vertex is straight and both remove it; the seam's ends stay
    const two = decimate(P, I, Int32Array.from([0, 0, 1, 1, 0, 0, 1, 1]), 1);
    expect(two.indices.length / 3).toBe(6);
    expect([has(two, 1, 1), has(two, 1, 0), has(two, 1, 2)]).toEqual([false, true, true]);
    // smooth triangles never join
    expect(decimate(P, I, new Int32Array(8).fill(-1), 1).indices.length / 3).toBe(8);
  });
});

describe('the field\'s solid buckets (§6.4)', () => {
  test('give the same distance, sign and paint as every solid', () => {
    for (const scene of [figure(), hut()]) {
      const f = sceneField(scene), [x0, y0, z0, x1, y1, z1] = f.bounds!, geo = f.solids.filter(s => s.geometry);
      const brute = (x: number, y: number, z: number) => Math.min(...geo.map(s => s.sdf(x, y, z)));
      let n = 0;
      for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) for (let l = 0; l <= 24; l++) {
        const p: V3 = [x0 - 1 + ((x1 - x0 + 2) * i) / 24, y0 - 1 + ((y1 - y0 + 2) * j) / 24, z0 - 1 + ((z1 - z0 + 2) * l) / 24], d = brute(...p);
        expect(f.sdf(...p)).toBe(d);
        expect(Math.sign(f.sign(...p)) || 1).toBe(Math.sign(d) || 1);
        if (Math.abs(d) < 0.5) {
          const nn = f.normal(...p), probe: V3 = [p[0] - nn[0] * (0.5 / f.k), p[1] - nn[1] * (0.5 / f.k), p[2] - nn[2] * (0.5 / f.k)];
          let hit, near = f.solids[0], nd = Infinity;
          for (const s of f.solids) { const v = s.sdf(...probe); if (v <= 0) hit = s; if (s.geometry && v < nd) { nd = v; near = s; } }
          expect(f.paint(p, nn)).toBe(hit ?? near);
          n++;
        }
      }
      expect(n).toBeGreaterThan(100);
    }
  });
});

test('levels of detail from reused samples are each under their budget (§6.4)', () => {
  for (const [scene, budget] of [[figure(), 4000], [hut(), 3000], [crate(), 1500]] as const) {
    const f = sceneField(scene), [x0, y0, z0, x1, y1, z1] = f.bounds!, pad = 1 / scene.k, box: [number, number, number, number, number, number] = [x0 - pad, y0 - pad, z0 - pad, x1 + pad, y1 + pad, z1 + pad];
    let prev = contourBudget(f.sdf, (x, y, z) => f.normal(x, y, z), box, budget, undefined, { sign: f.sign });
    for (let i = 1; i < 4; i++) {
      const b = Math.max(60, Math.floor(budget / 4 ** i)), c = contourBudget(f.sdf, (x, y, z) => f.normal(x, y, z), box, b, undefined, { sign: f.sign, from: prev });
      expect(c.indices.length / 3).toBeGreaterThan(0);
      expect(c.indices.length / 3).toBeLessThanOrEqual(b);
      prev = c;
    }
  }
});
