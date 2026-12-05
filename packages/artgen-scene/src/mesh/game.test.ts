// A5 (docs/BREADTH3D.md §5): the shape fits, the static prop's choice by volume, a doorway's boxes, a socket's rotation and
// the sweep's comparison, on meshes and numbers made here.
import { describe, expect, test } from 'vitest';
import { boxFit, capsuleFit, collisionVolume, cylinderFit, gameDrift, hullFit, meshVolume, pieceBoxes, propFit, quatToward, trunkFit, type Collision, type GameData } from './game.ts';

type V3 = [number, number, number];

/** A closed mesh round the y axis: `n` sides, its radius at each height given by `r(y)` (a box at n = 4, a cone, a jar). */
function lathe(n: number, ys: number[], r: (y: number) => number, turn = 0): { pts: V3[]; idx: number[] } {
  const pts: V3[] = [], idx: number[] = [];
  for (const y of ys) for (let i = 0; i < n; i++) { const a = turn + (i / n) * Math.PI * 2; pts.push([Math.cos(a) * r(y), y, Math.sin(a) * r(y)]); }
  for (let k = 0; k + 1 < ys.length; k++) for (let i = 0; i < n; i++) {
    const a = k * n + i, b = k * n + ((i + 1) % n), c = a + n, d = b + n;
    idx.push(a, c, b, b, c, d);
  }
  const bot = pts.push([0, ys[0], 0]) - 1, top = pts.push([0, ys[ys.length - 1], 0]) - 1, last = (ys.length - 1) * n;
  for (let i = 0; i < n; i++) { idx.push(bot, i, (i + 1) % n); idx.push(top, last + ((i + 1) % n), last + i); }
  return { pts, idx };
}

describe('the shapes (§5.3)', () => {
  test('box, cylinder and capsule fits; a hull of at most 32 points', () => {
    const pts: V3[] = [[-1, 0, -0.5], [1, 2, 0.5], [0, 1, 0]];
    expect(boxFit(pts)).toEqual({ shape: 'box', size: [2, 2, 1], centre: [0, 1, 0] });
    const c = cylinderFit(pts) as Extract<Collision, { shape: 'cylinder' }>;
    expect(c.radius).toBeCloseTo(Math.hypot(1, 0.5), 6);
    expect(capsuleFit(pts, { radius: 0.3, height: 1.8, axis: [0, 0] })).toEqual({ shape: 'capsule', radius: 0.3, height: 1.8, centre: [0, 0.9, 0] });
    const ball = lathe(24, Array.from({ length: 13 }, (_, i) => -1 + i / 6), y => Math.sqrt(Math.max(0, 1 - y * y))), h = hullFit(ball.pts);
    expect(h.shape).toBe('hull');
    expect((h as Extract<Collision, { shape: 'hull' }>).points.length).toBeLessThanOrEqual(32);
    expect(boxFit([])).toEqual({ shape: 'none' });
  });

  test('a static prop takes the shape whose volume is nearest the mesh\'s, preferring a box, then a cylinder, within 10 %', () => {
    const crate = lathe(4, [0, 1], () => Math.SQRT2 / 2, Math.PI / 4), drum = lathe(32, [0, 1.2], () => 0.4), cone = lathe(32, [0, 1], y => 0.6 * (1 - y) + 0.001);
    expect(meshVolume(crate.pts, crate.idx)).toBeCloseTo(1, 6);
    expect(propFit(crate.pts, crate.idx).shape).toBe('box');
    expect(propFit(drum.pts, drum.idx).shape).toBe('cylinder');
    const k = propFit(cone.pts, cone.idx);
    expect(k.shape).toBe('hull');
    expect(Math.abs(collisionVolume(k) - meshVolume(cone.pts, cone.idx)) / meshVolume(cone.pts, cone.idx)).toBeLessThan(0.15);
  });

  test('a tree\'s trunk: the axis and radius from its foot, as tall as the tree', () => {
    // a trunk leaning 0.5 m over its 2 m
    const trunk: V3[] = Array.from({ length: 41 }, (_, i) => i / 10).flatMap(y => [0, 1, 2, 3].map(q => [0.25 * y + Math.cos((q * Math.PI) / 2) * 0.2, y, Math.sin((q * Math.PI) / 2) * 0.2] as V3)).filter(p => p[1] <= 2);
    const t = trunkFit(trunk, 3.5) as Extract<Collision, { shape: 'cylinder' }>;
    expect(t.radius).toBeLessThan(0.3);
    expect(t.height).toBe(3.5);
    expect(t.centre[1]).toBe(1.75);
  });

  test('a doorway is two boxes and a lintel; a plain wall one box', () => {
    const slab = (x0: number, x1: number, y0: number, y1: number): V3[] => [[x0, y0, -0.2], [x1, y0, -0.2], [x0, y1, 0.2], [x1, y1, 0.2]];
    const doorway: V3[] = [...slab(-1, -0.5, 0, 3), ...slab(0.5, 1, 0, 3), ...slab(-0.5, 0.5, 2.2, 3), [0, 2.2, 0], [0, 3, 0]];
    const boxes = pieceBoxes(doorway) as Extract<Collision, { shape: 'box' }>[];
    expect(boxes.map(b => b.size[0])).toEqual([0.5, 0.5, 1]);
    expect(boxes[2].size[1]).toBeCloseTo(0.8, 6);
    expect(pieceBoxes(Array.from({ length: 21 }, (_, i) => slab(-1 + i / 10, -1 + i / 10, 0, 3)).flat())).toHaveLength(1);
  });
});

test('a socket\'s rotation takes its local +z to forward', () => {
  const rot = (q: number[], v: V3): V3 => {
    const [x, y, z, w] = q, [a, b, c] = v, ix = w * a + y * c - z * b, iy = w * b + z * a - x * c, iz = w * c + x * b - y * a, iw = -x * a - y * b - z * c;
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
  };
  for (const f of [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1], [0.6, 0, 0.8]] as V3[]) rot(quatToward(f), [0, 0, 1]).forEach((v, i) => expect(v).toBeCloseTo(f[i], 5));
});

describe('the sweep\'s comparison (§5.2)', () => {
  const game = (size: V3): GameData => ({ collision: { shape: 'box', size, centre: [0, size[1] / 2, 0] }, sockets: [] });
  const clips = (speed: number, hit: number) => ({ walk: { duration: 1, loop: true, speed }, attack: { duration: 0.5, loop: false, events: { hit } } });
  const base = { game: game([1, 2, 1]), clips: clips(1.5, 0.25) };
  test('a collision size 15 % off, a speed or event 10 % off, fails; within, holds', () => {
    expect(gameDrift(base, { game: game([1.1, 2.2, 1]), clips: clips(1.6, 0.27) })).toEqual([]);
    expect(gameDrift(base, { game: game([1, 2.4, 1]), clips: clips(1.5, 0.25) })).toEqual(['collision y 2.400 m is 20 % off 2.000 m']);
    expect(gameDrift(base, { game: game([1, 2, 1]), clips: clips(1.8, 0.35) })).toEqual(['walk speed 1.800 m/s is 20 % off 1.500', 'attack hit at 0.350 s is 20 % of the clip off 0.250 s']);
    expect(gameDrift(base, { game: { collision: { shape: 'none' }, sockets: [] }, clips: clips(1.5, 0.25) })).toEqual(['collision is a none, variant 0\'s a box']);
  });
  test('scaled by the height parameter when the brief says so; a size within two voxels holds', () => {
    const tall = { game: game([1.2, 2.4, 1.2]), clips: clips(1.8, 0.25) };
    expect(gameDrift(base, tall, { ratio: 1.2 })).toHaveLength(4);
    expect(gameDrift(base, tall, { ratio: 1.2, scales: ['collision'] })).toEqual(['walk speed 1.800 m/s is 20 % off 1.500']);
    expect(gameDrift(base, tall, { ratio: 1.2, scales: ['collision', 'speed'] })).toEqual([]);
    expect(gameDrift({ ...base, game: game([0.2, 2, 1]) }, { ...base, game: game([0.3, 2, 1]) }, { voxel: 0.05 })).toEqual([]);
  });
});
