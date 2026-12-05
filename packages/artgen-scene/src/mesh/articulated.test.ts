// A4a (docs/BREADTH3D.md §4.2): rigid parts on pivots. The joint set and its poses, specs turned by any rigid transform,
// a bench tank meshed part by part, its .glb evaluated as a glTF viewer would (turning the turret node moves the barrel
// tip where the model frame says), and a test for each check of §4.2.5.
import { describe, expect, test } from 'vitest';
import { dirContext, parseDirection, type Direction } from '../direction.ts';
import { axisAngle, parts3d, type JointDef, type PartsPose } from '../anim/parts3d.ts';
import { Scene3D, type Spec3, type V3 } from '../t2/scene3d.ts';
import { moveSpec, rigidSpec, specBounds } from '../t2/rigid.ts';
import { specSdf } from './field.ts';
import { accessor, readGlb, type Glb } from './gltf.ts';
import { articulatedChecks, articulatedGlb, buildArticulated, glJointValue, partBudgets, partMesh, sweepValues } from './articulated.ts';
import { quatOf } from './rigged.ts';

const RAMPS = { olive: ['#a0b070', '#708048', '#404828'], steel: ['#c0c8d0', '#808890', '#404850'], rubber: ['#505050', '#303030', '#181818'], paint: ['#e0e0d0', '#c0c0b0', '#909080'] };
const dir: Direction = parseDirection({ id: 'tank', version: 1, status: 'locked', camera: { view: 'iso' }, scale: { vehicle: 48 }, palette: { ramps: RAMPS, outline: '#101014' }, shading: { bands: 3 } });
const dc = dirContext(dir);
const S = 0.25; // metres per model unit

/** The bench tank's joints: a hull, a turret that turns, a barrel that lifts, four wheels. `down` is how far the barrel may dip. */
const joints = (down = 10, extra: JointDef[] = []): JointDef[] => [
  { name: 'hull', pivot: [0, 0, 1.5], kind: 'fixed' },
  { name: 'turret', parent: 'hull', pivot: [0, 0, 4.5], kind: 'yaw' },
  { name: 'barrel', parent: 'turret', pivot: [0, 2.5, 5.75], kind: 'pitch', limits: [-down, 20] },
  ...(['fl', 'fr', 'bl', 'br'] as const).map(w => ({ name: `wheel-${w}`, parent: 'hull', pivot: [w[1] === 'l' ? 5.5 : -5.5, w[0] === 'f' ? 5 : -5, 1.5] as V3, kind: 'spin' as const, radius: 1.5 })),
  ...extra,
];
const CLIPS = { attack: (t: number) => ({ barrel: 15 * Math.sin(Math.PI * t) }), move: (t: number) => Object.fromEntries(['fl', 'fr', 'bl', 'br'].map(w => [`wheel-${w}`, 360 * t])) };
const CLIP_SPECS = [{ state: 'idle', duration: 2, loop: true }, { state: 'attack', duration: 0.5, loop: false }, { state: 'move', duration: 1, loop: true }];
const TIP: V3 = [0, 10, 5.75];

/** The bench tank, built in a pose as a recipe does: every part in the bind pose, moved by `pose.move`. */
function tank(pose: PartsPose, o: { stray?: boolean } = {}): Scene3D {
  const m = new Scene3D(dc, { k: 2, parts: pose });
  const add = (s: Spec3) => m.add(pose.move(s, 2));
  add({ type: 'box', name: 'hull', x: -5, y: -7, z: 1.5, w: 10, d: 14, h: 3, mat: 'olive' });
  add({ type: 'slab', name: 'star', x: -1, y: -2, z: 4.25, w: 2, d: 2, h: 0.5, mat: 'paint' });
  add({ type: 'group', name: 'turret', bone: 'turret', children: [
    { type: 'box', x: -3, y: -3, z: 4.5, w: 6, d: 6, h: 2.5, mat: 'olive' },
    { type: 'slab', name: 'band', x: -3, y: -3, z: 6.5, w: 6, d: 6, h: 0.5, mat: 'paint' },
  ] });
  add({ type: 'capsule', name: 'barrel', a: [0, 2.5, 5.75], b: TIP, r: 0.6, mat: 'steel', bone: 'barrel' });
  for (const w of ['fl', 'fr', 'bl', 'br']) {
    const x = w[1] === 'l' ? 5 : -5, y = w[0] === 'f' ? 5 : -5;
    add({ type: 'capsule', name: `wheel-${w}`, a: [x, y, 1.5], b: [x + (x > 0 ? 1 : -1), y, 1.5], r: 1.5, mat: 'rubber', bone: `wheel-${w}` });
  }
  if (o.stray) add({ type: 'box', name: 'aerial', x: 3, y: -6, z: 4.5, w: 0.5, d: 0.5, h: 3, mat: 'steel', bone: 'antenna' });
  return m;
}

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('the joint set', () => {
  test('poses compose parent first; place, matrix and clamping', () => {
    const P = parts3d(joints(), { clips: CLIPS });
    expect(P.problems).toEqual([]);
    expect(P.clips).toEqual(['attack', 'move']);
    expect(P.bind().bind).toBe(true);
    expect(P.pose('idle', 0.5).bind).toBe(true);
    // yaw +90 about z: forward (+y) turns to −x, and the barrel goes with the turret
    const p = P.pose('idle', 0, { values: { turret: 90 } }), tip = p.place('barrel', TIP);
    expect(tip[0]).toBeCloseTo(-10, 9); expect(tip[1]).toBeCloseTo(0, 9); expect(tip[2]).toBeCloseTo(5.75, 9);
    // pitch +20 about x lifts the barrel; −30 is clamped to the limit −10
    const up = P.pose('idle', 0, { values: { barrel: 20 } }).place('barrel', TIP);
    expect(up[2]).toBeCloseTo(5.75 + 7.5 * Math.sin(Math.PI / 9), 9);
    expect(P.pose('idle', 0, { values: { barrel: -30 } }).values.barrel).toBe(-10);
    expect(P.pose('attack', 0.5).values.barrel).toBeCloseTo(15, 9);
    expect(() => P.pose('idle', 0, { values: { tail: 3 } })).toThrow(/tail, which is not a joint/);
  });

  test('declaring a joint: limits, a wheel radius, a known kind; tree faults are reported, not thrown', () => {
    expect(() => parts3d([{ name: 'lid', pivot: [0, 0, 0], kind: 'hinge' }])).toThrow(/a hinge joint needs limits/);
    expect(() => parts3d([{ name: 'w', pivot: [0, 0, 0], kind: 'spin' }])).toThrow(/a spin joint needs its radius/);
    expect(() => parts3d([{ name: 'w', pivot: [0, 0, 0], kind: 'twist' as never }])).toThrow(/kind must be one of/);
    for (const name of ['door.leaf', 'wheel fl', 'a/b', '']) expect(() => parts3d([{ name, pivot: [0, 0, 0], kind: 'fixed' }])).toThrow(/a joint name may not/);
    expect(parts3d([{ name: 'a', pivot: [0, 0, 0], kind: 'fixed' }, { name: 'b', pivot: [0, 0, 0], kind: 'fixed' }]).problems.join()).toMatch(/2 roots/);
    expect(parts3d([{ name: 'a', pivot: [0, 0, 0], kind: 'fixed' }, { name: 'b', parent: 'c', pivot: [0, 0, 0], kind: 'yaw' }, { name: 'c', parent: 'b', pivot: [0, 0, 0], kind: 'yaw' }]).problems.join()).toMatch(/a cycle: b → c, c → b/);
    expect(parts3d([{ name: 'a', pivot: [0, 0, 0], kind: 'fixed' }, { name: 'b', parent: 'x', pivot: [0, 0, 0], kind: 'yaw' }]).problems.join()).toMatch(/b names a missing parent x/);
  });

  test('rigidSpec: the distance and the box follow the transform; the identity and the bind pose return the spec itself', () => {
    const box: Spec3 = { type: 'box', x: 0, y: 0, z: 0, w: 4, d: 2, h: 1, mat: 'olive', name: 'b' };
    expect(rigidSpec(box, { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] })).toBe(box);
    const R = axisAngle([0, 0, 1], 30), m = { R, t: [1, 2, 0] as V3 }, turned = rigidSpec(box, m);
    expect(turned.type).toBe('sdf');
    expect(turned.mat).toBe('olive'); expect(turned.name).toBe('b');
    const own = specSdf(box, 1);
    for (const p of [[0.5, 0.5, 0.5], [3.9, 1.9, 0.9], [5, 1, 0.5], [2, -1, 0.5]] as V3[]) {
      const q: V3 = [R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + 1, R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + 2, p[2]];
      expect(turned.fn!(...q)).toBeCloseTo(own(...p), 9);
      const [x0, y0, z0, x1, y1, z1] = turned.bbox!;
      if (own(...p) <= 0) expect(q[0] >= x0 && q[1] >= y0 && q[2] >= z0 && q[0] <= x1 && q[1] <= y1 && q[2] <= z1).toBe(true);
    }
    // a group keeps its children's materials, a slab stays a slab, a group's own transform stays on it
    const g = rigidSpec({ type: 'group', translate: [2, 0, 0], children: [box, { ...box, type: 'slab', mat: 'paint' }] }, m);
    expect(g.translate).toEqual([2, 0, 0]);
    expect(g.children!.map(c => [c.type, c.mat])).toEqual([['sdf', 'olive'], ['slab', 'paint']]);
    expect(specBounds({ type: 'capsule', a: [0, 0, 0], b: [2, 0, 0], r: 1, translate: [0, 0, 3] })).toEqual([-1, -1, 2, 3, 1, 4]);
    const P = parts3d(joints());
    expect(moveSpec(box, P.bind())).toBe(box);
  });

  test('a posed scene draws the turned parts: the turret at 90° puts the barrel over −x', () => {
    const P = parts3d(joints(), { clips: CLIPS }), cells = (s: Scene3D, part: string) => { const v = s.voxelSet(); return v.cells.filter(c => v.parts[c.part] === part); };
    const bind = tank(P.bind()), turned = tank(P.pose('idle', 0, { values: { turret: 90 } }));
    const xs = (s: Scene3D) => cells(s, 'barrel').map(c => c.v[0] / 2);
    expect(Math.max(...xs(bind))).toBeLessThan(1);
    expect(Math.min(...xs(turned))).toBeLessThan(-9);
    // a slab on the turret turns with it and still only paints the turret
    expect(cells(turned, 'band').length).toBeGreaterThan(0);
  });
});

/** World matrices (column-major 4×4) of every node, as a glTF viewer composes them, with node TRS overrides. */
function worlds(g: Glb, over: Record<string, { r?: number[]; t?: number[] }> = {}): number[][] {
  const out: number[][] = [], N = g.json.nodes;
  const local = (n: any) => {
    const o = over[n.name] ?? {}, [x, y, z, w] = o.r ?? n.rotation ?? [0, 0, 0, 1], t = o.t ?? n.translation ?? [0, 0, 0];
    return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, t[0], t[1], t[2], 1];
  };
  const mul = (A: number[], B: number[]) => { const r = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) for (let k = 0; k < 4; k++) r[c * 4 + rr] += A[k * 4 + rr] * B[c * 4 + k]; return r; };
  const visit = (i: number, up: number[]) => { out[i] = mul(up, local(N[i])); for (const c of N[i].children ?? []) visit(c, out[i]); };
  visit(0, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return out;
}
const at = (M: number[], p: number[]): V3 => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];

/** A vertex of a mesh node in the world: by default the one farthest along the model's forward (+y → glTF +z) in the bind pose. */
function tipOf(g: Glb, node: string, W: number[][], W0 = W): V3 {
  const i = g.json.nodes.findIndex((n: any) => n.name === node), pos = accessor(g, g.json.meshes[g.json.nodes[i].mesh].primitives[0].attributes.POSITION);
  const p = (M: number[], v: number) => at(M, [pos.data[v * 3], pos.data[v * 3 + 1], pos.data[v * 3 + 2]]);
  let best = 0;
  for (let v = 1; v < pos.count; v++) if (p(W0[i], v)[2] > p(W0[i], best)[2]) best = v;
  return p(W[i], best);
}

describe('the bench tank', () => {
  const P = parts3d(joints(), { clips: CLIPS }), scene = tank(P.bind());
  const model = buildArticulated(scene, { budget: 3000, clips: CLIP_SPECS, lods: 3 });
  const glb = articulatedGlb(model, { name: 'tank', metresPerUnit: S }), g = readGlb(glb);

  test('each part is meshed on its own, closed, inside its share; one atlas per level', () => {
    expect(model.joints).toEqual(['hull', 'turret', 'barrel', 'wheel-fl', 'wheel-fr', 'wheel-bl', 'wheel-br']);
    expect([...model.geometry.keys()].sort()).toEqual([...model.joints].sort());
    const l0 = model.lods[0];
    expect(model.lods.map(l => l.budget)).toEqual([...model.lods.map(l => l.budget)].sort((a, b) => b - a));
    expect(l0.budget).toBeLessThanOrEqual(3000);
    for (const [j, name] of model.joints.entries()) {
      const n = partMesh(l0, j).indices.length / 3;
      expect(n, name).toBeGreaterThan(0);
      expect(n, name).toBeLessThanOrEqual(l0.budgets[name]);
    }
    expect(Math.min(...Object.values(model.lods[model.lods.length - 1].budgets))).toBeGreaterThanOrEqual(60);
    // every part with geometry is in every level
    for (const l of model.lods) for (const j of model.joints.keys()) expect(partMesh(l, j).indices.length, `${model.joints[j]} in a level`).toBeGreaterThan(0);
    expect(partBudgets({ a: 1, b: 3 }, 1000)).toEqual({ a: 60 + 220, b: 60 + 660 });
    // the hull's decal is the hull's: no turret triangle is painted by it
    const m = l0.result.mesh, labels = new Set([...m.part].map((p, t) => `${model.joints[l0.joint[t]]}|${m.parts[p]}`));
    expect([...labels].filter(l => l.includes('star')).every(l => l.startsWith('hull|'))).toBe(true);
    const checks = articulatedChecks(model, { budget: 3000, metresPerUnit: S });
    expect(checks.filter(c => c.status !== 'pass' && c.status !== 'skip'), JSON.stringify(checks, null, 1)).toEqual([]);
    expect(checks.map(c => c.id)).toEqual(['mesh-closed', 'mesh-budget', 'mesh-scale', 'uv-bounds', 'uv-overlap', 'texel-density', 'parts-tree', 'parts-bound', 'parts-pivot', 'parts-sweep', 'parts-budget', 'parts-baked-light']);
  }, 60_000);

  test('the .glb: a node per joint at its pivot, a mesh node per part and level, one material per level, the clips', () => {
    const N = g.json.nodes, names = N.map((n: any) => n.name);
    expect(names[0]).toBe('tank');
    for (const j of model.joints) { expect(names).toContain(j); for (let i = 0; i < model.lods.length; i++) expect(names).toContain(`${j}_LOD${i}`); }
    expect(N[0].children.map((c: number) => N[c].name)).toEqual(['hull']);
    const hull = N.find((n: any) => n.name === 'hull');
    expect(hull.children.map((c: number) => N[c].name)).toEqual(expect.arrayContaining(['turret', 'wheel-fl', 'hull_LOD0']));
    expect(g.json.materials.length).toBe(model.lods.length);
    expect(g.json.skins).toBeUndefined();
    // the root's footprint centre on the ground: the hull's pivot is at (0, 1.5, 0) units → metres
    expect(hull.translation).toEqual([0, 1.5 * S, 0]);
    const art = g.json.extras.artgen;
    expect(art.form).toBe('articulated');
    expect(art.parts.find((p: any) => p.name === 'wheel-fl')).toMatchObject({ kind: 'spin', parent: 'hull', radius: 1.5 * S, pivot: [5.5 * S, 1.5 * S, 5 * S] });
    expect(art.lods.map((l: any) => l.name)).toEqual(model.lods.map((_, i) => `_LOD${i}`));
    expect(g.json.animations.map((a: any) => a.name)).toEqual(['idle', 'attack', 'move']);
    const attack = g.json.animations[1], barrel = N.findIndex((n: any) => n.name === 'barrel');
    expect(attack.channels.find((c: any) => c.target.node === barrel).target.path).toBe('rotation');
  });

  test('turning the turret node by 90° moves the barrel tip by the chord, to where the model frame puts it', () => {
    const W0 = worlds(g), tip0 = tipOf(g, 'barrel_LOD0', W0);
    const turret = g.json.extras.artgen.parts.find((p: any) => p.name === 'turret'), a = turret.axis, h = Math.SQRT1_2;
    // as an engine does: a quaternion about the listed axis by the value
    const W1 = worlds(g, { turret: { r: [a[0] * h, a[1] * h, a[2] * h, h] } }), tip1 = tipOf(g, 'barrel_LOD0', W1, W0);
    const r = Math.hypot(tip0[0] - turret.pivot[0], tip0[2] - turret.pivot[2]);
    expect(Math.abs(dist(tip0, tip1) - 2 * r * Math.sin(Math.PI / 4))).toBeLessThan(1e-4);
    expect(Math.abs(tip1[1] - tip0[1])).toBeLessThan(1e-4);
    // a positive yaw turns forward (+y, glTF +z) to the model's −x
    expect(tip1[0]).toBeCloseTo(-tip0[2], 4);
    // and the node rotation a value gives is the same turn
    const q = glJointValue(P.joints[1], 90, S).r!;
    expect(q.map(v => Math.round(v * 1e6) / 1e6)).toEqual([a[0] * h, a[1] * h, a[2] * h, h].map(v => Math.round(v * 1e6) / 1e6));
    // a value moves the mesh where `place` moves the model's points
    const want = P.pose('idle', 0, { values: { turret: 90, barrel: 12 } }).place('barrel', TIP);
    const W2 = worlds(g, { turret: { r: glJointValue(P.joints[1], 90, S).r }, barrel: { r: glJointValue(P.joints[2], 12, S).r } });
    const bi = g.json.nodes.findIndex((n: any) => n.name === 'barrel'), pv = g.json.extras.artgen.parts.find((p: any) => p.name === 'barrel').pivot;
    // the mesh holds the tip relative to the barrel's pivot, in glTF's frame
    const got = at(W2[bi], [(TIP[0] - model.origin[0]) * S - pv[0], TIP[2] * S - pv[1], (TIP[1] - model.origin[1]) * S - pv[2]]);
    expect(got[0]).toBeCloseTo((want[0] - model.origin[0]) * S, 4);
    expect(got[1]).toBeCloseTo(want[2] * S, 4);
    expect(got[2]).toBeCloseTo((want[1] - model.origin[1]) * S, 4);
    expect(quatOf(axisAngle([0, 0, 1], 0))).toEqual([0, 0, 0, 1]);
  });
});

describe('the parts checks', () => {
  const build = (scene: Scene3D, look: 'pbr' | 'baked' = 'pbr') =>
    articulatedChecks(buildArticulated(scene, { budget: 1200, clips: [], lods: 1, look }), { budget: 1200, metresPerUnit: S });
  const status = (cs: ReturnType<typeof articulatedChecks>, id: string) => cs.find(c => c.id === id)!;

  test('parts-sweep flags a barrel that cuts the hull when it aims down, and passes the bench tank', () => {
    const P = parts3d(joints(45)), cs = build(tank(P.bind()));
    expect(status(cs, 'parts-sweep')).toMatchObject({ status: 'flag', detail: expect.stringMatching(/^barrel cuts hull at -45°/) });
    expect(sweepValues(P.joints[2])).toEqual([-45, -36.875, -28.75, -20.625, -12.5, -4.375, 3.75, 11.875, 20]);
    expect(sweepValues(P.joints[1])).toEqual([0, 40, 80, 120, 160, 200, 240, 280, 320]);
  }, 60_000);

  test('parts-tree, parts-bound, parts-pivot and parts-baked-light', () => {
    const lid: JointDef = { name: 'hatch', parent: 'turret', pivot: [0, 0, 30], kind: 'hinge', limits: [0, 90] };
    const P = parts3d([...joints(), lid, { name: 'ghost', parent: 'nowhere', pivot: [0, 0, 0], kind: 'yaw' }]), scene = tank(P.bind(), { stray: true });
    scene.add({ type: 'box', name: 'hatch', x: -1, y: -1, z: 7, w: 2, d: 2, h: 0.5, mat: 'olive', bone: 'hatch' });
    const cs = build(scene, 'baked');
    expect(status(cs, 'parts-tree')).toMatchObject({ status: 'fail', detail: expect.stringMatching(/ghost names a missing parent nowhere/) });
    expect(status(cs, 'parts-bound')).toMatchObject({ status: 'fail', detail: expect.stringMatching(/specs name parts that are not joints: antenna/) });
    expect(status(cs, 'parts-pivot')).toMatchObject({ status: 'flag', detail: expect.stringMatching(/hatch/) });
    expect(status(cs, 'parts-baked-light')).toMatchObject({ status: 'flag', detail: expect.stringMatching(/turret/) });
    // a moving joint with no geometry is flagged
    const Q = parts3d([...joints(), { name: 'flag', parent: 'turret', pivot: [0, 0, 7], kind: 'yaw' }]);
    expect(status(build(tank(Q.bind())), 'parts-bound')).toMatchObject({ status: 'flag', detail: 'moving joints with no geometry: flag' });
  }, 60_000);

  test('parts-budget fails a level the parts cannot fit; mesh-closed runs per part', () => {
    const P = parts3d(joints()), m = buildArticulated(tank(P.bind()), { budget: 300, clips: [], lods: 1 }), cs = articulatedChecks(m, { budget: 300, metresPerUnit: S });
    expect(status(cs, 'parts-budget')).toMatchObject({ status: 'fail', detail: expect.stringMatching(/^LOD0 \d+\/300$/) });
    const l = m.lods[0], hull = m.joints.indexOf('hull');
    // drop one hull triangle: that part, and only that part, is open
    const keep = [...l.joint.keys()].filter(t => l.joint[t] !== hull || t !== l.joint.indexOf(hull)), mesh = l.result.mesh;
    const cut = { ...m, lods: [{ ...l, joint: Uint16Array.from(keep.map(t => l.joint[t])), result: { ...l.result, mesh: { ...mesh, indices: Uint32Array.from(keep.flatMap(t => [0, 1, 2].map(q => mesh.indices[t * 3 + q]))), part: Uint16Array.from(keep.map(t => mesh.part[t])), smooth: Uint8Array.from(keep.map(t => mesh.smooth[t])) } } }] };
    expect(status(articulatedChecks(cut, { budget: 300, metresPerUnit: S }), 'mesh-closed')).toMatchObject({ status: 'fail', detail: expect.stringMatching(/^hull: 3 unmatched edges \(/) });
  }, 60_000);

  test('the scene must carry the bind pose', () => {
    const P = parts3d(joints());
    expect(() => buildArticulated(new Scene3D(dc, { k: 2 }), { clips: [] })).toThrow(/no joint pose/);
    expect(() => buildArticulated(tank(P.pose('idle', 0, { values: { turret: 10 } })), { clips: [] })).toThrow(/not the bind pose/);
  });
});
