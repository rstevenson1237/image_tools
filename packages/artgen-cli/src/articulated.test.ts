// Articulated models (A4a, docs/BREADTH3D.md §4.2 and §4.9 accept 2 and 9): the bench tank exports `tank.parts.glb`, a
// node per joint at its pivot; loaded as a glTF viewer would (a three.js node tree, through the runtime's
// `articulatedModel`), turning the turret by 90° moves the barrel's tip where the recipe's own turn puts it. Every parts
// check has a scene that trips it, and `generateModel` gives the command line's bytes and key.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AnimationClip, Group, Object3D, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  articulatedChecks, buildArticulated, dirContext, generateCandidates, glbAccessor, parts3d, readGlb, Scene3D, type JointDef, type Spec3,
} from 'artgen-core';
import { directionHash, generateModel, requestKey } from 'artgen-generate';
import { articulatedModel } from 'artgen-runtime/three';
import { openAsset, versionsIn } from './asset.ts';
import { BENCH_ROOT } from './bench.ts';
import { main } from './cli.ts';
import { meshExport, recipeOf } from './mesh.ts';

const run = async (...args: string[]) => {
  const out: string[] = [], log = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  const err = vi.spyOn(console, 'error').mockImplementation((...a) => { out.push(a.join(' ')); });
  try { return { code: await main(args), out: out.join('\n') }; } finally { log.mockRestore(); err.mockRestore(); }
};
afterEach(() => vi.restoreAllMocks());
const TANK = join(BENCH_ROOT, 'a4', 'tank');

/** What GLTFLoader gives for a `.glb`, without textures: the node tree (names, TRS), the clips, and the file's extras as userData. */
export function loadNodes(bytes: Uint8Array) {
  const g = readGlb(bytes), j = g.json, objs: Object3D[] = j.nodes.map((n: any) => {
    const o = new Object3D();
    o.name = n.name ?? '';
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.mesh !== undefined) o.userData.mesh = n.mesh;
    return o;
  });
  j.nodes.forEach((n: any, i: number) => (n.children ?? []).forEach((c: number) => objs[i].add(objs[c])));
  const scene = new Group();
  for (const r of j.scenes[0].nodes) scene.add(objs[r]);
  const animations = (j.animations ?? []).map((a: any) => new AnimationClip(a.name, -1, a.channels.map((c: any) => {
    const s = a.samplers[c.sampler], times = Array.from(glbAccessor(g, s.input).data), values = Array.from(glbAccessor(g, s.output).data), name = objs[c.target.node].name;
    return c.target.path === 'rotation' ? new QuaternionKeyframeTrack(`${name}.quaternion`, times, values) : new VectorKeyframeTrack(`${name}.position`, times, values);
  })));
  return { g, scene, animations, userData: { artgen: j.extras.artgen }, objs };
}

describe('the bench tank', () => {
  test('artgen mesh writes tank.parts.glb: hull, turret, gun, barrel and road wheels as nodes on their pivots, every check passing', async () => {
    const out = mkdtempSync(join(tmpdir(), 'artgen-parts-')), { code, out: text } = await run('mesh', TANK, '--out', out);
    expect(code, text).toBe(0);
    expect(text).not.toMatch(/FAIL|flag/);
    expect(text).toMatch(/articulated: 16 parts/);
    const { g, scene, animations, userData } = loadNodes(new Uint8Array(readFileSync(join(out, 'tank.parts.glb'))));
    const art = g.json.extras.artgen;
    expect(art.form).toBe('articulated');
    expect(art.parts.map((p: any) => p.name).slice(0, 4)).toEqual(['hull', 'turret', 'gun', 'barrel']);
    expect(art.parts.find((p: any) => p.name === 'wheel-l1')).toMatchObject({ kind: 'spin', parent: 'hull' });
    expect(art.parts.find((p: any) => p.name === 'wheel-l1').radius).toBeCloseTo(0.4, 6);
    expect(art.parts.find((p: any) => p.name === 'gun').limits).toEqual([-5, 20]);
    expect(g.json.materials).toHaveLength(art.lods.length);
    expect(animations.map((a: AnimationClip) => a.name)).toEqual(['walk', 'attack']);
    // one material per level, shared by every part; each part's mesh nodes are named <joint>_LOD<n>
    expect(g.json.nodes.filter((n: any) => n.mesh !== undefined).map((n: any) => n.name)).toContain('turret_LOD0');
    for (const m of g.json.meshes) expect(m.primitives[0].material).toBe(Number(m.name.match(/_LOD(\d+)$/)[1]));

    // turning the turret's node by 90°: the barrel tip moves as the recipe's yaw about z would move it
    const m = await articulatedModel({ loadAsync: async () => ({ scene, animations, userData }) }, 'tank.parts.glb');
    const barrel = m.parts.barrel, mesh = barrel.children.find(c => c.name === 'barrel_LOD0')!;
    const P = glbAccessor(g, g.json.meshes[mesh.userData.mesh].primitives[0].attributes.POSITION);
    let tip = 0;
    for (let i = 0; i < P.count; i++) if (P.data[i * 3 + 2] > P.data[tip * 3 + 2]) tip = i;
    const local = () => mesh.localToWorld(new Vector3(P.data[tip * 3], P.data[tip * 3 + 1], P.data[tip * 3 + 2]));
    scene.updateMatrixWorld(true);
    const before = local(), pivot = m.parts.turret.getWorldPosition(new Vector3());
    m.set('turret', 90); scene.updateMatrixWorld(true);
    const after = local();
    // artgen's yaw turns x toward y (its forward); glTF's z is artgen's y: a tip ahead (+z) swings to −x
    const d = before.clone().sub(pivot);
    expect(after.x - pivot.x).toBeCloseTo(-d.z, 4);
    expect(after.y - pivot.y).toBeCloseTo(d.y, 4);
    expect(after.z - pivot.z).toBeCloseTo(d.x, 4);
    expect(d.z).toBeGreaterThan(2);
    // limits clamp; a slide moves the node; wheels roll from their radius
    m.set('gun', 45); expect(m.values.gun).toBe(20);
    m.set('barrel', -1); expect(m.values.barrel).toBeCloseTo(-0.4, 6);
    m.roll(Math.PI * 0.4); expect(m.values['wheel-r1']).toBeCloseTo(180, 4);
    // a clip drives the joints it animates
    m.set('barrel', 0).play('attack', { fade: 0 }).update(50);
    expect(m.parts.barrel.position.z).toBeLessThan(m.parts.gun.position.z + 1);
    expect(() => m.set('tail', 1)).toThrow(/no joint tail/);
  }, 120_000);

  test('generateModel gives the command line\'s bytes, form and key; requestKey covers the articulated model', async () => {
    const a = openAsset(TANK), out = mkdtempSync(join(tmpdir(), 'artgen-parts-gen-')), cli = await meshExport(a, { out });
    expect(cli.form).toBe('articulated');
    const recipe = await recipeOf(a, versionsIn(a).filter(v => v.startsWith('base.')).pop()!), g = generateModel(recipe, a.dir);
    expect(g.form).toBe('articulated');
    expect(g.rigged).toBe(false);
    expect(Buffer.from(g.glb).equals(readFileSync(join(out, 'tank.parts.glb')))).toBe(true);
    expect(g.key).toBe(requestKey(recipe.entry, directionHash(a.dir), 'model'));
    expect(g.info.parts!.map(p => p.name)).toEqual(cli.parts!.map(p => p.name));
    expect(g.info.height).toBeGreaterThan(2); expect(g.info.height).toBeLessThan(2.6);
    expect(g.info.bounds[1]).toBeCloseTo(0, 2);
    expect(g.info.clips).toEqual({ walk: { duration: 0.5, loop: true }, attack: { duration: 0.375, loop: false } });
    // asked as a static model, it is one mesh
    expect(generateModel(recipe, a.dir, {}, { form: 'static' }).form).toBe('static');
  }, 120_000);
});

describe('the parts checks', () => {
  const [direction] = generateCandidates({ pitch: 'A strategy game of iron tanks on a muddy plain.' }), dir = dirContext(direction);
  const box = (x: number, y: number, z: number, w: number, d: number, h: number, bone?: string, mat = 'metal'): Spec3 => ({ type: 'box', x, y, z, w, d, h, mat, ...(bone && { bone }) });
  const build = (joints: JointDef[], specs: Spec3[], o: { look?: 'pbr' | 'baked'; budget?: number } = {}) => {
    const pose = parts3d(joints).bind(), s = new Scene3D(dir, { k: 1, parts: pose });
    s.add(...specs);
    const m = buildArticulated(s, { budget: o.budget ?? 1500, look: o.look, clips: [], lods: 1 });
    return Object.fromEntries(articulatedChecks(m, { budget: o.budget ?? 1500, metresPerUnit: 0.1, bones: specs.map(x => x.bone) }).map(c => [c.id, c]));
  };
  const hull: JointDef = { name: 'hull', pivot: [0, 0, 0], kind: 'fixed' };
  const lid = (o: Partial<JointDef> = {}): JointDef => ({ name: 'lid', parent: 'hull', pivot: [0, 0, 6], kind: 'hinge', axis: [1, 0, 0], limits: [-100, 0], ...o });
  const chest = [box(0, 0, 0, 10, 6, 6, 'hull'), box(0, 0, 6, 10, 6, 2, 'lid')];

  test('a sound chest with a hinged lid passes them all', () => {
    const c = build([hull, lid()], chest);
    for (const id of ['parts-tree', 'parts-bound', 'parts-pivot', 'parts-sweep', 'parts-budget', 'parts-baked-light', 'part-lost', 'mesh-closed']) expect(c[id].status, `${id}: ${c[id].detail}`).toBe('pass');
  });
  test('parts-tree fails a missing parent, a cycle and two roots', () => {
    expect(build([hull, lid({ parent: 'box' })], chest)['parts-tree']).toMatchObject({ status: 'fail', detail: expect.stringMatching(/missing parent box/) });
    expect(build([hull, lid({ parent: undefined, kind: 'fixed' })], chest)['parts-tree'].detail).toMatch(/more than one root/);
    expect(build([{ ...hull, parent: 'lid' }, lid()], chest)['parts-tree'].detail).toMatch(/cycle/);
  });
  test('parts-bound fails a spec naming no joint, and flags a moving joint with no geometry', () => {
    expect(build([hull, lid()], [...chest, box(2, 2, 8, 2, 2, 2, 'knob')])['parts-bound']).toMatchObject({ status: 'fail', detail: expect.stringMatching(/not joints: knob/) });
    expect(build([hull, lid(), { name: 'latch', parent: 'lid', pivot: [5, 6, 7], kind: 'hinge', limits: [0, 90] }], chest)['parts-bound']).toMatchObject({ status: 'flag', detail: expect.stringMatching(/latch/) });
  });
  test('parts-pivot flags a pivot far from its part and its parent', () => {
    expect(build([hull, lid({ pivot: [0, 30, 20] })], chest)['parts-pivot']).toMatchObject({ status: 'flag', detail: expect.stringMatching(/lid/) });
  });
  test('parts-sweep flags a barrel that cuts the hull when it aims down', () => {
    // the barrel hangs off the turret over a long hull: aimed 40° down, its end goes into the hull
    const turret: JointDef = { name: 'turret', parent: 'hull', pivot: [5, 4, 6], kind: 'yaw' }, gun: JointDef = { name: 'barrel', parent: 'turret', pivot: [5, 7, 8], kind: 'pitch', limits: [-40, 10] };
    const specs = [box(0, 0, 0, 10, 24, 6, 'hull'), box(3, 2, 6, 4, 5, 4, 'turret'), { type: 'capsule', a: [5, 7, 8], b: [5, 20, 8], r: 1, mat: 'metal', bone: 'barrel' } as Spec3];
    expect(build([hull, turret, gun], specs)['parts-sweep']).toMatchObject({ status: 'flag', detail: expect.stringMatching(/barrel cuts hull/) });
    expect(build([hull, turret, { ...gun, limits: [0, 10] }], specs)['parts-sweep'].status).toBe('pass');
  });
  test('parts-budget fails a level over its budget; parts-baked-light flags baked light on moving parts', () => {
    expect(build([hull, lid()], chest, { budget: 12 })['parts-budget'].status).toBe('fail');
    expect(build([hull, lid()], chest, { look: 'baked' })['parts-baked-light'].status).toBe('flag');
  });
});
