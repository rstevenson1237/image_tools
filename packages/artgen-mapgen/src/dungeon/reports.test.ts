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
