/**
 * Fewer triangles on flat faces (A6, docs/BREADTH3D.md §6.3). Dual contouring spends its budget evenly, so a plain box
 * at a prop's budget is 1,400 triangles. After contouring and before UVs:
 *
 *   1. Planar regions: neighbouring triangles join when their key is the same (the caller's: part and paint solid, and
 *      only faceted triangles), their normal is within 1° of the region's first triangle's and every corner lies on its
 *      plane. Smooth triangles keep their own region.
 *   2. A region that is a disc (one simple boundary loop) is triangulated again by ear clipping from its loop, so every
 *      vertex only it uses goes.
 *   3. A boundary vertex goes only when exactly two regions meet at it, both are triangulated again, and it lies on a
 *      straight line along the boundary between them: each removes it, so the mesh stays closed with no T-junction.
 *
 * Positions never move, so the surface is the one contoured. A region that cannot be triangulated keeps its triangles.
 */
import { timed } from './timing.ts';

export interface Decimated {
  positions: Float32Array;
  indices: Uint32Array;
  /** Per new triangle: an original triangle of its region (its part, shading and paint are the same). */
  from: Uint32Array;
}

/** Normals within this of a region's first triangle's join it. */
const COS_TOL = Math.cos((1 * Math.PI) / 180);

/**
 * Decimate an indexed, closed triangle mesh. `key` per triangle: triangles with the same key may join a region; a
 * negative key never joins. `h` is the contour's cell size (model units), which scales the flatness tolerance.
 */
export function decimate(P: Float32Array, I: Uint32Array, key: ArrayLike<number>, h: number): Decimated {
  return timed('decimate', () => run(P, I, key, h));
}

function run(P: Float32Array, I: Uint32Array, key: ArrayLike<number>, h: number): Decimated {
  const nt = I.length / 3, nv = P.length / 3, eps = 0.02 * h;
  const px = (v: number) => P[v * 3], py = (v: number) => P[v * 3 + 1], pz = (v: number) => P[v * 3 + 2];
  // face normals
  const fn = new Float64Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
    const ux = px(b) - px(a), uy = py(b) - py(a), uz = pz(b) - pz(a), vx = px(c) - px(a), vy = py(c) - py(a), vz = pz(c) - pz(a);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (l > 1e-12) { fn[t * 3] = nx / l; fn[t * 3 + 1] = ny / l; fn[t * 3 + 2] = nz / l; }
  }
  // the triangles on each undirected edge
  const ek = (a: number, b: number) => (a < b ? a * nv + b : b * nv + a), onEdge = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) {
    const k = ek(I[t * 3 + c], I[t * 3 + ((c + 1) % 3)]), l = onEdge.get(k);
    if (l) l.push(t); else onEdge.set(k, [t]);
  }
  // 1. planar regions, grown from each unassigned triangle in order
  const region = new Int32Array(nt).fill(-1), regions: { tris: number[]; n: [number, number, number] }[] = [];
  for (let s = 0; s < nt; s++) {
    if (region[s] >= 0) continue;
    const r = regions.length, n: [number, number, number] = [fn[s * 3], fn[s * 3 + 1], fn[s * 3 + 2]], tris = [s];
    regions.push({ tris, n });
    region[s] = r;
    if (key[s] < 0 || (n[0] === 0 && n[1] === 0 && n[2] === 0)) continue;
    const a0 = I[s * 3], d = n[0] * px(a0) + n[1] * py(a0) + n[2] * pz(a0);
    const onPlane = (v: number) => Math.abs(n[0] * px(v) + n[1] * py(v) + n[2] * pz(v) - d) <= eps;
    for (let q = 0; q < tris.length; q++) {
      const t = tris[q];
      for (let c = 0; c < 3; c++) {
        const l = onEdge.get(ek(I[t * 3 + c], I[t * 3 + ((c + 1) % 3)]))!;
        if (l.length !== 2) continue;
        const o = l[0] === t ? l[1] : l[0];
        if (region[o] >= 0 || key[o] !== key[s] || fn[o * 3] * n[0] + fn[o * 3 + 1] * n[1] + fn[o * 3 + 2] * n[2] < COS_TOL) continue;
        if (!onPlane(I[o * 3]) || !onPlane(I[o * 3 + 1]) || !onPlane(I[o * 3 + 2])) continue;
        region[o] = r;
        tris.push(o);
      }
    }
  }
  // each vertex's regions
  const vRegions: number[][] = Array.from({ length: nv }, () => []);
  for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) { const v = I[t * 3 + c], rs = vRegions[v]; if (!rs.includes(region[t])) rs.push(region[t]); }
  // 2. each region's boundary loop, when it is a disc with one simple loop
  const loops: (number[] | null)[] = regions.map(g => {
    if (g.tris.length < 2) return null;
    const verts = new Set<number>(), edges = new Set<number>(), dir = new Set<number>();
    for (const t of g.tris) for (let c = 0; c < 3; c++) {
      const a = I[t * 3 + c], b = I[t * 3 + ((c + 1) % 3)];
      verts.add(a); edges.add(ek(a, b)); dir.add(a * nv + b);
    }
    if (verts.size - edges.size + g.tris.length !== 1) return null;
    const next = new Map<number, number>();
    for (const t of g.tris) for (let c = 0; c < 3; c++) {
      const a = I[t * 3 + c], b = I[t * 3 + ((c + 1) % 3)];
      if (dir.has(b * nv + a)) continue;
      if (next.has(a)) return null;
      next.set(a, b);
    }
    if (next.size < 3) return null;
    const start = Math.min(...next.keys()), loop = [start];
    for (let v = next.get(start)!; v !== start; v = next.get(v)!) { if (v === undefined || loop.length > next.size) return null; loop.push(v); }
    if (loop.length !== next.size) return null;
    return loop;
  });
  const keep = loops.map(l => l !== null), onLoop = new Uint8Array(nv);
  for (const l of loops) if (l) for (const v of l) onLoop[v] = 1;
  // 3. which vertices go, given the regions being triangulated again; a region whose loop does not triangulate drops out
  const straight = (u: number, v: number, w: number) => {
    const ax = px(v) - px(u), ay = py(v) - py(u), az = pz(v) - pz(u), bx = px(w) - px(v), by = py(w) - py(v), bz = pz(w) - pz(v);
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx, la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz);
    return ax * bx + ay * by + az * bz > 0 && Math.hypot(cx, cy, cz) <= eps * Math.max(la, lb);
  };
  let tris: (number[] | null)[] = [];
  for (let pass = 0; pass < regions.length + 1; pass++) {
    const gone = new Uint8Array(nv);
    for (let v = 0; v < nv; v++) {
      const rs = vRegions[v];
      if (rs.length === 1) gone[v] = keep[rs[0]] && !onLoop[v] ? 1 : 0;
      else if (rs.length === 2 && keep[rs[0]] && keep[rs[1]]) {
        const l = loops[rs[0]]!, i = l.indexOf(v);
        gone[v] = i >= 0 && straight(l[(i + l.length - 1) % l.length], v, l[(i + 1) % l.length]) ? 1 : 0;
      }
    }
    let failed = false;
    tris = regions.map((g, r) => {
      if (!keep[r]) return null;
      const loop = loops[r]!.filter(v => !gone[v]), t = earClip(loop, g.n, P);
      if (!t) { keep[r] = false; failed = true; }
      return t;
    });
    if (!failed) break;
  }
  // the new triangles, regions in order of their first triangle, then the vertices used, in their old order
  const out: number[] = [], from: number[] = [];
  regions.forEach((g, r) => {
    const t = tris[r];
    if (t) { for (let i = 0; i < t.length; i += 3) { out.push(t[i], t[i + 1], t[i + 2]); from.push(g.tris[0]); } }
    else for (const s of g.tris) { out.push(I[s * 3], I[s * 3 + 1], I[s * 3 + 2]); from.push(s); }
  });
  const used = new Int32Array(nv).fill(-1);
  for (const v of out) used[v] = 0;
  let m = 0;
  for (let v = 0; v < nv; v++) if (used[v] === 0) used[v] = m++;
  const positions = new Float32Array(m * 3);
  for (let v = 0; v < nv; v++) if (used[v] >= 0) positions.set(P.subarray(v * 3, v * 3 + 3), used[v] * 3);
  return { positions, indices: Uint32Array.from(out, v => used[v]), from: Uint32Array.from(from) };
}

/**
 * Triangulate a simple polygon (vertex indices, counter-clockwise about `n`) by ear clipping, taking at each step the
 * ear whose smallest angle is largest. Null when it cannot (no ear left, or a degenerate loop).
 */
function earClip(loop: number[], n: [number, number, number], P: Float32Array): number[] | null {
  if (loop.length < 3) return null;
  // a basis of the plane with e1 × e2 = n, so the loop is counter-clockwise in it
  const ax = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  let e1 = [ax[1] * n[2] - ax[2] * n[1], ax[2] * n[0] - ax[0] * n[2], ax[0] * n[1] - ax[1] * n[0]];
  const l1 = Math.hypot(e1[0], e1[1], e1[2]);
  e1 = e1.map(x => x / l1);
  const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
  const X = (v: number) => P[v * 3] * e1[0] + P[v * 3 + 1] * e1[1] + P[v * 3 + 2] * e1[2], Y = (v: number) => P[v * 3] * e2[0] + P[v * 3 + 1] * e2[1] + P[v * 3 + 2] * e2[2];
  const poly = loop.map(v => ({ v, x: X(v), y: Y(v) })), out: number[] = [];
  let size = 0;
  for (const p of poly) size = Math.max(size, Math.abs(p.x - poly[0].x), Math.abs(p.y - poly[0].y));
  const tiny = 1e-9 * size * size;
  type Pt = { x: number; y: number };
  const cross = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const angle = (a: Pt, b: Pt, c: Pt) => { const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y; return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1)))); };
  while (poly.length > 3) {
    let best = -1, bestQ = -1;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[(i + poly.length - 1) % poly.length], b = poly[i], c = poly[(i + 1) % poly.length];
      if (cross(a, b, c) <= tiny) continue;
      // no other vertex inside the ear or on its edges
      let clear = true;
      for (const p of poly) {
        if (p === a || p === b || p === c) continue;
        if (cross(a, b, p) >= -tiny && cross(b, c, p) >= -tiny && cross(c, a, p) >= -tiny) { clear = false; break; }
      }
      if (!clear) continue;
      const q = Math.min(angle(c, a, b), angle(a, b, c), angle(b, c, a));
      if (q > bestQ + 1e-9) { bestQ = q; best = i; }
    }
    if (best < 0) return null;
    const a = poly[(best + poly.length - 1) % poly.length], b = poly[best], c = poly[(best + 1) % poly.length];
    out.push(a.v, b.v, c.v);
    poly.splice(best, 1);
  }
  if (cross(poly[0], poly[1], poly[2]) <= tiny) return null;
  out.push(poly[0].v, poly[1].v, poly[2].v);
  return out;
}
