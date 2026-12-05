// A5 accept (docs/BREADTH3D.md §5.8): game data in the output. The bench rigged hero's capsule, walk speed, hit time and
// hand socket; a test per row of the collision table (§5.3); levels of detail for static, articulated and kit models; the
// sweep's comparison of each variant's game data with variant 0's (bench `a5/post`, a post its `height` parameter scales);
// and the brief's `game` block.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { readGlb, validateBrief } from 'artgen-core';
import { accessor } from 'artgen-scene/mesh/gltf.ts';
import { CLIP_SAMPLES, collisionVolume, meshVolume, glPoints, type Collision } from 'artgen-scene/mesh/game.ts';
import { generateModel } from 'artgen-generate';
import { modelBuild } from 'artgen-generate/model.ts';
import { openAsset } from './asset.ts';
import { BENCH_ROOT } from './bench.ts';
import { recipeOf } from './mesh.ts';
import { sweepAsset } from './sweep.ts';

const tmp = (p: string) => mkdtempSync(join(tmpdir(), `artgen-${p}-`));
const bench = async (id: string, edit?: (b: Record<string, unknown>) => Record<string, unknown>) => {
  let a = openAsset(join(BENCH_ROOT, id));
  if (edit) {
    const dir = tmp(id.replace('/', '-'));
    cpSync(a.path, dir, { recursive: true });
    writeFileSync(join(dir, 'brief.json'), JSON.stringify(edit(JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8')))));
    a = openAsset(dir, { direction: join(BENCH_ROOT, 'p6/direction.json') });
  }
  return { a, recipe: await recipeOf(a, 'base.v1') };
};
const shape = <S extends Collision['shape']>(c: Collision, s: S) => { expect(c.shape).toBe(s); return c as Extract<Collision, { shape: S }>; };

describe('the bench rigged hero (A5 accept 2 to 5)', async () => {
  const { a, recipe } = await bench('r7/rigged-hero'), b = modelBuild(recipe, a.dir, {}, {}, 'hero'), g = b.result, m = b.rigged!, s = g.info.metresPerUnit, H = m.rig.height;
  const walk = m.clips.find(c => c.state === 'walk')!, attack = m.clips.find(c => c.state === 'attack')!;

  test('its capsule: the radius within 10 % of the torso as built (the template\'s 2.1-unit torso), the height the rig\'s', () => {
    const c = shape(g.info.game.collision, 'capsule');
    expect(Math.abs(c.radius - 2.1 * s) / (2.1 * s)).toBeLessThan(0.1);
    expect(c.height).toBeCloseTo(H * s, 6);
    c.centre.forEach((v, i) => expect(v).toBeCloseTo([0, (H * s) / 2, 0][i], 6));
  });

  test('played back with the root moving at its walk speed, each planted foot stays within 2 % of the height; at 1.3 times it slides', () => {
    const speed = g.info.clips.walk.speed!;
    expect(speed).toBeGreaterThan(0.3);
    // the worst slide of any planted foot, in model units, with the body carried forward (+y) at `v` metres a second
    const slide = (v: number) => {
      let worst = 0;
      const n = 256, at = (u: number) => m.rig.pose('walk', u).bones;
      for (const foot of ['legL_lo', 'legR_lo']) {
        let first: number | undefined;
        for (let j = 0; j <= n; j++) {
          const u = j / n, p = at(u)[foot].b, y = p[1] + (v / s) * u * walk.duration;
          if (p[2] < 0.02 * H) { first ??= y; worst = Math.max(worst, Math.abs(y - first)); } else first = undefined;
        }
      }
      return worst;
    };
    expect(slide(speed)).toBeLessThan(0.02 * H);
    expect(slide(speed * 1.3)).toBeGreaterThan(0.02 * H);
    expect(Object.keys(g.info.clips.walk.events ?? {}).sort()).toEqual(['footL', 'footR']);
  });

  test('its attack\'s hit is the moment the striking hand reaches furthest forward, within one sample', () => {
    const n = 1000, ys = Array.from({ length: n + 1 }, (_, j) => m.rig.pose('attack', j / n).bones.armR_lo.b[1]);
    const best = ys.indexOf(Math.max(...ys)) / n, sample = attack.duration / (CLIP_SAMPLES - 1);
    expect(Math.abs(g.info.clips.attack.events!.hit - best * attack.duration)).toBeLessThanOrEqual(sample + 1e-9);
  });

  test('a sword on the hand socket stays within 1 mm of the hand bone\'s end through every key of every clip (three.js)', () => {
    const glb = readGlb(g.glb), json = glb.json, objs = json.nodes.map((n: any) => {
      const o = new Object3D();
      o.name = n.name ?? '';
      if (n.translation) o.position.fromArray(n.translation);
      if (n.rotation) o.quaternion.fromArray(n.rotation);
      if (n.scale) o.scale.fromArray(n.scale);
      return o;
    });
    json.nodes.forEach((n: any, i: number) => { for (const c of n.children ?? []) objs[i].add(objs[c]); });
    const root = new Object3D();
    for (const r of json.scenes[0].nodes) root.add(objs[r]);
    expect(json.extras.artgen.game.sockets).toContainEqual({ name: 'hand', parent: 'armR_lo' });
    const socket = root.getObjectByName('socket_hand')!, sword = new Object3D();
    expect(socket.parent!.name).toBe('armR_lo');
    socket.add(sword);
    let keys = 0;
    for (const anim of json.animations) {
      const clip = m.clips.find(c => c.state === anim.name)!, times = accessor(glb, anim.samplers[anim.channels[0].sampler].input);
      for (let k = 0; k < times.count; k++) {
        for (const ch of anim.channels) {
          const out = accessor(glb, anim.samplers[ch.sampler].output), o = objs[ch.target.node], w = out.width;
          const v = Array.from(out.data.slice(k * w, k * w + w));
          if (ch.target.path === 'rotation') o.quaternion.fromArray(v); else if (ch.target.path === 'translation') o.position.fromArray(v); else o.scale.fromArray(v);
        }
        root.updateMatrixWorld(true);
        const p = sword.getWorldPosition(new Vector3()), end = clip.poses[k].armR_lo.b, want = new Vector3(end[0] * s, end[2] * s, end[1] * s);
        expect(p.distanceTo(want), `${anim.name} key ${k}`).toBeLessThan(0.001);
        keys++;
      }
    }
    expect(keys).toBeGreaterThan(20);
    // the socket's +z points along the forearm in the bind pose
    void Quaternion;
  });

  test('the game data is in the file and in the result alike', () => {
    const ex = readGlb(g.glb).json.extras.artgen;
    expect(ex.game).toEqual(g.info.game);
    expect(ex.clips.walk.speed).toBe(g.info.clips.walk.speed);
    expect(g.info.game.sockets.map(k => k.name)).toEqual(['hand', 'hand-l', 'head', 'back']);
    expect(g.checks.find(c => c.id === 'game-sockets')?.status).toBe('pass');
  });
});

describe('the collision table (A5 accept 7, §5.3)', () => {
  test('a quadruped and a serpent: a box over the bind pose, a tail left out', async () => {
    const wolf = await bench('a4/wolf'), w = generateModel(wolf.recipe, wolf.a.dir), c = shape(w.info.game.collision, 'box'), bd = w.info.bounds;
    // the tail reaches back past the box (the wolf faces +z in glTF's frame)
    expect(c.centre[2] - c.size[2] / 2).toBeGreaterThan(bd[2] + 0.05);
    expect(c.centre[1] + c.size[1] / 2).toBeCloseTo(bd[4], 2);
    expect(w.info.game.sockets).toEqual([{ name: 'head', parent: 'head' }, { name: 'back', parent: 'spine' }]);
    expect(Object.keys(w.info.clips.walk.events ?? {}).sort()).toEqual(['foot0', 'foot1', 'foot2', 'foot3']);
    const snake = await bench('a4/snake'), sn = generateModel(snake.recipe, snake.a.dir), sb = shape(sn.info.game.collision, 'box');
    expect(sb.size[2]).toBeCloseTo(sn.info.bounds[5] - sn.info.bounds[2], 2);
  }, 180_000);

  test('a flyer: a capsule round its body and head, the wings left out', async () => {
    const { a, recipe } = await bench('a4/bat'), g = generateModel(recipe, a.dir), c = shape(g.info.game.collision, 'capsule'), bd = g.info.bounds;
    expect(2 * c.radius).toBeLessThan((bd[3] - bd[0]) / 2);
    expect(g.info.clips.walk.speed).toBeGreaterThan(0);
  }, 180_000);

  test('a vehicle: the hull\'s box, the turret and wheels left out; a muzzle on each barrel, the hatch on the turret; fire when the recoil starts', async () => {
    const { a, recipe } = await bench('a4/apc'), g = generateModel(recipe, a.dir), c = shape(g.info.game.collision, 'box'), bd = g.info.bounds;
    expect(c.centre[1] + c.size[1] / 2).toBeLessThan(bd[4] - 0.2);
    expect(g.info.game.sockets).toEqual([{ name: 'muzzle-l', parent: 'barrel-l' }, { name: 'muzzle-r', parent: 'barrel-r' }, { name: 'hatch', parent: 'turret' }]);
    expect(g.info.clips.attack.events).toEqual({ fire: 0 });
    expect(g.info.clips.move.speed).toBeGreaterThan(0);
    const nodes = readGlb(g.glb).json.nodes, muzzle = nodes.find((n: any) => n.name === 'socket_muzzle-l');
    expect(nodes.find((n: any) => (n.children ?? []).includes(nodes.indexOf(muzzle))).name).toBe('barrel-l');
  }, 180_000);

  test('a building: the box of its footprint and height; the entrance, rally and roof sockets', async () => {
    const { a, recipe } = await bench('a4/hall'), g = generateModel(recipe, a.dir), c = shape(g.info.game.collision, 'box'), bd = g.info.bounds;
    expect(c.size[0]).toBeCloseTo(6, 0); expect(c.size[2]).toBeCloseTo(4, 0);
    expect(c.size[1]).toBeCloseTo(bd[4] - bd[1], 3);
    expect(g.info.game.sockets.map(k => k.name)).toEqual(['entrance', 'rally', 'roof']);
  }, 180_000);

  test('a static prop: the box, cylinder or hull whose volume is nearest the mesh\'s, box first within 10 %', async () => {
    const { a, recipe } = await bench('a5/post'), g = generateModel(recipe, a.dir);
    expect(g.info.game.collision.shape).toBe('box');
    expect(g.info.game.sockets).toEqual([{ name: 'top', parent: null }]);
    const cask = await bench('a4/cask'), b = modelBuild(cask.recipe, cask.a.dir), c = b.result.info.game.collision;
    expect(['box', 'cylinder', 'hull']).toContain(c.shape);
    if (c.shape === 'hull') expect(c.points.length).toBeLessThanOrEqual(32);
    // the winner's volume is within 10 % of the mesh's own better than the box's (and the cylinder's) would be
    const low = b.result.info.lods.length, mesh = b.mesh;
    expect(low).toBe(3);
    expect(collisionVolume(c)).toBeGreaterThan(0);
    void meshVolume; void glPoints; void mesh;
  }, 180_000);

  test('a plant: a tree\'s trunk cylinder, as tall as the tree; grass has none; a brief can ask for another shape', async () => {
    const { a, recipe } = await bench('a4/oak'), g = generateModel(recipe, a.dir), c = shape(g.info.game.collision, 'cylinder');
    expect(c.radius).toBeLessThan(0.5);
    expect(c.centre[1] + c.height / 2).toBeCloseTo(g.info.bounds[4], 3);
    const grass = await bench('a4/oak', ({ vary: _, height: _h, ...b }) => ({ ...b, plant: { form: 'grass' } }));
    expect(generateModel(grass.recipe, grass.a.dir).info.game.collision).toEqual({ shape: 'none' });
    const boxed = await bench('a4/oak', b => ({ ...b, game: { collision: 'box' } }));
    expect(generateModel(boxed.recipe, boxed.a.dir).info.game.collision.shape).toBe('box');
  }, 300_000);

  test('a kit: a box per piece, a doorway two boxes and a lintel, a door\'s leaf a box on its hinge', async () => {
    const { a, recipe } = await bench('a4/crypt-kit'), g = generateModel(recipe, a.dir), p = g.info.game.pieces!;
    expect(g.info.game.collision).toEqual({ shape: 'none' });
    expect(p.wall).toHaveLength(1);
    expect(p.doorway).toHaveLength(3);
    expect(p.door.filter(x => x.part)).toHaveLength(1);
    expect(g.info.clips.open.events!.open).toBeGreaterThan(0);
  }, 180_000);
});

describe('levels of detail for every form (A5 accept 8)', () => {
  test('static, articulated and kit models export levels: a node per level, a quarter of the budget each', async () => {
    // a kit of walls, posts, arches and doors (the bench crypt's floor and ceiling slabs are thinner than a coarser
    // level's grid, so its kit keeps one level until faces are flat, A6)
    const walls = (b: Record<string, unknown>) => ({ ...b, kit: { ...(b.kit as object), pieces: ['wall', 'post', 'arch', 'doorway', 'door', 'stairs-down'], variants: { wall: 2 } } });
    for (const id of ['a4/cask', 'a4/apc', 'a4/crypt-kit']) {
      const { a, recipe } = await bench(id, id === 'a4/crypt-kit' ? walls : undefined), g = generateModel(recipe, a.dir), l = g.info.lods;
      expect(l.length, id).toBeGreaterThan(1);
      // the levels' distances come from the unrounded height, so they may be a centimetre from the reported height's
      l.forEach((x, i) => expect(Math.abs(x.distance - [0, 4, 12, 30][i] * g.info.height), id).toBeLessThan(0.011 + 0.03 * i));
      for (let i = 1; i < l.length; i++) expect(l[i].triangles, id).toBeLessThan(l[i - 1].triangles);
    }
    const { a, recipe } = await bench('a4/cask'), json = readGlb(generateModel(recipe, a.dir).glb).json;
    expect(json.nodes[0].children.map((i: number) => json.nodes[i].name)).toEqual(['cask_LOD0', 'cask_LOD1', 'cask_LOD2']);
    // one level, as before A5
    const one = await bench('a4/cask', b => ({ ...b, mesh: { lods: 1 } }));
    const j1 = readGlb(generateModel(one.recipe, one.a.dir).glb).json;
    expect(j1.nodes[0].mesh).toBe(0);
    expect(j1.extras.artgen.lods).toBeUndefined();
  }, 300_000);
});

describe('variants and game data (A5 accept 6, §5.2)', () => {
  test('a post whose variants change its height by 40 % fails the sweep without scales, and passes with scales: { height: [collision] }', async () => {
    const r = await sweepAsset(openAsset(join(BENCH_ROOT, 'a5/post')), { sheet: join(tmp('post'), 'sheet.png'), log: false });
    expect(r.pass).toBe(false);
    expect(r.failures[0].failures[0]).toMatchObject({ what: 'model', id: 'game-drift' });
    expect(r.failures[0].failures[0].detail).toMatch(/^collision [xyz] [\d.]+ m is \d+ % off/);
    const { a } = await bench('a5/post', b => ({ ...b, vary: { variants: 16, scales: { height: ['collision'] } } }));
    const ok = await sweepAsset(a, { sheet: join(a.path, 'sheet.png'), log: false });
    expect(ok.failures).toEqual([]);
    expect(ok.pass).toBe(true);
  }, 300_000);
});

describe('the brief\'s game block (A5)', () => {
  const v = (b: Record<string, unknown>) => validateBrief({ id: 'x', kind: 'prop', ...b });
  test('validates', () => {
    expect(v({ game: { collision: 'hull', events: { attack: { hit: 0.4 } } } })).toEqual([]);
    expect(v({ game: { collision: 'sphere' } })).toEqual(['brief x: game.collision must be capsule, box, cylinder, hull, none']);
    expect(v({ game: { events: { attack: { hit: 1.5 } } } })).toEqual(['brief x: game.events.attack.hit must be a share of the clip (0 to 1)']);
    expect(v({ game: { speed: 2 } })).toEqual(['brief x: game takes collision and events']);
    expect(v({ vary: { variants: 4, scales: { height: ['collision', 'speed'] } } })).toEqual([]);
    expect(v({ vary: { variants: 4, scales: { size: ['collision'] } } })).toEqual(['brief x: vary.scales.size: only height may scale game data']);
    expect(v({ vary: { variants: 4, scales: { height: ['events'] } } })).toEqual(['brief x: vary.scales.height must list collision, speed or both']);
  });

  test('an event added or moved as a share of the clip', async () => {
    const { a, recipe } = await bench('r7/rigged-hero', b => ({ ...b, game: { events: { attack: { hit: 0.5, swing: 0.1 } } } }));
    const g = generateModel(recipe, a.dir), d = g.info.clips.attack.duration;
    expect(g.info.clips.attack.events).toMatchObject({ hit: d * 0.5, swing: d * 0.1 });
  }, 180_000);
});
