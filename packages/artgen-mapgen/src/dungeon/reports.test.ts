// Fixes from the `artgen report` issues filed against 0.14.0 (#61–#67).
import { describe, expect, test } from 'vitest';
import * as D from './index.ts';

const base = (over: Partial<D.DungeonSpec> = {}) => D.newDungeon('t', { cols: 36, rows: 36, numbers: false, ...over });
const room = (over: Partial<D.Room> & { id: string }): D.Room => ({ shape: 'rect', x: 4, y: 4, w: 4, h: 4, ...over });

describe('#61 a corridor leaving a room at its corner is parted from the room', () => {
  // D-3 (16,16 4×4) and a 10 ft corridor from its east wall at y 18–20, flush with its south wall (corridor r14 of the report)
  const spec = (doors: [D.DoorKind, D.DoorKind]) => base({
    rooms: [room({ id: 'a', x: 16, y: 16 }), room({ id: 'b', x: 26, y: 16 })],
    corridors: [{ from: { room: 'a', port: [20, 19] }, to: { room: 'b', port: [26, 19] }, via: [21, 19, 25, 19], width: 2, doors }],
  });

  test('the door knows which of its ends sits on a wall that runs on along the corridor', () => {
    const l = D.layoutDungeon(spec(['arch', 'arch']));
    // the way through is away from the room (east at a, west at b), so the south end is +width/2 at a and -width/2 at b
    expect(l.doors.map(d => d.flush)).toEqual([[false, true], [true, false]]);
    // a door in the middle of a wall has no flush end
    const mid = base({ rooms: [room({ id: 'a', x: 16, y: 16 }), room({ id: 'b', x: 26, y: 16 })], corridors: [{ from: { room: 'a', port: [20, 18] }, to: { room: 'b', port: [26, 18] }, width: 2, doors: ['arch', 'arch'] }] });
    expect(D.layoutDungeon(mid).doors.every(d => !d.flush)).toBe(true);
  });

  test('an arch at a flush end draws a stub of wall along its line, so it is narrower than its corridor', () => {
    const doorsOf = (svg: string) => { const at = svg.indexOf('<g id="doors">'), next = svg.indexOf('<g id="', at + 1); return svg.slice(at, next < 0 ? undefined : next); };
    const count = (svg: string) => (doorsOf(svg).match(/<rect/g) ?? []).length;
    const flush = D.renderDungeonSvg(spec(['arch', 'arch']), { ppu: 40 }), plain = D.renderDungeonSvg(spec(['door', 'door']), { ppu: 40 });
    expect(count(flush)).toBe(2 * 3); // two posts and a stub at each end
    expect(count(plain)).toBe(2); // a door's bar parts the floors already: unchanged
  });
});

describe('#62 a corridor meeting a curved wall leaves no gap in the curve', () => {
  const hub = (over: Partial<D.Corridor>) => base({
    rooms: [room({ id: 'hub', shape: 'circle', x: 18, y: 16, w: 12, h: 12 }), room({ id: 'far', x: 30, y: 6, w: 4, h: 4 })],
    corridors: [{ from: { room: 'hub', port: [28.24, 17.76] }, to: { room: 'far', port: [30, 8] }, width: 2, doors: ['arch', 'arch'], ...over }],
  });
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  test('a via that repeats the port leaves no run too short to point anywhere, so the floor reaches into the room', () => {
    // the consumer's via starts with the port, a hair inside the circle (r2 of the report)
    const l = D.layoutDungeon(hub({ via: [28.24, 17.76, 30, 16, 30, 9] })), [x0, y0, x1, y1] = l.corridors[0].pts;
    expect(dist([x0, y0], [x1, y1])).toBeGreaterThan(0.5);
    // the first run heads out of the room (away from the hub's centre, 24,22)
    expect((x1 - x0) * (x0 - 24) + (y1 - y0) * (y0 - 22)).toBeGreaterThan(0);
  });

  test('a corridor meeting a curve at a slant draws its door across the wall\'s two ends', () => {
    // straight from the port toward the north-east room, far off the circle's normal there
    const l = D.layoutDungeon(hub({ via: [31, 10] })), door = l.doors.find(d => d.corridor === 0 && Math.hypot(d.x - 28.24, d.y - 17.76) < 0.1)!;
    expect(door.span).toBeDefined();
    const outline = l.rooms[0].outline, onCircle = (p: number[]) => Math.abs(Math.hypot(p[0] - 24, p[1] - 22) - 6) < 0.02;
    for (const p of door.span!) expect(onCircle(p)).toBe(true);
    // the span is wider than the corridor (a slanted cut) and holds the port between its ends
    expect(dist(door.span![0], door.span![1])).toBeGreaterThan(2);
    expect(D.inPolygon(outline, (door.span![0][0] + door.span![1][0]) / 2, (door.span![0][1] + door.span![1][1]) / 2)).toBe(true);
    // a door met square has no span: it spans the opening already
    expect(D.layoutDungeon(hub({ via: [28.24, 17.76, 30, 16, 30, 9] })).doors.find(d => d.corridor === 0)!.span).toBeUndefined();
  });
});
