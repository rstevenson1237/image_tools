/** The dungeon operations (`artgen dungeon …`, the MCP `dungeon_*` tools). Implementations moved here from `maps-cli.ts` and the MCP server; the edits themselves are `editDungeon` in `artgen-mapgen`. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { decodePNG, dungeon, encodePNG, rasterizeSvg, type SyncReport } from 'artgen-core/maps';
import { checkDungeonFile, createDungeon, describeDungeon, describeDungeonFacts, dungeonSummary, listDungeons, readDungeon, renderDungeonFiles, updateDungeon, warningLines } from '../dungeon.ts';
import { onOff, parseLayers } from '../map.ts';
import { fileId, readJson } from '../projectfs.ts';
import { idParam, layersOf, needPoints, originOf, overlayEdit, overlayLines, overlayParams, pageScaleOf, pathParam, pngFile, projectOf, refOf, roomNumber, syncText, text, viewOf, withVersion, type Inp } from './maps-shared.ts';
import { defineOp, p, type Content, type Ctx, type OpDef, type Param } from './registry.ts';
import { initNodeMapSvg } from '../node-svg.ts';

const V = (data: unknown) => withVersion(data, dungeon.DUNGEON_FORMAT);
const next = (i: Inp, id?: string) => (i.path ? `next: artgen dungeon render --file ${i.path}` : `next: artgen dungeon render ${id ?? i.id}`);
const CELLS = 'WIDTHxHEIGHT in cells, e.g. 8x6';
/** A room's number from a flag: a number, `off` (hidden), or a key such as `15a` or `G.3`, shown as written. */
const numberOf = (v: unknown): number | string | false | undefined => {
  if (typeof v === 'string' && v && !/^(off|false|no|none)$/i.test(v) && Number.isNaN(+v)) {
    if (/\s/.test(v) || v.length > 12) throw new Error('--number: a number, off, or a key such as 15a (no spaces, 12 characters at most)');
    return v;
  }
  return roomNumber(typeof v === 'string' && /^(off|false|no|none)$/i.test(v) ? 'off' : v, s => onOff(s));
};
const findRoom = (m: dungeon.DungeonSpec, rid: unknown) => {
  const r = m.rooms.find(x => x.id === rid);
  if (!r) throw new Error(`no room ${String(rid)} (have: ${m.rooms.map(x => x.id).join(', ') || 'none'})`);
  return r;
};

// ---- generator settings, as flags (MCP sends them as `gen`)
const GEN_PARAMS: Record<string, Param> = {
  size: p.size('the sheet in cells, e.g. 40x30', { mcp: false, error: CELLS }),
  rooms: p.num('rooms to generate', { mcp: false }), min_size: p.num('smallest room side, cells', { mcp: false }), max_size: p.num('largest room side, cells', { mcp: false }),
  caves: p.num('share of cave rooms, 0..1', { mcp: false }), round: p.num('share of round rooms, 0..1', { mcp: false }), loops: p.num('extra corridors that make loops, 0..1', { mcp: false }), doors: p.num('share of corridor ends with a door, 0..1', { mcp: false }),
  corridor_width: p.num('corridor width, cells', { mcp: false }), spacing: p.num('gap between rooms, cells', { mcp: false }), entrance: p.bool('an entrance corridor to the map edge', { style: 'onoff', mcp: false }),
  layout: p.oneOf(dungeon.GEN_LAYOUTS, 'scatter | dense | blocks', { mcp: false }), density: p.num('dense: share of the sheet filled, 0..1', { mcp: false }),
};
const GEN_KEYS = [['rooms', 'rooms'], ['min_size', 'minSize'], ['max_size', 'maxSize'], ['caves', 'caves'], ['round', 'round'], ['loops', 'loops'], ['doors', 'doors'], ['corridor_width', 'corridorWidth'], ['spacing', 'spacing']] as const;
function applyGenFlags(m: dungeon.DungeonSpec, i: Inp): void {
  if (typeof i.seed === 'number') m.seed = i.seed;
  if (i.size) [m.cols, m.rows] = i.size;
  for (const [f, k] of GEN_KEYS) if (i[f] !== undefined) m.gen[k] = i[f];
  if (i.entrance !== undefined) m.gen.entrance = i.entrance;
  if (i.layout !== undefined) { if (i.layout === 'scatter') delete m.gen.layout; else m.gen.layout = i.layout; }
  if (i.density !== undefined) m.gen.density = i.density;
}

const list = defineOp({
  name: 'dungeon.list', module: 'maps', effect: 'read', summary: 'List the dungeons in the project (or the one named by --file).',
  description: 'Dungeon maps (TTRPG, black and white) in art/dungeons, plus the room shapes, door kinds, symbol kinds and label kinds the dungeon tools accept.',
  params: { path: pathParam('dungeon') },
  run: (i: Inp, ctx) => (i.path ? [dungeonSummary(readDungeon(null, { file: i.path }))] : listDungeons(ctx.project())),
  cli: {
    usage: '       artgen dungeon list | show <id> | symbols',
    text: ds => (ds.length ? ds.map((d: ReturnType<typeof dungeonSummary>) => `${d.id.padEnd(16)} ${d.size.padEnd(7)} ${d.rooms} rooms, ${d.corridors} corridors, ${d.labels} labels, ${d.symbols} symbols${d.title ? `  "${d.title}"` : ''}`).join('\n') : 'no dungeons yet: artgen dungeon new <id>'),
    json: ds => V(ds),
  },
  mcp: { content: ds => [text({ dungeons: ds, shapes: dungeon.ROOM_SHAPES, doors: dungeon.DOOR_KINDS, symbols: dungeon.SYMBOL_KINDS, labelKinds: dungeon.LABEL_KINDS, routes: dungeon.ROUTES })] }, python: {},
});

const symbols = defineOp({
  name: 'dungeon.symbols', module: 'maps', effect: 'read', summary: 'List the symbol kinds a dungeon can carry.',
  params: {}, run: () => dungeon.SYMBOL_KINDS,
  cli: { usage: [], text: () => Object.entries(dungeon.SYMBOLS).map(([k, v]) => `${k.padEnd(10)} ${v.name}`).join('\n'), json: kinds => V(kinds) },
  mcp: { exclude: 'dungeon_list returns the symbol kinds' }, python: {},
});

const show = defineOp({
  name: 'dungeon.show', module: 'maps', effect: 'read', summary: 'Show a dungeon: rooms with ids, corridors, labels and symbols with their indices.',
  description: 'A dungeon\'s file (art/dungeons/<id>/dungeon.json) and a readable summary: rooms with ids, corridors, labels and symbols with their indices.',
  params: { id: idParam('the dungeon id', 'dungeon show: <id>'), path: pathParam('dungeon') },
  run: (i: Inp, ctx) => readDungeon(projectOf(i, ctx), refOf(i)),
  cli: { usage: [], text: m => describeDungeon(m), json: m => V(m) },
  mcp: { name: 'dungeon_get', content: m => [text(describeDungeon(m)), text(m)] }, python: {},
});

const create = defineOp({
  name: 'dungeon.new', module: 'maps', effect: 'write', summary: 'Create a dungeon: generated from the seed, one room, or empty.',
  description: 'Create a dungeon map. mode "generate" (default): rooms and corridors from the seed and gen settings ({rooms, minSize, maxSize, caves, round, loops, doors, corridorWidth, spacing, entrance, layout: scatter|dense|blocks (dense: rooms side by side joined through shared walls; blocks: blocks split into rooms joined by corridors), density (dense: share of the sheet filled, 0..1)}); "room": one room of shape rect|circle|octagon|cave, w × h cells, with exits [{side: n|e|s|w, door?: kind|null, at?: offset along the wall, text?: a note at the edge saying where it leads}] running off the map, a label and a number; "empty": nothing yet (add rooms with dungeon_edit). One cell is 5 ft. Render with dungeon_render.',
  params: {
    id: idParam('the new dungeon\'s id (a name, never a path)', 'dungeon new: <id> is required'), path: pathParam('dungeon'),
    mode: p.oneOf(['generate', 'room', 'empty'], 'generate (default), room (one room) or empty', { cli: false }),
    cols: p.num('columns', { cli: false }), rows: p.num('rows', { cli: false }), seed: p.num('the generator seed (default: random)'), title: p.str('the title'),
    gen: p.json({ type: 'object' }, 'generator settings: rooms, minSize, maxSize, caves, round, loops, doors, corridorWidth, spacing, entrance, layout, density', { cli: false }),
    shape: p.oneOf(['rect', 'circle', 'octagon', 'cave'], 'one room of this shape (rect, circle, octagon or cave)', { flag: '--room', error: 'rect, circle, octagon or cave' }),
    w: p.num('the room\'s width in cells', { cli: false }), h: p.num('the room\'s height in cells', { cli: false }),
    exits: { kind: 'list', item: 'string', doc: 'exits running off the map: n,e:secret,s:none:To the caves,w (a side, then :door kind, then :a note)', schema: { type: 'array', items: { type: 'object' } } } as Param,
    label: p.str('the room\'s name'), number: p.str('the room\'s number (n, or off)', { schema: { type: 'number' } }),
    empty: p.bool('no rooms yet', { mcp: false }), room_size: p.size('the room\'s size in cells, e.g. 8x6', { mcp: false, error: CELLS }), force: p.bool('overwrite an existing file (with --file)', { mcp: false }),
    ...GEN_PARAMS,
  },
  run(i: Inp, ctx) {
    const P = projectOf(i, ctx);
    const base = dungeon.newDungeon(i.path ? i.id ?? fileId(i.path) : i.id, {
      seed: typeof i.seed === 'number' ? i.seed : Math.floor(Math.random() * 1e6), ...(typeof i.cols === 'number' && { cols: i.cols }), ...(typeof i.rows === 'number' && { rows: i.rows }),
      ...(i.title && { title: i.title }), ...(i.gen && typeof i.gen === 'object' ? { gen: { ...dungeon.DEFAULTS.gen, ...i.gen } as dungeon.DungeonSpec['gen'] } : {}),
    });
    applyGenFlags(base, i);
    let m = dungeon.parseDungeon(base);
    const room = i.mode === 'room' || (i.mode === undefined && i.shape !== undefined);
    if (room) {
      const [w, h] = (i.room_size ?? [Number(i.w ?? 8), Number(i.h ?? 8)]) as [number, number];
      const exits = ((i.exits as unknown[] | undefined) ?? []).map(e => {
        if (typeof e !== 'string') return e;
        const [side, kind, ...note] = e.split(':');
        if (!['n', 'e', 's', 'w'].includes(side)) throw new Error('--exits: sides n, e, s, w, each optionally :door kind and :a note (n,e:secret,s:none:To the caves)');
        return { side: side as 'n' | 'e' | 's' | 'w', door: kind === undefined || kind === '' ? undefined : dungeon.doorPair(kind)![0], ...(note.length && { text: note.join(':') }) };
      });
      m = dungeon.singleRoom(m, { shape: (i.shape ?? 'rect') as dungeon.RoomShape, w, h, exits: exits as never, label: typeof i.label === 'string' ? i.label : undefined, number: numberOf(i.number) });
    } else if (i.mode !== 'empty' && i.empty !== true) m = dungeon.generateDungeon(m);
    return createDungeon(P, m, i.force === true, i.path ? { file: i.path } : undefined);
  },
  cli: {
    usage: [
      '       artgen dungeon new <id> [--size 40x30] [--seed n] [--title "..."] [--empty] [the gen flags of dungeon gen] | new <id> --room rect|circle|octagon|cave --room-size 8x6 [--exits n,e:secret,s:none:To the caves,w] [--label "..."] [--number n|off]',
    ],
    text: (r, i) => `${r.file}\n${describeDungeon(r.dungeon)}\n${next(i, r.dungeon.id)}`, json: r => V(r),
  },
  mcp: { content: r => [text({ file: r.file, summary: describeDungeon(r.dungeon) })] }, python: {},
});

const update = defineOp({
  name: 'dungeon.update', module: 'maps', effect: 'write', summary: 'Change a dungeon\'s settings (not its rooms): grid, style, scale, title, furniture, size.',
  description: 'Change a dungeon\'s settings (not its rooms). grid_size: the grid size in the map unit (10 = a line every 10 ft; a whole number of squares), grid_unit: the unit (ft, m, …; it is also the scale unit), sub_grid: true for a fainter line at every square, show_grid; grid_mode: "10" | "5" | "10+5" | "none" (a shorthand); grid: {show, size (cells), sub, clip: floor|all}; style: {hatch: band|full|none, band (cells of hatching along the walls), wall (weight), rock: hatch|solid|none, rockColor, partition, preset: dark|blueprint (a look: fills the style and grid the file leaves unset), numbers: badge|plain, doors: bar|square, palette: {rock, floor, ink, grid, wall} (colours #rrggbb)}; scale: {perCell, unit}; gen: generator settings (used by dungeon_generate); title, numbers, scale_bar, compass, cols, rows; furniture: {place: over|outside|auto, side?: bottom|right} (where the title, scale bar, compass and legend go: over the map, in a band beside it, or in the band only when they would cover something).',
  params: {
    id: idParam('the dungeon id', 'dungeon update: <id>'), path: pathParam('dungeon'),
    grid_size: p.num('the grid size in the map unit (10 = a line every 10 ft)'), grid_unit: p.str('the unit: ft, m, …'), sub_grid: p.bool('a fainter line at every square', { style: 'onoff' }), show_grid: p.bool('show the grid', { style: 'onoff' }),
    grid_mode: p.str('10 | 5 | 10+5 | none'), grid: p.json({ type: 'object' }, 'grid settings, as JSON'), style: p.json({ type: 'object' }, 'style settings, as JSON'), scale: p.json({ type: 'object' }, 'scale settings, as JSON'), gen: p.json({ type: 'object' }, 'generator settings, as JSON'),
    title: p.str('the title ("" removes it)'), numbers: p.bool('show room numbers', { style: 'onoff' }), scale_bar: p.bool('show the scale bar', { style: 'onoff' }), compass: p.bool('show the compass', { style: 'onoff' }),
    cols: p.num('columns'), rows: p.num('rows'), furniture: p.json({ type: 'object' }, 'where the title, scale bar, compass and legend go, as JSON: {place, side}'),
    bounds: p.str('x,y,x,y,…: the level\'s ground, a polygon the rock and grid are drawn in ("none" removes it)'), areas: p.json({ type: 'array' }, 'rock and voids within the level, as JSON: [{points, kind: rock|void, label?}] ([] removes them)'),
    grids: p.json({ type: 'array' }, 'rooms whose grid is turned with them, as JSON: [{rooms: [ids], angle: degrees clockwise, at?: [x,y] where two main lines cross}] ([] removes them)'),
    hulls: p.json({ type: 'array' }, 'ship hulls the rooms stand inside, as JSON: [{bow?: n|e|s|w, rooms?, poly?, inset?, thickness?}] ([] removes them)'),
  },
  run(i: Inp, ctx) {
    return updateDungeon(projectOf(i, ctx), refOf(i), m => {
      if (i.furniture && typeof i.furniture === 'object') m.furniture = i.furniture as dungeon.DungeonSpec['furniture'];
      for (const k of ['grid', 'style', 'scale', 'gen'] as const) if (i[k] && typeof i[k] === 'object') Object.assign(m[k], i[k]);
      if (typeof i.grid_unit === 'string' && i.grid_unit) m.scale.unit = i.grid_unit;
      if (typeof i.grid_mode === 'string') m.grid = dungeon.gridMode(m, i.grid_mode);
      m.grid = dungeon.gridFromUnits(m, { size: typeof i.grid_size === 'number' ? i.grid_size : undefined, sub: typeof i.sub_grid === 'boolean' ? i.sub_grid : undefined, show: typeof i.show_grid === 'boolean' ? i.show_grid : undefined });
      if (typeof i.title === 'string') { if (i.title) m.title = i.title; else delete m.title; }
      if (typeof i.numbers === 'boolean') m.numbers = i.numbers;
      if (typeof i.scale_bar === 'boolean') m.scaleBar = i.scale_bar;
      if (typeof i.compass === 'boolean') m.compass = i.compass;
      if (typeof i.cols === 'number') m.cols = i.cols;
      if (i.bounds === 'none') delete m.bounds; else if (typeof i.bounds === 'string') m.bounds = i.bounds.split(',').map(Number);
      if (Array.isArray(i.areas)) { if (i.areas.length) m.areas = i.areas as dungeon.Area[]; else delete m.areas; }
      if (Array.isArray(i.grids)) { if (i.grids.length) m.grids = i.grids as dungeon.TurnedGrid[]; else delete m.grids; }
      if (Array.isArray(i.hulls)) { if (i.hulls.length) m.hulls = i.hulls as dungeon.Hull[]; else delete m.hulls; }
      if (typeof i.rows === 'number') m.rows = i.rows;
    });
  },
  cli: {
    usage: `       artgen dungeon update <id> [--grid-size 10] [--grid-unit ft] [--sub-grid on|off] [--show-grid on|off] [--grid-mode 10|5|10+5|none] [--grid|--style|--scale|--gen|--furniture '<json>'] [--title "..."] [--numbers on|off] [--scale-bar on|off] [--compass on|off] [--cols n] [--rows n] [--bounds x,y,…|none] [--areas '<json>'] [--grids '<json>'] [--hulls '<json>']`,
    text: (m, i) => `${describeDungeon(m)}\n${next(i, m.id)}`, json: m => V(m),
  },
  mcp: { content: m => [text(describeDungeon(m))] }, python: {},
});

const grid = defineOp({
  name: 'dungeon.grid', module: 'maps', effect: 'write', summary: 'Set a dungeon\'s grid.',
  params: {
    id: idParam('the dungeon id', 'dungeon grid: <id>'), path: pathParam('dungeon'), mode: p.str('10 | 5 | 10+5 | none (in feet, at 5 ft a cell)', { positional: true }),
    size: p.num('the grid size in the map unit'), unit: p.str('the unit: ft, m, …'), sub: p.bool('a fainter line at every square', { style: 'onoff' }), show: p.bool('show the grid', { style: 'onoff' }), clip: p.str('floor | all'),
  },
  run(i: Inp, ctx) {
    const P = projectOf(i, ctx);
    if (!i.mode && i.size === undefined && i.sub === undefined && i.show === undefined && !i.unit && !i.clip)
      throw new Error('dungeon grid <id> [10|5|10+5|none] [--size 10] [--unit ft] [--sub on|off] [--show on|off] [--clip floor|all]');
    return updateDungeon(P, refOf(i), m => {
      if (i.unit) m.scale.unit = i.unit;
      if (i.mode) m.grid = dungeon.gridMode(m, i.mode);
      m.grid = dungeon.gridFromUnits(m, { size: i.size, sub: i.sub, show: i.show });
      if (i.clip) { if (i.clip !== 'floor' && i.clip !== 'all') throw new Error('--clip: floor or all'); m.grid.clip = i.clip; }
    });
  },
  cli: {
    usage: '       artgen dungeon grid <id> [10|5|10+5|none] [--size 10] [--unit ft] [--sub on|off] [--show on|off] [--clip floor|all]',
    text: (m, i) => `${describeDungeon(m).split('\n')[2].trim()}\n${next(i, m.id)}`, json: m => V(m.grid),
  },
  mcp: { exclude: 'dungeon_update covers it' }, python: {},
});

const style = defineOp({
  name: 'dungeon.style', module: 'maps', effect: 'write', summary: 'Set a dungeon\'s drawing style, title, scale and furniture.',
  params: {
    id: idParam('the dungeon id', 'dungeon style: <id>'), path: pathParam('dungeon'), hatch: p.oneOf(dungeon.HATCH_STYLES, 'band | full | none'), band: p.num('cells of hatching along the walls'), wall: p.num('wall weight'),
    numbers: p.bool('show room numbers', { style: 'onoff' }), scale_bar: p.bool('show the scale bar', { style: 'onoff' }), compass: p.bool('show the compass', { style: 'onoff' }), legend: p.bool('show the legend', { style: 'onoff' }),
    title: p.str('the title ("" removes it)'), per_cell: p.num('map units in one cell'), unit: p.str('the scale unit, e.g. ft'),
    furniture: p.oneOf(dungeon.FURNITURE_PLACES, 'over | outside | auto'), furniture_side: p.oneOf(dungeon.FURNITURE_SIDES, 'bottom | right'), shared_walls: p.str('on (walls wherever two floors touch, the default) | rooms (between rooms only) | off | auto (the default)'),
    rock: p.oneOf(dungeon.ROCK_STYLES, 'hatch | solid | none | water'), rock_color: p.str('the colour of solid rock, #rrggbb'), partition: p.num('the weight of the walls between floors (default: the wall weight)'),
    preset: p.str(`a named look, its values written into the file: ${dungeon.PRESET_NAMES.join(' | ')} (none: forget the name, keep the values)`),
    number_style: p.oneOf(dungeon.NUMBER_STYLES, 'badge (a black badge; default) | plain (bold numerals on the floor)'), door_glyph: p.oneOf(dungeon.DOOR_GLYPHS, 'bar (a thin bar across the opening; default) | square (a square with a jamb each side)'),
    ink_color: p.str('the ink (doors, symbols, labels, and the walls unless --wall-color is set), #rrggbb ("none" takes it out: the preset\'s, else black)'), wall_color: p.str('the walls\' colour, #rrggbb ("none" takes it out)'),
    floor_color: p.str('the floor\'s colour, #rrggbb ("none" takes it out)'), grid_color: p.str('the grid\'s colour, #rrggbb ("none" takes it out)'),
  },
  run(i: Inp, ctx) {
    return updateDungeon(projectOf(i, ctx), refOf(i), m => {
      if (i.hatch) m.style.hatch = i.hatch;
      if (i.band !== undefined) m.style.band = i.band;
      if (i.wall !== undefined) m.style.wall = i.wall;
      if (i.rock) m.style.rock = i.rock;
      if (i.rock_color) { m.style.rockColor = i.rock_color; if (m.style.palette?.rock) m.style.palette.rock = i.rock_color; }
      if (i.partition !== undefined) m.style.partition = i.partition;
      if (i.preset !== undefined) {
        // a preset writes its values over the style and grid; `none` keeps the values and drops the name
        if (i.preset === 'none') delete m.style.preset;
        else {
          const pr = dungeon.STYLE_PRESETS[i.preset as dungeon.StylePreset];
          if (!pr) throw new Error(`--preset: ${dungeon.PRESET_NAMES.join(', ')} or none`);
          const { palette, ...rest } = structuredClone(pr.style) as Record<string, unknown> & { palette?: dungeon.Palette };
          Object.assign(m.style, rest, { preset: i.preset }, { palette });
          Object.assign(m.grid, pr.grid);
        }
      }
      if (i.number_style !== undefined) m.style.numbers = i.number_style;
      if (i.door_glyph !== undefined) m.style.doors = i.door_glyph;
      for (const [flag, key] of [['ink_color', 'ink'], ['wall_color', 'wall'], ['floor_color', 'floor'], ['grid_color', 'grid']] as const) {
        if (i[flag] === undefined) continue;
        const pal: dungeon.Palette = { ...m.style.palette };
        if (i[flag] === 'none') delete pal[key]; else pal[key] = i[flag];
        if (Object.keys(pal).length) m.style.palette = pal; else delete m.style.palette;
      }
      if (i.shared_walls === 'auto') delete m.style.sharedWalls; else if (i.shared_walls === 'rooms') m.style.sharedWalls = 'rooms'; else if (i.shared_walls !== undefined) m.style.sharedWalls = onOff(i.shared_walls)!;
      if (i.title !== undefined) { if (i.title) m.title = i.title; else delete m.title; }
      for (const k of ['numbers', 'scale_bar', 'compass', 'legend'] as const) if (i[k] !== undefined) m[k === 'scale_bar' ? 'scaleBar' : k] = i[k];
      if (i.per_cell !== undefined) m.scale.perCell = i.per_cell;
      if (i.unit) m.scale.unit = i.unit;
      const place = i.furniture, side = i.furniture_side;
      if (place !== undefined || side !== undefined) {
        const f = { place: (place ?? m.furniture?.place ?? 'outside') as dungeon.FurniturePlace, ...((side ?? m.furniture?.side) && { side: (side ?? m.furniture?.side) as dungeon.FurnitureSide }) };
        if (f.place === 'over' && !f.side) delete m.furniture; else m.furniture = f;
      }
    });
  },
  cli: {
    usage: '       artgen dungeon style <id> [--hatch band|full|none] [--band n] [--wall f] [--numbers on|off] [--scale-bar on|off] [--compass on|off] [--legend on|off] [--title "..."] [--per-cell n] [--unit ft] [--furniture over|outside|auto] [--furniture-side bottom|right] [--shared-walls on|rooms|off|auto] [--rock hatch|solid|none|water] [--rock-color #rrggbb] [--partition f] [--preset dark|blueprint|none] [--number-style badge|plain] [--door-glyph bar|square] [--ink-color #rrggbb] [--wall-color #rrggbb] [--floor-color #rrggbb] [--grid-color #rrggbb]',
    text: (m, i) => `${describeDungeon(m)}\n${next(i, m.id)}`, json: m => V(m),
  },
  mcp: { exclude: 'dungeon_update covers it' }, python: {},
});

const gen = defineOp({
  name: 'dungeon.gen', module: 'maps', effect: 'write', summary: 'Regenerate a dungeon\'s rooms and corridors from its seed and generator settings.',
  description: 'Regenerate a dungeon\'s rooms and corridors from its seed and gen settings (replaces every room and corridor; labels and symbols stay). Pass seed / gen / cols / rows to change them first.',
  params: {
    id: idParam('the dungeon id', 'dungeon gen: <id>'), path: pathParam('dungeon'), seed: p.num('the generator seed'), gen: p.json({ type: 'object' }, 'generator settings to change first', { cli: false }),
    cols: p.num('columns', { cli: false }), rows: p.num('rows', { cli: false }), ...GEN_PARAMS,
  },
  run(i: Inp, ctx) {
    return updateDungeon(projectOf(i, ctx), refOf(i), m => {
      applyGenFlags(m, i);
      if (i.gen && typeof i.gen === 'object') Object.assign(m.gen, i.gen);
      if (typeof i.cols === 'number') m.cols = i.cols;
      if (i.bounds === 'none') delete m.bounds; else if (typeof i.bounds === 'string') m.bounds = i.bounds.split(',').map(Number);
      if (Array.isArray(i.areas)) { if (i.areas.length) m.areas = i.areas as dungeon.Area[]; else delete m.areas; }
      if (typeof i.rows === 'number') m.rows = i.rows;
      return dungeon.generateDungeon(dungeon.parseDungeon(m));
    });
  },
  cli: {
    usage: [
      '       artgen dungeon gen <id> [--seed n] [--rooms n] [--min-size n] [--max-size n] [--caves f] [--round f] [--loops f] [--doors f] [--corridor-width n] [--spacing n] [--entrance on|off] [--size 40x30]',
      '                  [--layout scatter|dense|blocks] [--density f]   dense: rooms side by side, joined through shared walls; blocks: blocks split into rooms, joined by corridors',
    ],
    text: (m, i) => `${describeDungeon(m)}\n${next(i, m.id)}`, json: m => V(m),
  },
  mcp: { name: 'dungeon_generate', content: m => [text(describeDungeon(m))] }, python: {},
});

const OPS_DOC = 'a list of edits as JSON (or @file.json): add_room, move_room, set_room, remove_room, add_block, split_block, remove_block, link, unlink, connect, disconnect, door, add_ring, remove_ring, fit (see the MCP tool dungeon_edit for the fields)';
const edit = defineOp({
  name: 'dungeon.edit', module: 'maps', effect: 'write', summary: 'Change a dungeon\'s rooms and corridors with a list of edits, in order.',
  description: 'Change a dungeon\'s rooms and corridors, in order. Coordinates are cells (x right, y down; 1 cell = 5 ft); a point is [x,y], "x,y" or a cell name "C4". ops: {op:"add_room", shape: rect|circle|octagon|hexagon|cave|poly, at: top-left, cut? (an octagon\'s corner cut, a share of its shorter side), orient? (a hexagon: flat|pointy), exits? ([{kind: stairs-up|stairs-down|shaft-up|shaft-down|arrow, side?: n|e|s|w, at?: [x,y], text?}]: ways out of the map inside the room), w, h, points? (poly: [x,y,…]), label?, number? (a number, a key such as 15a shown as written, or false to hide it), edge? (wavy: a wavy line along its walls), edge_sides? ([n,e,s,w]: which walls; default all), partition? (the weight of the walls it shares with other rooms), href? (a link from its number and name: http(s), a relative path or #anchor), anchor? ([x,y]: where its corridors start and its badge sits), label_at? (n|s|w|e|c or [dx,dy]: where its number and name stand; unset, they move off symbols and other labels), id?} | {op:"move_room", room, at} | {op:"set_room", room, shape?, w?, h?, label?, number?, edge? (wavy; null removes), edge_sides?, partition? (null removes), href? ("" removes it)} | {op:"remove_room", room} (and its corridors) | {op:"add_block", shape: rect|octagon|circle|hex|poly, at, w, h, points?, split?: bsp|rows|cols|grid|cuts, min? (cells, about the size of each room), cuts?: {x?: [], y?: []}, seed?, doors? (0..1, extra doors), id?} (one shape split into rooms that share walls, with doors and openings between them; its rooms are ordinary rooms, ids <block>-1, <block>-2, …) | {op:"split_block", id, split?, min?, seed?} (split again: a new seed unless given) | {op:"remove_block", id} | {op:"link", from: room id, point or "corridor:<id>", to: the same (a point is an exit or dead end; past the map edge it runs off the map; a corridor is a junction on its centre line), from_side?/to_side?: n|e|s|w (leave the room by that wall), from_offset?/to_offset? (cells along that wall), from_port?/to_port?: [x,y] (leave or enter the room at that point on its wall, the door set along the wall), from_near?/to_near?: [x,y] (for a corridor end: meet that corridor at the point nearest here; without it the junction is the point of that corridor nearest the other end, which can be a corner or an end of it), mid_doors? ([{at: distance along the corridor in cells or [x,y], kind}]: doors in the run itself), width?, span? (width in the scale unit, in place of width), route?: auto|hv|vh|straight|around|maze (around: along the grid, round the rooms in the way; maze: on the lattice of its width, round the rooms and off the other corridors), via?: [x,y,…], curve?: "smooth", style?: "natural" (rough cave-like walls), seed?, id? (a name other corridors can join), exit?: {text, href?, fade?} (to a point past the edge: the corridor fades out and a boxed note says where it leads), doors?: [kind|null, kind|null]} | {op:"unlink", index} | {op:"connect", a: room, b: room, kind?: door|secret|locked|portcullis|arch|double|open, at?: a point on their shared wall, width?, weight? (the stroke of that wall, 0.2..4), line? (solid|dashed|none: how that wall is drawn)} (a door or opening in the wall two touching rooms share; touching rooms without one keep the wall) | {op:"disconnect", index} | {op:"door", index, end: from|to, kind: door|secret|locked|portcullis|arch|double|null} (or at: a distance along the corridor, or [x,y], for a door in the run instead of end) | {op:"add_ring", shape?: circle|poly, at + r (circle), points (poly), line?: solid|dashed (default dashed), width? (cells, default 0.12), dash?: [dash, gap]} (a line over the rock with no floor: a ring of dashes, an illusory wall) | {op:"remove_ring", index} | {op:"fit", margin?}.',
  params: {
    id: idParam('the dungeon id', 'dungeon edit: <id>'), path: pathParam('dungeon'),
    ops: p.json({ type: 'array', items: { type: 'object' } }, OPS_DOC, { required: 'dungeon edit: --ops \'<json list>\' (or @file.json) is required' }),
  },
  run(i: Inp, ctx) {
    const lines: string[] = [];
    const m = updateDungeon(projectOf(i, ctx), refOf(i), m => {
      const ops = i.ops ?? [];
      if (!Array.isArray(ops)) throw new Error('ops: a list of edits');
      for (const o of ops as dungeon.DungeonOp[]) lines.push(dungeon.editDungeon(m, o));
    });
    return { m, lines };
  },
  cli: {
    usage: `       artgen dungeon edit <id> --ops '<json list>'   a batch of edits in order: add_room, move_room, set_room, remove_room, add_block, split_block, remove_block, link, unlink, connect, disconnect, door, add_ring, remove_ring, fit (@file.json reads them from a file)`,
    text: (r, i) => [`${r.m.id}: ${r.lines.length} edit${r.lines.length === 1 ? '' : 's'}`, ...r.lines.map((l: string) => `  ${l}`), ...warningLines(r.m), next(i, r.m.id)].join('\n'), json: r => V({ done: r.lines, dungeon: r.m }),
  },
  mcp: { content: r => [text([describeDungeon(r.m), ...warningLines(r.m)].join('\n'))] }, python: {},
});

// ---- the one-edit commands: each builds an edit and applies it through the same function as `dungeon edit`
const roomCmd = defineOp({
  name: 'dungeon.room', module: 'maps', effect: 'write', summary: 'Add, move, change or remove a room.',
  params: {
    id: idParam('the dungeon id', 'dungeon room: <id> add|move|set|rm'), path: pathParam('dungeon'), action: p.str('add | move | set | rm', { positional: true }), target: p.str('add: the shape (rect, circle, octagon, cave, poly); move, set, rm: the room id', { positional: true }),
    at: p.str('the top-left corner: x,y or a cell like C4'), size: p.size('width x height in cells, e.g. 6x4', { error: CELLS }), points: p.points('poly: x,y,… of the outline'), label: p.str('the room\'s name'), number: p.str('the room\'s number: n, a key such as 15a (shown as written), or off'),
    room_id: p.str('add: the new room\'s id (default r<n>)'), fill: p.oneOf(dungeon.ROOM_FILLS, 'floor | open (under the sky) | building | yard | cellar'), flooded: p.bool('water over the room\'s floor', { style: 'onoff' }), href: p.str('a link from the number and name (set: "none" removes it)'), anchor: p.str('x,y: where the room\'s corridors start and its badge sits (set: "none" removes it)'), label_at: p.str('n | s | w | e | c, or dx,dy: where the room\'s number and name stand (set: "none" lets them move)'),
    cut: p.num('an octagon\'s corner cut, a share of its shorter side (0..0.5)'), orient: p.oneOf(['flat', 'pointy'], 'a hexagon: flat (points east and west) | pointy (points north and south)'),
    exits: p.json({ type: 'array' }, 'ways out of the map inside the room, as JSON: [{kind: stairs-up|stairs-down|shaft-up|shaft-down|arrow, side: n|e|s|w or at: [x,y], text?}]'), origin: p.str('add: who wrote it (a sync replaces its own)'),
    edge: p.str('wavy: a wavy line along the room\'s walls (set: "none" removes it)'), edge_sides: p.str('n,e,s,w: the walls edge runs along (default: all; set: "none" for all)'), partition: p.num('the weight of the walls the room shares with other rooms (set: 0 removes it)'),
    shape: p.oneOf(['rect', 'circle', 'octagon', 'cave'], 'set: the new shape', { error: 'rect, circle, octagon or cave' }),
  },
  run(i: Inp, ctx) {
    const P = projectOf(i, ctx);
    let summary = '';
    const m = updateDungeon(P, refOf(i), m => {
      const rid = i.target;
      if (i.action === 'add') {
        const shape = rid as dungeon.RoomShape;
        if (!dungeon.ROOM_SHAPES.includes(shape)) throw new Error(`dungeon room <id> add <shape>: one of ${dungeon.ROOM_SHAPES.join(', ')}`);
        const n = numberOf(i.number);
        let o: dungeon.DungeonOp;
        if (shape === 'poly') o = { op: 'add_room', shape, points: needPoints(i.points, '--points') };
        else {
          if (!i.at || !i.size) throw new Error('dungeon room <id> add <shape> --at x,y|C4 --size WxH');
          o = { op: 'add_room', shape, at: i.at, w: i.size[0], h: i.size[1] };
        }
        if (i.room_id !== undefined) o.id = i.room_id;
        if (i.label) o.label = i.label;
        if (n !== undefined) o.number = n;
        if (i.fill) o.fill = i.fill;
        if (i.href) o.href = i.href;
        if (i.anchor) o.anchor = i.anchor;
        if (i.label_at) o.label_at = i.label_at;
        for (const k of ['cut', 'orient', 'exits', 'flooded'] as const) if (i[k] !== undefined) o[k] = i[k];
        if (i.edge) o.edge = i.edge;
        if (i.edge_sides) o.edge_sides = i.edge_sides;
        if (i.partition !== undefined) o.partition = i.partition;
        Object.assign(o, originOf(i.origin));
        summary = dungeon.editDungeon(m, o);
      } else if (i.action === 'move') {
        findRoom(m, rid);
        if (!i.at) throw new Error('dungeon room <id> move <rid> --at x,y|C4');
        summary = dungeon.editDungeon(m, { op: 'move_room', room: rid, at: i.at });
      } else if (i.action === 'set') {
        findRoom(m, rid);
        const n = numberOf(i.number);
        summary = dungeon.editDungeon(m, {
          op: 'set_room', room: rid, ...(i.shape && { shape: i.shape }), ...(i.size && { w: i.size[0], h: i.size[1] }), ...(i.label !== undefined && { label: i.label }),
          ...(n !== undefined && { number: n }), ...(i.fill && { fill: i.fill }), ...(i.flooded !== undefined && { flooded: i.flooded }), ...(i.href !== undefined && { href: i.href === 'none' ? '' : i.href }), ...(i.anchor !== undefined && { anchor: i.anchor === 'none' ? null : i.anchor }), ...(i.label_at !== undefined && { label_at: i.label_at === 'none' ? null : i.label_at }), ...(i.cut !== undefined && { cut: i.cut }), ...(i.orient !== undefined && { orient: i.orient }), ...(i.exits !== undefined && { exits: i.exits }),
          ...(i.edge !== undefined && { edge: i.edge === 'none' ? null : i.edge }), ...(i.edge_sides !== undefined && { edge_sides: i.edge_sides === 'none' ? null : i.edge_sides }), ...(i.partition !== undefined && { partition: i.partition === 0 ? null : i.partition }),
        });
      } else if (i.action === 'rm') {
        findRoom(m, rid);
        summary = dungeon.editDungeon(m, { op: 'remove_room', room: rid });
      } else throw new Error('dungeon room <id> add|move|set|rm');
    });
    return { m, summary };
  },
  cli: {
    usage: '       artgen dungeon room <id> add <shape> --at x,y|C4 --size WxH [--points x,y,…] [--label "..."] [--number n|15a|off] [--room-id r9] [--fill floor|open|building|yard|cellar] [--flooded on|off] [--href url] [--anchor x,y] [--label-at n|s|w|e|c|dx,dy] [--cut f] [--orient flat|pointy] [--exits \'<json>\'] [--edge wavy [--edge-sides n,e,s,w]] [--partition f] [--origin name] | move <rid> --at x,y | set <rid> [--shape s] [--size WxH] [--label "..."] [--number n|15a|off] [--fill f] [--flooded on|off] [--href url|none] [--anchor x,y|none] [--label-at n|s|w|e|c|dx,dy|none] [--edge wavy|none] [--edge-sides n,e,s,w|none] [--partition f|0] | rm <rid>',
    text: (r, i) => [`${r.m.id}: ${r.summary} (${r.m.rooms.length} rooms)`, ...warningLines(r.m), next(i, r.m.id)].join('\n'), json: r => V(r.m.rooms),
  },
  mcp: { exclude: 'dungeon_edit add_room / move_room / set_room / remove_room covers it' }, python: {},
});

const link = defineOp({
  name: 'dungeon.link', module: 'maps', effect: 'write', summary: 'Join two rooms (or a room and a point, or a corridor) with a corridor.',
  params: {
    id: idParam('the dungeon id', 'dungeon link: <id>'), path: pathParam('dungeon'),
    from: p.str('a room id, a block id, or corridor:<id>', { positional: true, required: 'dungeon link <id> <room|corridor:id> <room|x,y|C4|corridor:id>' }),
    to: p.str('a room id, a block id, corridor:<id>, or a point x,y | C4', { positional: true, required: 'dungeon link <id> <room|corridor:id> <room|x,y|C4|corridor:id>' }),
    width: p.num('corridor width in cells'), span: p.num('corridor width in the scale unit (10 for a 10 ft passage), in place of --width'), route: p.oneOf(dungeon.ROUTES, 'auto | hv | vh | straight | around | maze'), via: p.points('bend points x,y,…'), doors: p.str('door,none: the doors at the two ends'),
    from_side: p.str('n | e | s | w: leave the first room by that wall'), from_offset: p.num('cells along that wall'), to_side: p.str('n | e | s | w: enter the second room by that wall'), to_offset: p.num('cells along that wall'),
    from_port: p.str('x,y: leave the first room from that point on its wall (its door set along the wall)'), to_port: p.str('x,y: enter the second room at that point on its wall'),
    from_near: p.str('x,y: when the first end is corridor:<id>, meet that corridor at the point on it nearest here (default: nearest the other end, which can be a corner or an end of it)'), to_near: p.str('x,y: the same for the second end'),
    mid_doors: p.str('doors in the run, separated by ;: <distance>:<kind> or <x,y>:<kind>, e.g. "9:double;12,6:door" (distance in cells from the corridor\'s start; kind door|secret|locked|portcullis|arch|double)'),
    curve: p.oneOf(dungeon.CURVES, 'none | smooth'), style: p.oneOf(dungeon.CORRIDOR_STYLES, 'built | natural'), seed: p.num('the seed of a natural corridor\'s walls'),
    corridor_id: p.str('a name other corridors can join', { flag: '--id' }), exit: p.str('a note at the map edge saying where it leads'), exit_href: p.str('a link from the note'), fade: p.num('cells the corridor fades over (default 3)'), origin: p.str('who wrote it (a sync replaces its own)'),
  },
  run(i: Inp, ctx) {
    const P = projectOf(i, ctx);
    let line = '';
    const m = updateDungeon(P, refOf(i), m => {
      const [, eb] = dungeon.linkEnds(m, i.from, i.to), doors = dungeon.doorPair(i.doors);
      const exit = i.exit !== undefined ? { text: i.exit, ...(i.exit_href && { href: i.exit_href }), ...(i.fade !== undefined && { fade: i.fade }) } : undefined;
      if (exit && !('at' in dungeon.corridorEnd(m, eb as string))) throw new Error('--exit: the second end must be a point (x,y or a cell name), where the corridor leaves the map');
      line = dungeon.editDungeon(m, {
        op: 'link', from: i.from, to: i.to, ...(i.corridor_id && { id: i.corridor_id }), from_side: i.from_side, from_offset: i.from_offset, to_side: i.to_side, to_offset: i.to_offset,
        ...(i.from_port && { from_port: i.from_port }), ...(i.to_port && { to_port: i.to_port }), ...(i.from_near && { from_near: i.from_near }), ...(i.to_near && { to_near: i.to_near }), ...(i.mid_doors && { mid_doors: String(i.mid_doors).split(';').map(x => x.trim()).filter(Boolean) }), ...(exit && { exit }),
        width: i.width, ...(i.span !== undefined && { span: i.span }), route: i.route, via: i.via, doors, ...(i.curve === 'smooth' && { curve: 'smooth' }), ...(i.style === 'natural' && { style: 'natural' }), seed: i.seed, ...originOf(i.origin),
      });
    });
    return { m, line };
  },
  cli: {
    usage: '       artgen dungeon link <id> <room|corridor:id> <room|x,y|C4|corridor:id> [--width 1 | --span 10] [--route auto|hv|vh|straight|around|maze] [--via x,y,…] [--doors door,none] [--from-side n|e|s|w] [--from-offset n] [--to-side …] [--to-offset n] [--from-port x,y] [--to-port x,y] [--from-near x,y] [--to-near x,y] [--mid-doors "9:double;14:door"] [--curve smooth] [--style natural] [--seed n] [--id name] [--exit "To the caves" [--exit-href url] [--fade 3]] [--origin name]\n                     a corridor end is square and reaches half the width past a point end; corridor:<id> joins at the point of it nearest the other end (a corner or an end of a U), so give --from-near / --to-near to meet it along a run',
    text: (r, i) => [`${r.m.id}: ${r.line}`, ...warningLines(r.m), next(i, r.m.id)].join('\n'), json: r => V(r.m.corridors),
  },
  mcp: { exclude: 'dungeon_edit link covers it' }, python: {},
});

const corridorOf = (m: dungeon.DungeonSpec, i: Inp, name: string): number => {
  const k = Number(i.index);
  if (!Number.isInteger(k) || k < 0 || k >= m.corridors.length) throw new Error(`dungeon ${name} <id> <index> (corridors 0..${m.corridors.length - 1}; artgen dungeon show)`);
  return k;
};
const unlink = defineOp({
  name: 'dungeon.unlink', module: 'maps', effect: 'write', summary: 'Remove a corridor (and the corridors that join it).',
  params: { id: idParam('the dungeon id', 'dungeon unlink: <id> <index>'), path: pathParam('dungeon'), index: p.str('the corridor\'s index (dungeon show)', { positional: true }) },
  run(i: Inp, ctx) { return updateDungeon(projectOf(i, ctx), refOf(i), m => { corridorOf(m, i, 'unlink'); dungeon.editDungeon(m, { op: 'unlink', index: Number(i.index) }); }); },
  cli: { usage: '       artgen dungeon unlink <id> <i>', text: (m, i) => [`${m.id}: ${m.corridors.length} corridors`, ...warningLines(m), next(i, m.id)].join('\n'), json: m => V(m.corridors) },
  mcp: { exclude: 'dungeon_edit unlink covers it' }, python: {},
});

const door = defineOp({
  name: 'dungeon.door', module: 'maps', effect: 'write', summary: 'Set the door at one end of a corridor.',
  params: {
    id: idParam('the dungeon id', 'dungeon door: <id> <index>'), path: pathParam('dungeon'), index: p.str('the corridor\'s index (dungeon show)', { positional: true }),
    end: p.str('from | to (not with --at)', { positional: true }), kind: p.str('door | secret | locked | portcullis | arch | double | none', { positional: true }),
    at: p.str('a door in the run instead of at an end: a distance in cells from the corridor\'s start, or x,y (the nearest point on it); kind none removes the one there'),
  },
  run(i: Inp, ctx) {
    return updateDungeon(projectOf(i, ctx), refOf(i), m => {
      corridorOf(m, i, 'door');
      // with --at the end is not given, so the kind is the first word after the index
      if (i.at !== undefined) {
        const kind = dungeon.doorPair((i.end && i.end !== 'from' && i.end !== 'to' ? i.end : i.kind) ?? 'none')![0];
        dungeon.editDungeon(m, { op: 'door', index: Number(i.index), at: /^\s*-?[\d.]+\s*$/.test(i.at) ? +i.at : i.at, kind });
        return;
      }
      const kind = dungeon.doorPair(i.kind ?? 'none')![0];
      if (i.end !== 'from' && i.end !== 'to') throw new Error('dungeon door <id> <index> from|to <kind|none>');
      dungeon.editDungeon(m, { op: 'door', index: Number(i.index), end: i.end, kind });
    });
  },
  cli: { usage: '       artgen dungeon door <id> <i> from|to <kind|none>  |  <id> <i> <kind|none> --at <distance|x,y>   a door in the run itself', text: (m, i) => [`${m.id}: ${m.corridors.length} corridors`, ...warningLines(m), next(i, m.id)].join('\n'), json: m => V(m.corridors) },
  mcp: { exclude: 'dungeon_edit door covers it' }, python: {},
});

const block = defineOp({
  name: 'dungeon.block', module: 'maps', effect: 'write', summary: 'Add, split again or remove a block: one shape split into rooms that share walls, with doors between them.',
  params: {
    id: idParam('the dungeon id', 'dungeon block: <id> add|split|rm'), path: pathParam('dungeon'), action: p.str('add | split | rm', { positional: true }), target: p.str('add: the shape (rect, octagon, circle, hex, poly); split, rm: the block id', { positional: true }),
    at: p.str('the top-left corner: x,y or a cell like C4'), size: p.size('width x height in cells, e.g. 12x8', { error: CELLS }), points: p.points('poly: x,y,… of the outline'),
    split: p.oneOf(dungeon.SPLIT_MODES, 'bsp | rows | cols | grid | cuts'), min: p.num('about the size of each room, cells'), cuts_x: p.list('number', 'cuts mode: the x lines'), cuts_y: p.list('number', 'cuts mode: the y lines'),
    seed: p.num('the layout seed'), doors: p.num('extra doors, 0..1'), block_id: p.str('add: the new block\'s id (default b<n>)'),
  },
  run(i: Inp, ctx) {
    const P = projectOf(i, ctx);
    let note = '';
    const m = updateDungeon(P, refOf(i), m => {
      const bid = i.target, cuts = i.cuts_x || i.cuts_y ? { ...(i.cuts_x && { x: i.cuts_x }), ...(i.cuts_y && { y: i.cuts_y }) } : undefined;
      if (i.action === 'add') {
        if (!['rect', 'octagon', 'circle', 'hex', 'poly'].includes(bid)) throw new Error('dungeon block <id> add rect|octagon|circle|hex|poly');
        const o: dungeon.DungeonOp = { op: 'add_block', shape: bid, split: i.split ?? 'bsp', ...(i.min !== undefined && { min: i.min }), ...(cuts && { cuts }), ...(i.seed !== undefined && { seed: i.seed }), ...(i.doors !== undefined && { doors: i.doors }), ...(i.block_id && { id: i.block_id }) };
        if (bid === 'poly') o.points = needPoints(i.points, '--points');
        else {
          if (!i.at || !i.size) throw new Error('dungeon block <id> add <shape> --at x,y|C4 --size WxH');
          Object.assign(o, { at: i.at, w: i.size[0], h: i.size[1] });
        }
        note = dungeon.editDungeon(m, o);
      } else if (i.action === 'split') {
        if (!m.blocks?.some(x => x.id === bid)) throw new Error(`no block ${bid} (have: ${(m.blocks ?? []).map(x => x.id).join(', ') || 'none'})`);
        note = dungeon.editDungeon(m, {
          op: 'split_block', id: bid, ...(i.split && { split: i.split }), ...(i.min !== undefined && { min: i.min }), ...(cuts && { cuts }), ...(i.seed !== undefined && { seed: i.seed }),
          reseed: !i.split && i.min === undefined, ...(i.doors !== undefined && { doors: i.doors }),
        });
      } else if (i.action === 'rm') note = dungeon.editDungeon(m, { op: 'remove_block', id: bid });
      else throw new Error('dungeon block <id> add|split|rm');
    });
    return { m, note };
  },
  cli: {
    usage: [
      '       artgen dungeon block <id> add rect|octagon|circle|hex|poly --at x,y --size WxH [--points x,y,…] [--split bsp|rows|cols|grid|cuts] [--min 3] [--cuts-x 4,8] [--cuts-y 6] [--seed n] [--doors 0.25] [--block-id b1]',
      '                  | split <bid> [--seed n] [--split mode] [--min n] | rm <bid>   one shape split into rooms that share walls, with doors between (a block id in link means its nearest room)',
    ],
    text: (r, i) => [`${r.m.id}: ${r.note}`, ...warningLines(r.m), next(i, r.m.id)].join('\n'), json: r => V(r.m.blocks ?? []),
  },
  mcp: { exclude: 'dungeon_edit add_block / split_block / remove_block covers it' }, python: {},
});

const connect = defineOp({
  name: 'dungeon.connect', module: 'maps', effect: 'write', summary: 'Put a door or an opening in the wall two touching rooms share.',
  params: {
    id: idParam('the dungeon id', 'dungeon connect: <id>'), path: pathParam('dungeon'),
    a: p.str('the first room', { positional: true, required: 'dungeon connect <id> <room> <room> [--kind door|secret|locked|portcullis|arch|open] [--at x,y] [--width 1]' }),
    b: p.str('the second room', { positional: true, required: 'dungeon connect <id> <room> <room> [--kind door|secret|locked|portcullis|arch|open] [--at x,y] [--width 1]' }),
    kind: p.oneOf([...dungeon.DOOR_KINDS, 'open'], 'door | secret | locked | portcullis | arch | open', { error: `open or one of ${dungeon.DOOR_KINDS.join(', ')}` }),
    at: p.str('a point on their shared wall: x,y'), width: p.num('the opening in cells (default 1)'), origin: p.str('who wrote it (a sync replaces its own)'),
    weight: p.num('the stroke of the wall the two rooms share, like style partition (0.2..4): a thin gap or a heavy wall'), line: p.oneOf(dungeon.WALL_LINES, 'how that wall is drawn: solid (default) | dashed (an illusory wall) | none'),
  },
  run(i: Inp, ctx) {
    let line = '';
    const m = updateDungeon(projectOf(i, ctx), refOf(i), m => { line = dungeon.editDungeon(m, { op: 'connect', a: i.a, b: i.b, ...(i.at && { at: i.at }), ...(i.kind && { kind: i.kind }), ...(i.width !== undefined && { width: i.width }), ...(i.weight !== undefined && { weight: i.weight }), ...(i.line && { line: i.line }), ...originOf(i.origin) }); });
    return { m, line };
  },
  cli: {
    usage: '       artgen dungeon connect <id> <room> <room> [--kind door|secret|locked|portcullis|arch|double|open] [--at x,y] [--width 1] [--weight f] [--line solid|dashed|none] | disconnect <id> <i>   a door or opening in the wall two touching rooms share',
    text: (r, i) => [`${r.m.id}: ${r.line}`, ...warningLines(r.m), next(i, r.m.id)].join('\n'), json: r => V(r.m.connections),
  },
  mcp: { exclude: 'dungeon_edit connect covers it' }, python: {},
});

const disconnect = defineOp({
  name: 'dungeon.disconnect', module: 'maps', effect: 'write', summary: 'Remove a connection between touching rooms.',
  params: { id: idParam('the dungeon id', 'dungeon disconnect: <id> <index>'), path: pathParam('dungeon'), index: p.str('the connection\'s index (dungeon show)', { positional: true }) },
  run(i: Inp, ctx) {
    return updateDungeon(projectOf(i, ctx), refOf(i), m => {
      const k = Number(i.index);
      if (!Number.isInteger(k) || k < 0 || k >= (m.connections?.length ?? 0)) throw new Error(`dungeon disconnect <id> <index> (connections 0..${(m.connections?.length ?? 0) - 1}; artgen dungeon show)`);
      dungeon.editDungeon(m, { op: 'disconnect', index: k });
    });
  },
  cli: { usage: [], text: (m, i) => `${m.id}: ${m.connections?.length ?? 0} connections\n${next(i, m.id)}`, json: m => V(m.connections ?? []) },
  mcp: { exclude: 'dungeon_edit disconnect covers it' }, python: {},
});

const ring = defineOp({
  name: 'dungeon.ring', module: 'maps', effect: 'write', summary: 'Add or remove a ring: a dashed or solid line over the rock with no floor.',
  params: {
    id: idParam('the dungeon id', 'dungeon ring: <id> add|rm'), path: pathParam('dungeon'), action: p.str('add | rm', { positional: true }), target: p.str('add: circle or poly; rm: the ring\'s index', { positional: true }),
    at: p.str('circle: the centre, x,y or a cell like C4'), r: p.num('circle: the radius in cells'), points: p.points('poly: x,y,… of the outline'),
    line: p.oneOf(['solid', 'dashed'], 'dashed (default) | solid'), width: p.num('the line\'s width in cells (0.02..2, default 0.12)'), dash: p.str('dash,gap in cells (default 0.5,0.3)'), origin: p.str('who wrote it (a sync replaces its own)'),
  },
  run(i: Inp, ctx) {
    let line = '';
    const m = updateDungeon(projectOf(i, ctx), refOf(i), m => {
      if (i.action === 'add') {
        if (i.target !== 'circle' && i.target !== 'poly') throw new Error('dungeon ring <id> add circle --at x,y --r n | add poly --points x,y,…');
        const o: dungeon.DungeonOp = { op: 'add_ring', shape: i.target };
        if (i.target === 'circle') { if (!i.at || i.r === undefined) throw new Error('dungeon ring <id> add circle --at x,y|C4 --r n'); o.at = i.at; o.r = i.r; } else o.points = needPoints(i.points, '--points');
        if (i.line) o.line = i.line;
        if (i.width !== undefined) o.width = i.width;
        if (i.dash) o.dash = String(i.dash).split(',').map(Number);
        Object.assign(o, originOf(i.origin));
        line = dungeon.editDungeon(m, o);
      } else if (i.action === 'rm') line = dungeon.editDungeon(m, { op: 'remove_ring', index: Number(i.target) });
      else throw new Error('dungeon ring <id> add|rm');
    });
    return { m, line };
  },
  cli: {
    usage: '       artgen dungeon ring <id> add circle --at x,y|C4 --r n | add poly --points x,y,… [--line solid|dashed] [--width 0.12] [--dash 0.5,0.3] [--origin name] | rm <i>   a line over the rock with no floor (a ring of dashes, an illusory wall)',
    text: (r, i) => [`${r.m.id}: ${r.line}`, ...warningLines(r.m), next(i, r.m.id)].join('\n'), json: r => V(r.m.rings ?? []),
  },
  mcp: { exclude: 'dungeon_edit add_ring / remove_ring covers it' }, python: {},
});

const fit = defineOp({
  name: 'dungeon.fit', module: 'maps', effect: 'write', summary: 'Crop the sheet to the rooms, with a margin.',
  params: { id: idParam('the dungeon id', 'dungeon fit: <id>'), path: pathParam('dungeon'), margin: p.num('cells of margin (default 2)') },
  run(i: Inp, ctx) { return updateDungeon(projectOf(i, ctx), refOf(i), m => { dungeon.editDungeon(m, { op: 'fit', margin: i.margin ?? 2 }); }); },
  cli: { usage: '       artgen dungeon fit <id> [--margin 2]', text: (m, i) => `${m.id}: ${m.cols}×${m.rows} cells\n${next(i, m.id)}`, json: m => V({ cols: m.cols, rows: m.rows }) },
  mcp: { exclude: 'dungeon_edit fit covers it' }, python: {},
});

const label = defineOp({
  name: 'dungeon.label', module: 'maps', effect: 'write', summary: 'Add a label to a dungeon.',
  params: {
    id: idParam('the dungeon id', 'dungeon label: <id>'), path: pathParam('dungeon'), text: p.str('the label text', { positional: true }), at: p.str('x,y or a cell like C4'),
    kind: p.oneOf(dungeon.LABEL_KINDS, 'name (bold) | note (italic) | area (big spaced capitals); default name'), size: p.num('size factor'), angle: p.num('degrees'), href: p.str('a link: http(s), a relative path or #anchor'), origin: p.str('who wrote it (a sync replaces its own)'),
  },
  run(i: Inp, ctx) {
    const P = projectOf(i, ctx);
    if (!i.text || !i.at) throw new Error('dungeon label <id> "Text" --at x,y|C4');
    const m = updateDungeon(P, refOf(i), m => {
      const [x, y] = dungeon.parsePoint(i.at);
      m.overlay.labels.push({ text: i.text, x, y, kind: (i.kind ?? 'name') as dungeon.LabelKind, ...(i.size !== undefined && { size: i.size }), ...(i.angle !== undefined && { angle: i.angle }), ...(i.href && { href: i.href }), ...originOf(i.origin) });
    });
    return { m, n: m.overlay.labels.length };
  },
  cli: { usage: '       artgen dungeon label <id> "Text" --at x,y|C4 [--kind name|note|area] [--size f] [--angle deg] [--href url] [--origin name]', text: (r, i) => [`${r.m.id}: label ${r.n - 1} "${i.text}"`, ...warningLines(r.m), next(i, r.m.id)].join('\n'), json: r => V(r.m.overlay.labels) },
  mcp: { exclude: 'dungeon_overlay add_labels covers it' }, python: {},
});

const symbol = defineOp({
  name: 'dungeon.symbol', module: 'maps', effect: 'write', summary: 'Add a symbol to a dungeon.',
  params: {
    id: idParam('the dungeon id', 'dungeon symbol: <id>'), path: pathParam('dungeon'), kind: p.str('the symbol kind (artgen dungeon symbols)', { positional: true }), at: p.str('x,y or a cell like C4'),
    scale: p.num('size factor'), angle: p.num('degrees'), origin: p.str('who wrote it (a sync replaces its own)'),
    scale_x: p.num('a width factor on top of --scale (a stair run 0.8 wide: --scale-x 0.8 --scale-y 4)'), scale_y: p.num('a length factor on top of --scale'), sweep: p.num('curved-arrow: how far it turns, degrees (default 120; negative: anticlockwise)'),
  },
  run(i: Inp, ctx) {
    const P = projectOf(i, ctx);
    if (!i.kind || !i.at) throw new Error('dungeon symbol <id> <kind> --at x,y|C4 (kinds: artgen dungeon symbols)');
    const m = updateDungeon(P, refOf(i), m => {
      const [x, y] = dungeon.parsePoint(i.at);
      if (!dungeon.SYMBOLS[i.kind]) throw new Error(`unknown symbol ${i.kind} (have: ${dungeon.SYMBOL_KINDS.join(', ')})`);
      m.overlay.symbols.push({ kind: i.kind, x, y, ...(i.scale !== undefined && { scale: i.scale }), ...(i.scale_x !== undefined && { scaleX: i.scale_x }), ...(i.scale_y !== undefined && { scaleY: i.scale_y }), ...(i.sweep !== undefined && { sweep: i.sweep }), ...(i.angle !== undefined && { angle: i.angle }), ...originOf(i.origin) });
    });
    return { m, n: m.overlay.symbols.length };
  },
  cli: { usage: '       artgen dungeon symbol <id> <kind> --at x,y|C4 [--scale f] [--scale-x f] [--scale-y f] [--sweep deg] [--angle deg] [--origin name]', text: (r, i) => [`${r.m.id}: symbol ${r.n - 1} "${i.kind}"`, ...warningLines(r.m), next(i, r.m.id)].join('\n'), json: r => V(r.m.overlay.symbols) },
  mcp: { exclude: 'dungeon_overlay add_symbols covers it' }, python: {},
});

const check = defineOp({
  name: 'dungeon.check', module: 'maps', effect: 'read', summary: 'Check a dungeon file: every error with its JSON path, then drawing errors and warnings.',
  description: `Check a dungeon: every error in its file with the JSON path (a field out of range, a room id that is not there), then drawing errors and warnings, each with the id of its kind (${Object.keys(dungeon.CHECK_IDS).join(', ')}). Fix errors before rendering; look at each warning. errors: ids of warnings to report as errors (or "all").`,
  params: {
    id: idParam('the dungeon id', 'dungeon check: <id>'), path: pathParam('dungeon'),
    errors: { kind: 'list', item: 'string', doc: 'warning ids to report as errors (or all): door-off-wall,rooms-merge', schema: { type: 'array', items: { type: 'string' } } } as Param,
  },
  run(i: Inp, ctx) {
    const raise = (i.errors as string[] | undefined) ?? [], ids = Object.keys(dungeon.CHECK_IDS);
    for (const id of raise) if (id !== 'all' && !ids.includes(id)) throw new Error(`--errors: ${id} is not a check id (${ids.join(', ')}, or all)`);
    return checkDungeonFile(projectOf(i, ctx), refOf(i), raise);
  },
  cli: {
    usage: '       artgen dungeon check <id> [--errors id,id|all] [--json]   every error in the file with its JSON path, then drawing errors and warnings, each with its id (door-off-wall, rooms-merge, corridor-along-wall, through-room, …: artgen schema dungeon --checks); --errors reports those warnings as errors; exits 1 when there are errors',
    text(r) {
      const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
      return [r.ok ? `${r.file}: ok${r.warnings.length ? `, ${n(r.warnings.length, 'warning')}` : ''}` : `${r.file}: ${n(r.errors.length, 'error')}${r.warnings.length ? `, ${n(r.warnings.length, 'warning')}` : ''}`,
        ...r.errors.map((e: dungeon.Issue) => `  error: ${e.path || '(file)'}: ${e.message}${e.id ? ` [${e.id}]` : ''}`), ...r.warnings.map((e: dungeon.Issue) => `  warning: ${e.path || '(file)'}: ${e.message}${e.id ? ` [${e.id}]` : ''}`)].join('\n');
    },
    json: r => V(r), exit: r => (r.ok ? 0 : 1),
  },
  mcp: {}, python: {},
});

const overlay = defineOp({
  name: 'dungeon.overlay', module: 'maps', effect: 'write', summary: 'Remove or clear labels and symbols on a dungeon, or add them as JSON lists.',
  description: 'Labels and symbols over a dungeon (the follow-up layer). add_labels: [{text, at:"x,y"|"C4" or x,y, kind: name|note|area, size?, angle?, href? (a link: http(s), a relative path or #anchor)}]; add_symbols: [{kind, at or x,y, scale?, scaleX?/scaleY? (a width and a length factor on top of scale), sweep? (curved-arrow: degrees turned), angle?}] (kinds from dungeon_list: stairs, pillar, statue, altar, chest, trap, pit, pool, spiral-stair, pit-filled, pool-filled, arch-stair, curved-arrow, …); remove_labels / remove_symbols: indices (from dungeon_get); clear: "labels"|"symbols"|"all". Room names and numbers are room settings (dungeon_edit set_room).',
  params: { id: idParam('the dungeon id', 'dungeon overlay: <id> rm|clear'), path: pathParam('dungeon'), ...overlayParams('labels | symbols') },
  run(i: Inp, ctx) {
    return updateDungeon(projectOf(i, ctx), refOf(i), m => {
      const pt = (o: Inp): [number, number] => (typeof o.at === 'string' ? dungeon.parsePoint(o.at) : Array.isArray(o.at) ? [Number(o.at[0]), Number(o.at[1])] : [Number(o.x), Number(o.y)]);
      overlayEdit(m, i, {
        name: 'dungeon', strict: ctx.surface === 'cli',
        addLabel(l) { const [x, y] = pt(l); m.overlay.labels.push({ text: String(l.text), x, y, kind: (l.kind ?? 'name') as dungeon.LabelKind, ...(typeof l.size === 'number' && { size: l.size }), ...(typeof l.angle === 'number' && { angle: l.angle }), ...(typeof l.href === 'string' && l.href && { href: l.href }), ...(typeof l.origin === 'string' && l.origin && { origin: l.origin }) }); },
        addSymbol(s) {
          if (!dungeon.SYMBOLS[String(s.kind)]) throw new Error(`unknown symbol ${String(s.kind)} (have: ${dungeon.SYMBOL_KINDS.join(', ')})`);
          const [x, y] = pt(s); m.overlay.symbols.push({ kind: String(s.kind), x, y, ...(typeof s.scale === 'number' && { scale: s.scale }), ...(typeof s.scaleX === 'number' && { scaleX: s.scaleX }), ...(typeof s.scaleY === 'number' && { scaleY: s.scaleY }), ...(typeof s.sweep === 'number' && { sweep: s.sweep }), ...(typeof s.angle === 'number' && { angle: s.angle }), ...(typeof s.origin === 'string' && s.origin && { origin: s.origin }) });
        },
      });
    });
  },
  cli: {
    usage: '       artgen dungeon overlay <id> rm label|symbol <i> | clear [labels|symbols]   or  [--add-labels \'<json>\'] [--add-symbols \'<json>\'] [--remove-labels i,j] [--remove-symbols i,j] [--clear labels|symbols|all]',
    text: m => `${m.id}: ${m.overlay.labels.length} labels, ${m.overlay.symbols.length} symbols`, json: m => V(m.overlay),
  },
  mcp: { content: m => [text(overlayLines(m))] }, python: {},
});

/** dungeon_render also returns the PNG, drawn at 24 px a cell unless ppu is given. */
async function renderPreview(r: Inp, i: Inp, ctx: Ctx): Promise<Content[]> {
  const P = ctx.project(), layers = layersOf(i.layers, v => parseLayers(v, dungeon.DUNGEON_LAYERS));
  const files = r.files.map((f: string) => ctx.rel(f));
  const look = typeof i.ppu === 'number' ? files.filter((f: string) => f.endsWith('.png')) : (await renderDungeonFiles(P, i.id, { ppu: 24, layers, formats: ['png'], out: join(P.art, 'dungeons', i.id, 'out', 'preview') })).files.map((f: string) => ctx.rel(f));
  return [text({ ...r, files }), ...look.map((f: string) => pngFile(join(P.root, f)))];
}

const render = defineOp({
  name: 'dungeon.render', module: 'maps', effect: 'render', summary: 'Render a dungeon to black-and-white SVG and/or PNG.',
  description: 'Render a dungeon to art/dungeons/<id>/out/ (black-and-white SVG + PNG) and return the PNG to look at. layers turns layers off/on: rock, floors, grid, doors, symbols, numbers, labels, title, scale, compass. ppu: pixels per cell (default 40; the returned image uses 24 unless set).',
  params: {
    id: idParam('the dungeon id', 'dungeon render: <id>'), path: pathParam('dungeon'), ppu: p.num('pixels per cell (default 40)'),
    layers: p.str('layers to turn off/on, e.g. grid=off,labels=off', { schema: { type: 'object', description: 'layers to turn off/on, e.g. { grid: false }' } }),
    format: p.oneOf(['svg', 'png', 'both'], 'svg, png or both (default both)', { mcp: false, error: 'svg, png or both' }), fit: p.str('180x260mm or 800x600px: pick the scale that fits the window in the box', { mcp: false }),
    page_scale: p.str('output pixels per millimetre on the page', { mcp: false }), crop: p.str('x,y,w,h in cells: a window on the render', { mcp: false }),
    room: { kind: 'string', doc: 'crop round this room (a room id or a number like F.3), its doors and the first --margin cells of each corridor; repeat for more', repeat: true, mcp: false } as Param,
    margin: p.num('with --room: cells of margin (default 2)', { mcp: false }), out: p.str('the folder to render into', { mcp: false }),
  },
  async run(i: Inp, ctx) {
    const P = projectOf(i, ctx), format = i.format ?? 'both';
    return renderDungeonFiles(P, refOf(i), {
      formats: format === 'both' ? ['svg', 'png'] : [format as 'svg' | 'png'], ppu: i.ppu, pageScale: pageScaleOf(i.page_scale), ...viewOf(i, () => 1),
      rooms: i.room ?? [], margin: i.margin, layers: layersOf(i.layers, v => parseLayers(v, dungeon.DUNGEON_LAYERS)), out: i.out,
    });
  },
  cli: {
    usage: [
      '       artgen dungeon render <id> [--format svg|png|both] [--ppu 40 | --fit 180x260mm|px] [--page-scale px/mm] [--crop x,y,w,h] [--room id|F.3 … [--margin 2]] [--layers grid=off,labels=off] [--out dir]',
      '         (--room, repeated, crops round those rooms, their doors and the first --margin cells of each corridor)',
    ],
    text: (r, i) => [`${i.path ?? i.id} ${r.size.join('×')} px, ${r.ppu} px a cell, window ${r.crop.join(',')}: ${r.rooms} rooms, ${r.corridors} corridors, ${r.doors} doors`, ...(r.warnings ?? []).map((w: string) => `  warning: ${w}`), ...r.unplaced.map((u: { index?: number; room?: string; text: string }) => (u.room !== undefined ? `  no free spot for room ${u.room}'s label "${u.text}"` : `  no free spot for label ${u.index} "${u.text}"`)), ...r.files.map((f: string) => `  ${f}`)].join('\n'),
    json: r => V(r),
  },
  mcp: { content: renderPreview }, python: {},
});

const facts = defineOp({
  name: 'dungeon.facts', module: 'maps', effect: 'read', summary: 'A dungeon read back as numbers: each room\'s box and doors, corridors, exits, overlaps and unreached rooms.',
  description: 'A dungeon read back as numbers: each room\'s box and doors, each corridor\'s ends and length, the exits, the overlapping rooms and the rooms no corridor reaches. Positions in cells, lengths also in the scale unit.',
  params: { id: idParam('the dungeon id', 'dungeon facts: <id>'), path: pathParam('dungeon') },
  run: (i: Inp, ctx) => dungeon.dungeonFacts(readDungeon(projectOf(i, ctx), refOf(i))),
  cli: { usage: '       artgen dungeon facts <id> [--json]   each room\'s box and doors, each corridor\'s ends and length, the exits, the overlapping rooms and the rooms no corridor reaches', text: r => describeDungeonFacts(r), json: r => V(r) },
  mcp: {}, python: {},
});

const sync = defineOp({
  name: 'dungeon.sync', module: 'maps', effect: 'write', summary: 'Replace the entries of one origin from a regenerated file, keeping every other.',
  params: {
    origin: p.str('the origin to replace (e.g. tables)', { required: 'dungeon sync <id>|--file target.json --from new.json --origin tables' }),
    from: p.str('the new file: every entry in it carries the origin', { required: 'dungeon sync <id>|--file target.json --from new.json --origin tables' }),
    id: idParam('the dungeon id', 'dungeon sync: <id>'), path: pathParam('dungeon'),
  },
  run(i: Inp, ctx) {
    let report!: SyncReport;
    updateDungeon(projectOf(i, ctx), refOf(i), m => { const r = dungeon.syncDungeon(m, dungeon.parseDungeon(readJson(i.from)), i.origin); report = r.report; return r.spec; });
    return report;
  },
  cli: { usage: '       artgen dungeon sync <id>|--file target.json --from new.json --origin tables [--json]   the same for rooms, corridors, walls, labels and symbols; a hand-edited field of a generated room is reported and the table\'s value kept', text: (r, i) => syncText(String(i.path ?? i.id), r), json: r => V(r) },
  mcp: { exclude: 'reads --from by path (consumer tooling)' }, python: {},
});


/**
 * The layouts a design may use: the bundled set, then the project's (`art/dungeons/layouts/*.json`), then a folder named by
 * `--layouts`; a later one of the same id wins. Each is checked as it is read.
 */
function layoutLibrary(i: Inp, ctx: Ctx): { layouts: dungeon.Layout[]; from: Record<string, string> } {
  const from: Record<string, string> = Object.fromEntries(dungeon.LAYOUTS.map(l => [l.id, 'bundled'])), byId = new Map(dungeon.LAYOUTS.map(l => [l.id, l]));
  let project: string | null = null;
  try { project = ctx.project()?.art ?? null; } catch { project = null; }
  const dirs = [...(project ? [join(project, 'dungeons', 'layouts')] : []), ...(typeof i.layouts === 'string' ? [i.layouts] : [])];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
      const l = readJson(join(dir, f)) as dungeon.Layout, errs = dungeon.validateLayout(l);
      if (errs.length) throw new Error(`${join(dir, f)}:\n  ${errs.join('\n  ')}`);
      byId.set(l.id, l); from[l.id] = ctx.rel(join(dir, f));
    }
  }
  return { layouts: [...byId.values()], from };
}
const layoutsParam = p.str('a folder of layout files (<id>.json) to use as well as the bundled ones and the project\'s art/dungeons/layouts', { mcp: false });

const layoutsList = defineOp({
  name: 'dungeon.layouts', module: 'maps', effect: 'read', summary: 'List the layouts (design patterns) a dungeon design can use: the bundled ones and the project\'s.',
  description: 'The layouts a design can use: their ids, names, tags, parameters, parts and sockets, and where each came from (bundled, or a file in art/dungeons/layouts). A layout\'s format is artgen schema layout.',
  params: { layouts: layoutsParam, tag: p.str('only layouts with this tag') },
  run(i: Inp, ctx) {
    const { layouts, from } = layoutLibrary(i, ctx);
    return layouts.filter(l => typeof i.tag !== 'string' || (l.tags ?? []).includes(i.tag)).map(l => ({
      id: l.id, name: l.name ?? '', tags: l.tags ?? [], from: from[l.id], rigid: !!l.rigid, params: l.params ?? {},
      parts: l.parts.map(p => ({ role: p.role, count: p.count ?? 1, shape: p.shape ?? 'rect', w: p.w, h: p.h })), sockets: (l.sockets ?? []).map(k => ({ name: k.name, part: k.part, bearing: dungeon.bearingOf(k.bearing) })),
    }));
  },
  cli: {
    usage: '       artgen dungeon layouts [--tag hub] [--layouts dir] [--json]   the layouts a design can use (artgen schema layout)',
    text: (ls: { id: string; name: string; tags: string[]; from: string; rigid: boolean; parts: { role: string; count: number | string }[]; sockets: { name: string; bearing: number }[] }[]) => ls.map(l => [
      `${l.id.padEnd(16)} ${l.name}${l.rigid ? ' (rigid)' : ''}  [${l.tags.join(', ')}]  ${l.from}`,
      `${''.padEnd(16)} parts ${l.parts.map(p => (p.count === 1 ? p.role : `${p.role}×${p.count}`)).join(', ')}; sockets ${l.sockets.map(k => `${k.name} ${k.bearing}°`).join(', ') || 'none'}`]).flat().join('\n'),
    json: ls => V(ls),
  },
  mcp: {}, python: {},
});

const design = defineOp({
  name: 'dungeon.design', module: 'maps', effect: 'read', summary: 'Expand a dungeon design (layouts, bindings, joins) to a layout graph, and say what it made.',
  description: 'Expand a design (artgen schema design): the layouts it uses (bundled, the project\'s art/dungeons/layouts, or its own), the rooms each role holds, its own rooms and ways, and joins between sockets and rooms. Joined sockets must face one another and match in width; a room whose walls are short for its ways grows. Returns the graph (artgen schema graph) and a report: the rooms each use made, the sockets and which are joined, the rooms grown, warnings. out writes the graph to a file; dungeon layout --design lays it out directly.',
  params: {
    design_file: p.str('the design, a JSON file', { flag: '--design', mcp: false }), design: p.json({ type: 'object' }, 'the design: {uses, bind?, joins?, rooms?, ways?, layouts?, and any graph setting}', { cli: false }),
    out: p.str('write the graph to this file', { mcp: false }), layouts: layoutsParam,
  },
  run(i: Inp, ctx) {
    const d = (i.design_file ? readJson(i.design_file) : i.design) as dungeon.Design;
    if (!d?.uses) throw new Error('dungeon design: a design is required (--design d.json)');
    const { graph, report } = dungeon.expandDesign(d, layoutLibrary(i, ctx).layouts);
    if (typeof i.out === 'string') writeFileSync(i.out, JSON.stringify(graph, null, 2) + '\n');
    return { graph, report, out: typeof i.out === 'string' ? ctx.rel(i.out) : undefined };
  },
  cli: {
    usage: '       artgen dungeon design --design d.json [--out graph.json] [--layouts dir] [--json]   a design expanded to a layout graph (artgen schema design)',
    text: (r: { graph: dungeon.Graph; report: dungeon.ExpandReport; out?: string }) => [
      `${r.graph.rooms.length} rooms, ${r.graph.ways.length} ways from ${r.report.uses.length} layouts${r.out ? `: ${r.out}` : ''}`,
      ...r.report.uses.map(u => `  ${u.id} (${u.layout}): ${u.rooms.join(', ')}`),
      ...r.report.sockets.filter(k => !k.joined).map(k => `  open socket ${k.use}.${k.name} on ${k.room}, ${k.bearing}°`),
      ...r.report.grown.map(g => `  ${g.room} grown from ${g.from.join('×')} to ${g.to.join('×')} for its ${g.ways} ways`),
      ...r.report.warnings.map(w => `  warning: ${w}`),
      r.out ? `next: artgen dungeon layout --file level.json --graph ${r.out} --seeds 12` : 'next: artgen dungeon layout --file level.json --design <design.json> --seeds 12'].join('\n'),
    json: r => V(r),
  },
  mcp: {}, python: {},
});

const extract = defineOp({
  name: 'dungeon.extract', module: 'maps', effect: 'write', summary: 'Abstract rooms of a dungeon into a layout (a design pattern) that designs can use.',
  description: 'Make a layout from rooms of a drawn dungeon: one part per room, its size a range round the drawn one (rigid: exact, with its place), ties from the connections and corridors between them, each room\'s side of the one before it, and a socket for every corridor or connection that leaves the set. Only topology and proportions are kept, with where they came from; add patterns only from maps you own or may study. Writes art/dungeons/layouts/<name>.json (or out).',
  params: {
    id: idParam('the dungeon', 'dungeon extract: <id> (or --file)'), path: pathParam('dungeon'),
    rooms: p.str('the rooms that make up the structure: ids, comma-separated', { required: 'dungeon extract: --rooms a,b,c' }), name: p.str('the layout\'s id', { required: 'dungeon extract: --name cell-row' }),
    roles: p.str('roles by room: room=role,…'), rigid: p.bool('keep each room\'s place exactly (a rigid layout)'), spread: p.num('how far sizes range either side of the drawn ones (default 0.25)'),
    title: p.str('what the layout is'), tags: p.str('tags, comma-separated'), out: p.str('write the layout here instead of art/dungeons/layouts', { mcp: false }), force: p.bool('overwrite a layout of that name'),
  },
  run(i: Inp, ctx) {
    const m = readDungeon(projectOf(i, ctx), refOf(i)), list = (v: unknown) => (typeof v === 'string' ? v.split(',').map(x => x.trim()).filter(Boolean) : []);
    const roles = Object.fromEntries(list(i.roles).map(kv => kv.split('=').map(x => x.trim()) as [string, string]));
    const l = dungeon.extractLayout(m, { id: String(i.name), rooms: list(i.rooms), roles, rigid: i.rigid === true, ...(typeof i.spread === 'number' && { spread: i.spread }), ...(typeof i.title === 'string' && { name: i.title }), tags: list(i.tags), origin: i.path ? ctx.rel(i.path) : String(i.id) });
    let file = typeof i.out === 'string' ? i.out : null;
    if (!file) { const P = ctx.project(); file = join(P.art, 'dungeons', 'layouts', `${l.id}.json`); }
    if (existsSync(file) && i.force !== true) throw new Error(`${ctx.rel(file)} exists: --force replaces it`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(l, null, 2) + '\n');
    return { file: ctx.rel(file), layout: l };
  },
  cli: {
    usage: '       artgen dungeon extract <id>|--file d.json --rooms a,b,c --name cell-row [--roles a=hall,…] [--rigid] [--spread 0.25] [--title …] [--tags …] [--out l.json] [--force]   rooms of a dungeon as a layout',
    text: (r: { file: string; layout: dungeon.Layout }) => [`${r.file}: layout ${r.layout.id}, ${r.layout.parts.length} parts, ${r.layout.ties?.length ?? 0} ties, sockets ${(r.layout.sockets ?? []).map(k => `${k.name}`).join(', ') || 'none'}${r.layout.rigid ? ' (rigid)' : ''}`, `next: artgen dungeon layouts   (use it in a design: {"uses": [{"id": "x", "layout": "${r.layout.id}"}]})`].join('\n'),
    json: r => V(r),
  },
  mcp: {}, python: {},
});

const trace = defineOp({
  name: 'dungeon.trace', module: 'maps', effect: 'write', summary: 'Measure a drawn map (PNG): its grid, its floor cells and its rooms as rectangles, as a draft dungeon.',
  description: 'The measuring half of tracing a drawn map: the grid\'s pitch and phase from its gridlines (or as given), the floor cells (a light pixel is floor: choose the channel the rock is low in), and the rooms as rectangles of whole cells, at least 2 cells across; thinner floor is left as passage. Writes a draft dungeon file to finish by hand (doors, symbols, labels, other shapes), and reports the grid and the share of floor the rooms cover. Score a finished draft against the source with npm run compare:dungeon.',
  params: {
    id: idParam('the new dungeon\'s id', 'dungeon trace: <id> (or --file)'), path: pathParam('dungeon'),
    image: p.str('the drawn map, a PNG', { required: 'dungeon trace: --image map.png', mcp: false }),
    channel: p.oneOf(['r', 'g', 'b', 'lum'], 'the channel tested for floor (default lum)', { error: 'r, g, b or lum' }), floor: p.num('floor when the channel is above this, 0..255 (default 170)'),
    share: p.num('a cell is floor when this share of its pixels is (default 0.5)'), pitch: p.str('the grid\'s pixels a cell, x[,y], when known'), grid_origin: p.str('where cell 0,0\'s corner lies in pixels, x,y (with pitch)', { flag: '--origin' }),
    min_pitch: p.num('the least pitch to look for, in pixels (default 6)'), min_room: p.num('the fewest cells across a room (default 2; 3 leaves 10 ft passages on a 5 ft grid out)'), force: p.bool('overwrite an existing file (with --file)', { mcp: false }),
  },
  run(i: Inp, ctx) {
    const img = decodePNG(new Uint8Array(readFileSync(String(i.image)))), nums = (v: unknown) => String(v).split(',').map(Number);
    let grid: dungeon.GridFit | undefined;
    if (typeof i.pitch === 'string') {
      const [px, py = px] = nums(i.pitch), [ox, oy] = typeof i.grid_origin === 'string' ? nums(i.grid_origin) : [0, 0];
      grid = { pitch: [px, py], origin: [ox, oy], clarity: [1, 1] };
    }
    const id = i.path ? i.id ?? fileId(i.path) : i.id;
    const { spec, report } = dungeon.traceImage({ w: img.w, h: img.h, d: img.d }, {
      id, ...(grid && { grid }), ...(i.channel && { channel: i.channel as 'lum' }), ...(typeof i.floor === 'number' && { floor: i.floor }), ...(typeof i.share === 'number' && { share: i.share }), ...(typeof i.min_pitch === 'number' && { minPitch: i.min_pitch }), ...(typeof i.min_room === 'number' && { minRoom: i.min_room }),
    });
    return { ...createDungeon(projectOf(i, ctx), spec, i.force === true, i.path ? { file: i.path } : undefined), report };
  },
  cli: {
    usage: '       artgen dungeon trace <id>|--file draft.json --image map.png [--channel r|g|b|lum] [--floor 170] [--share 0.5] [--pitch px[,py] [--origin x,y]] [--min-pitch 6] [--min-room 2] [--force]   a drawn map measured: grid, floor cells, rooms',
    text: (r, i) => [`${r.file}: grid ${r.report.grid.pitch.map((v: number) => v.toFixed(2)).join('×')} px a cell from ${r.report.grid.origin.map((v: number) => v.toFixed(1)).join(',')} (clarity ${r.report.grid.clarity.join(', ')}); ${r.report.cols}×${r.report.rows} cells, ${r.report.floorCells} floor; ${r.report.rooms} rooms cover ${Math.round(r.report.covered * 100)}% of it, the rest is passage or missed`,
      `  doors, symbols, labels and shapes other than rectangles are left to finish; score it with npm run compare:dungeon -- --source ${i.image} --mine <render>`, next(i, r.dungeon.id)].join('\n'),
    json: r => V({ file: r.file, report: r.report, dungeon: r.dungeon }),
  },
  mcp: { exclude: 'reads an image by path (consumer tooling)' }, python: {},
});

/** One seed of `dungeon layout --seeds`: its score and findings, or why it laid nothing out. */
interface LayoutCandidate { seed: number; score: number | null; findings?: Record<string, number>; left?: number; side?: number; fill?: number; passages?: number; walls?: number; error?: string }

const layout = defineOp({
  name: 'dungeon.layout', module: 'maps', effect: 'write', summary: 'Lay rooms out to a graph inside a footprint and route a passage or a door for every way.',
  description: 'Lay a dungeon out from a graph: its rooms (id, w and h in cells, shape rect|cave|round|octagon|hexagon|poly, turns?, against?, over?, at? a fixed top-left, pad?, draw? room fields for the file, symbols? from its centre, ring?), its ways (a, b, bearing? to keep, hold? to keep it as a rule, wall? the bearing of the wall it leaves a by, doors?: [kind|null, kind|null], style?, via? bends drawn as given between two placed rooms, draw?), the passage width in cells (the lattice), a footprint (a square\'s side in cells or a polygon), origin (where its corner lies in the frame over/at/via/keepOut are given in), keep-out polygons, fill [least, most], passages (the share of ways run as passages), pad (cells kept clear round every room), detour (cells a way may walk past the straight line), lines (rooms on one row or column), partial, seed and tries. The rooms are packed close, touching where a door through the shared wall will do; every way is a connection or a corridor routed on the lattice, round the rooms. Writes a new dungeon file (format 2); the report says the side, the fill, each room\'s place and any way no passage fitted. seeds: lay it out from that many seeds, score each on what check finds (and ways left, held bearings strayed, detours), and write the best (keep: the next best too, as <id>-2, …); sheet: a contact sheet of them.',
  params: {
    id: idParam('the new dungeon\'s id', 'dungeon layout: <id> (or --file)'), path: pathParam('dungeon'),
    graph_file: p.str('the graph, a JSON file', { flag: '--graph', mcp: false }), graph: p.json({ type: 'object' }, 'the graph: {rooms, ways, width?, footprint?, keepOut?, fill?, passages?, detour?, seed?, tries?}', { cli: false }),
    design_file: p.str('a design (artgen schema design), expanded to the graph first', { flag: '--design', mcp: false }), design: p.json({ type: 'object' }, 'a design (uses, bind, joins, rooms, ways, and graph settings), in place of graph', { cli: false }),
    layouts: layoutsParam,
    footprint: p.str('a square\'s side in cells, or a polygon x,y,x,y,… (cells)'), keep_out: p.str('a polygon x,y,… no room or passage may take'),
    fill: p.str('least,most share of the ground the rooms cover (one number: least and most alike)'), passages: p.num('the share of ways run as passages, 0..1'), detour: p.num('cells a way may walk past the straight line between its rooms'),
    seed: p.num('the seed'), tries: p.num('packings tried at each side (default 12)'), width: p.num('the passage width in cells, the lattice (default 2)'), clearance: p.num('0 (default) lets a passage run along a wall, 1 keeps it a lattice cell off'),
    pad: p.num('cells kept clear round every room in the packing (to the lattice): joined rooms stand twice that apart, every way a passage'),
    origin: p.str('x,y: where the footprint\'s top-left lies in the frame over, at, via and keepOut are given in'), partial: p.bool('with no packing that routes every way, write the one that routes most and list the rest'),
    spokes: p.bool('passages from one room keep apart where they can, each its own spoke, rather than joining into one run'),
    nested: p.bool('with --design: lay it out from the bottom up (each layout alone, then each block of its pieces, then the level), growing the gaps where a way between pieces finds no passage'),
    reach: p.num('cells between joined rooms past which the packing pulls them together hard (default 24)'), bounds: p.oneOf(['square', 'hull'], 'the outline in the file: square (default) or hull (round what the packing holds)', { error: 'square or hull' }),
    seeds: p.num('lay it out from this many seeds (the seed and those after it), score each and write the best'), keep: p.num('with seeds: write this many of the best (the rest as <id>-2, -3, …; default 1)'),
    sheet: p.str('with seeds: a contact sheet of the kept ones (.svg or .png)', { mcp: false }),
    force: p.bool('overwrite an existing file (with --file)', { mcp: false }),
  },
  async run(i: Inp, ctx) {
    const P = projectOf(i, ctx), d = (i.design_file ? readJson(i.design_file) : i.design) as dungeon.Design | undefined;
    if (d && (i.graph_file || i.graph)) throw new Error('dungeon layout: --graph and --design both give the rooms: use one');
    const expanded = d ? dungeon.expandDesign(d, layoutLibrary(i, ctx).layouts) : null;
    const g = { ...((expanded ? expanded.graph : i.graph_file ? readJson(i.graph_file) : i.graph) as dungeon.Graph) };
    if (!g.rooms) throw new Error('dungeon layout: a graph is required (--graph file.json, or --design d.json)');
    const nums = (s: string) => s.split(',').map(Number);
    if (typeof i.footprint === 'string') { const v = nums(i.footprint); g.footprint = v.length === 1 ? v[0] : v; }
    if (typeof i.keep_out === 'string') g.keepOut = [...(g.keepOut ?? []), nums(i.keep_out)];
    if (typeof i.fill === 'string') { const v = nums(i.fill); g.fill = [v[0], v[1] ?? v[0]]; }
    if (i.bounds === 'square' || i.bounds === 'hull') g.bounds = i.bounds;
    for (const k of ['passages', 'detour', 'seed', 'tries', 'width', 'clearance', 'pad', 'reach'] as const) if (typeof i[k] === 'number') (g as Record<string, unknown>)[k] = i[k];
    if (typeof i.origin === 'string') { const v = nums(i.origin); g.origin = [v[0], v[1]]; }
    if (i.partial === true) g.partial = true;
    if (i.spokes === true) g.spokes = true;
    g.id = i.path ? i.id ?? fileId(i.path) : i.id;
    const started = Date.now(), seconds = () => Math.round((Date.now() - started) / 100) / 10;
    // nested: the design laid out from the bottom up, with the same settings the flags set on the graph
    if (i.nested === true && !d) throw new Error('dungeon layout: --nested lays out a design (--design d.json)');
    const library = d ? layoutLibrary(i, ctx).layouts : [];
    const dn: dungeon.Design | null = i.nested === true && d ? { ...d, ...Object.fromEntries(Object.entries(g).filter(([k]) => k !== 'rooms' && k !== 'ways' && k !== 'lines' && k !== 'mirrors')) } : null;
    if (typeof i.seeds !== 'number' || i.seeds <= 1) {
      if (i.sheet !== undefined) throw new Error('dungeon layout: --sheet goes with --seeds');
      const run = dn ? (r => ({ spec: r.spec, report: r.report.final, nested: r.report.steps }))(dungeon.layoutNested(dn, library)) : { ...dungeon.layoutGraph(g), nested: undefined };
      const { spec, report } = run;
      return { ...createDungeon(P, spec, i.force === true, i.path ? { file: i.path } : undefined), report: { ...report, seconds: seconds() }, design: expanded?.report, nested: run.nested, sheet: undefined as string | undefined, others: undefined as string[] | undefined, candidates: undefined as LayoutCandidate[] | undefined };
    }
    const { ranked, failed } = dn ? dungeon.nestedCandidates(dn, library, i.seeds) : dungeon.layoutCandidates(g, i.seeds), keep = ranked.slice(0, Math.max(1, Math.floor(typeof i.keep === 'number' ? i.keep : 1)));
    if (!keep.length) throw new Error(`dungeon layout: no seed of ${i.seeds} laid the graph out (${failed[0]?.error ?? 'no packing'})`);
    // the best under the id or file asked for, the next best beside it as <id>-2, -3, …
    const written = keep.map((c, n) => {
      const id = n ? `${g.id ?? 'layout'}-${n + 1}` : g.id ?? 'layout', file = i.path && n ? String(i.path).replace(/(\.json)?$/, `-${n + 1}.json`) : i.path;
      return createDungeon(P, { ...c.spec, id }, i.force === true, file ? { file } : undefined);
    });
    let sheet: string | undefined;
    if (typeof i.sheet === 'string') {
      const svg = dungeon.contactSheetSvg(keep);
      if (i.sheet.endsWith('.png')) { await initNodeMapSvg(); const m = svg.match(/width="(\d+)" height="(\d+)"/)!; writeFileSync(i.sheet, encodePNG(rasterizeSvg(svg, +m[1], +m[2]))); } else writeFileSync(i.sheet, svg);
      sheet = ctx.rel(i.sheet);
    }
    const best = keep[0];
    return {
      ...written[0], report: { ...best.report, seconds: seconds() }, design: expanded?.report, nested: 'nested' in best ? (best as { nested: dungeon.NestedReport }).nested.steps : undefined, sheet, others: written.slice(1).map(w => w.file),
      candidates: [...ranked.map((c): LayoutCandidate => ({ seed: c.seed, score: c.score, findings: c.findings, left: c.report.left.length, side: c.report.side, fill: c.report.fill, passages: c.report.passages, walls: c.report.walls })), ...failed.map((f): LayoutCandidate => ({ seed: f.seed, score: null, error: f.error }))],
    };
  },
  cli: {
    usage: '       artgen dungeon layout <id>|--file out.json --graph g.json [--footprint 40|x,y,…] [--origin x,y] [--keep-out x,y,…] [--fill 0.35,0.55] [--passages 0.35] [--pad n] [--reach n] [--bounds square|hull] [--detour n] [--seed n] [--tries 12] [--width 2] [--clearance 0|1] [--design d.json [--layouts dir] [--nested]] [--partial] [--spokes] [--seeds n [--keep k] [--sheet s.png]] [--force]   rooms packed to a graph in a footprint, every way a door or a routed passage; --seeds scores that many seeds and keeps the best',
    text: (r, i) => [`${r.file}: ${r.dungeon.rooms.length} rooms in a square ${r.report.side} cells across, rooms ${Math.round(r.report.fill * 100)}% of the ground; ${r.report.passages} passages, ${r.report.walls} doors through shared walls (${r.report.seconds} s)`,
      ...(r.design ? [...r.design.grown.map((g: { room: string; from: number[]; to: number[]; ways: number }) => `  ${g.room} grown from ${g.from.join('×')} to ${g.to.join('×')} for its ${g.ways} ways`), ...r.design.warnings.map((w: string) => `  design: ${w}`)] : []),
      ...(r.nested ? r.nested.map((s: dungeon.NestedStep) => `  ${s.kind} ${s.id}: ${s.rooms} rooms in ${s.size.join('×')} cells${s.gap !== undefined ? `, pieces ${s.gap} apart` : ''} (${s.seconds.toFixed(1)} s)${s.left.length ? `; left: ${s.left.join('; ')}` : ''}`) : []),
      ...(r.report.partial ? ['  partial: the packing that routes most, not every way'] : []),
      ...r.report.left.map((w: string) => `  no passage fits the way from ${w}`), ...r.report.detours.map((d: { a: string; b: string; extra: number }) => `  ${d.a} to ${d.b} walks ${d.extra} cells past its detour`),
      ...r.report.held.map((h: { a: string; b: string; off: number }) => `  ${h.a} to ${h.b} strays ${h.off}° from its held bearing`),
      ...(r.candidates ? [`  ${r.candidates.filter((c: { score: number | null }) => c.score !== null).length} of ${r.candidates.length} seeds laid out; by score:`, ...r.candidates.map((c: { seed: number; score: number | null; findings?: Record<string, number>; error?: string }) => `    seed ${c.seed}: ${c.score === null ? `failed (${c.error})` : `${c.score}${Object.keys(c.findings ?? {}).length ? ` (${Object.entries(c.findings!).map(([k, n]) => `${k} ${n}`).join(', ')})` : ''}`}`)] : []),
      ...(r.others?.length ? [`  also written: ${r.others.join(', ')}`] : []), ...(r.sheet ? [`  contact sheet: ${r.sheet}`] : []), next(i, r.dungeon.id)].join('\n'),
    json: r => V({ file: r.file, report: r.report, dungeon: r.dungeon, ...(r.candidates && { candidates: r.candidates, others: r.others, sheet: r.sheet }) }),
  },
  mcp: { content: r => [text({ file: r.file, report: r.report, summary: describeDungeon(r.dungeon) })] }, python: {},
});

export const DUNGEON_OPS_LIST: OpDef[] = [list, symbols, show, create, update, grid, style, gen, edit, roomCmd, block, link, unlink, door, connect, disconnect, ring, fit, label, symbol, check, overlay, render, facts, sync, layout, layoutsList, design, extract, trace];
