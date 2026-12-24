/**
 * The files the map engines read, declared once each as JSON Schema (draft 2020-12) with a line per key (R9 D5): what
 * `artgen schema <kind>` prints, what `--keys` lists, and what docs/DUNGEON.md is written from. A test holds each declaration to
 * its validator: every key the validator reads is declared here (`schema.test.ts`), so a key cannot be added to a file unseen.
 *
 * Positions and sizes are in cells (a map's are map units) unless a key says otherwise. Every entry of a list may carry
 * `origin` (who wrote it; none is a hand entry, see `sync`).
 */
import { DOOR_KINDS, HATCH_STYLES, LABEL_KINDS, ROOM_FILLS, ROOM_SHAPES, ROUTES, SIDES, CORRIDOR_STYLES, CURVES, GEN_LAYOUTS, BLOCK_SHAPES, SPLIT_MODES, ROCK_STYLES, AREA_KINDS, ROOM_EXIT_KINDS, DUNGEON_FORMAT, MAX_SIDE as DUNGEON_MAX, NUMBER_STYLES, DOOR_GLYPHS, PRESET_NAMES, PALETTE_KEYS, WALL_LINES, MIN_WIDTH } from './dungeon/spec.ts';
import { GRAPH_SHAPES, ROOM_DRAW_KEYS, WAY_DRAW_KEYS } from './dungeon/graph.ts';
import { CHECK_IDS } from './dungeon/lint.ts';
import { BUILDING_DRAW_KEYS } from './settlement/graph.ts';
import * as M from './map/spec.ts';
import { HEX_TILE_KINDS } from './map/hextiles.ts';
import * as St from './settlement/spec.ts';

type Schema = Record<string, unknown>;
const num = (description: string, o: Schema = {}): Schema => ({ type: 'number', description, ...o });
const int = (description: string, o: Schema = {}): Schema => ({ type: 'integer', description, ...o });
const str = (description: string, o: Schema = {}): Schema => ({ type: 'string', description, ...o });
const bool = (description: string): Schema => ({ type: 'boolean', description });
const oneOf = (description: string, values: readonly (string | number | boolean | null)[]): Schema => ({ enum: [...values], description });
const arr = (description: string, items: Schema, o: Schema = {}): Schema => ({ type: 'array', description, items, ...o });
const obj = (description: string, properties: Record<string, Schema>, required: string[] = []): Schema => ({ type: 'object', description, properties, ...(required.length && { required }), additionalProperties: false });
const anyOf = (description: string, ...options: Schema[]): Schema => ({ description, anyOf: options });
const point = (description: string): Schema => arr(description, { type: 'number' }, { minItems: 2, maxItems: 2 });
const points = (description: string): Schema => arr(`${description} (x,y pairs)`, { type: 'number' }, { minItems: 6 });
const line = (description: string): Schema => arr(`${description} (x,y pairs)`, { type: 'number' }, { minItems: 4 });
const origin = str('who wrote the entry; a sync replaces its own origin\'s entries and keeps the rest (none: a hand entry)');
const href = str('a link from it in the SVG: http(s)://…, a relative path or #anchor');
const furniture = obj('where the title, scale bar, compass and legend go: over the map, in a band outside it, or in the band only when they would cover something', {
  place: oneOf('over (default), outside or auto', ['over', 'outside', 'auto']), side: oneOf('the band\'s side', ['bottom', 'right']),
}, ['place']);

// ---- dungeon ---------------------------------------------------------------------------------------------------------

const side = oneOf('a wall: n (top), e, s or w', SIDES);
const doorPair = arr('the door at each end, from then to: a kind, or null for an open passage', anyOf('', oneOf('', DOOR_KINDS), { type: 'null' }), { minItems: 2, maxItems: 2 });
const corridorEnd = anyOf('a corridor end: a room, a point, or another corridor',
  obj('a room: from its anchor; through its `side` wall, `offset` cells along it from its top or left edge; or from `port`, a point on its wall', {
    room: str('the room\'s id'), side, offset: num('cells along the side wall from the room\'s top or left edge (goes with side)', { minimum: 0 }),
    port: point('a point on the room\'s wall the corridor leaves from, its door set along the wall (moved onto the outline when off it)'),
  }, ['room']),
  obj('a point: a dead end, or the way off the map', {
    at: point('the point (cells)'),
    exit: obj('where it leads: the corridor fades out over `fade` cells and a boxed note says so', { text: str('the note'), href, fade: num('cells it fades over (default 3)', { minimum: 0, maximum: 20 }) }, ['text']),
  }, ['at']),
  obj('a junction on another corridor\'s centre line, nearest the other end (or `near`)', { corridor: str('the joined corridor\'s id'), near: point('the point on it to meet nearest') }, ['corridor']),
);

export const DUNGEON_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'artgen dungeon file', ...obj(`a dungeon map, format ${DUNGEON_FORMAT}: rooms, the corridors that join them, doors in shared walls, an overlay of labels and symbols. Cells: x right, y down.`, {
    id: str('letters, digits, - and _'), version: int(`the format version (${DUNGEON_FORMAT}; older files are migrated on read)`, { minimum: 1 }),
    cols: int(`columns, 4..${DUNGEON_MAX}`, { minimum: 4, maximum: DUNGEON_MAX }), rows: int(`rows, 4..${DUNGEON_MAX}`, { minimum: 4, maximum: DUNGEON_MAX }), seed: num('the generator seed'), title: str('the title'),
    gen: obj('generator settings (`dungeon gen`)', {
      rooms: num('rooms to generate, 1..80'), minSize: num('the smallest room side, cells'), maxSize: num('the largest room side, cells'), caves: num('the share of cave rooms, 0..1'),
      round: num('the share of round and octagonal rooms, 0..1'), loops: num('extra corridors beyond a tree, 0..1'), doors: num('the share of corridor ends with a door, 0..1'),
      corridorWidth: num('corridor width, cells'), spacing: num('empty cells between rooms'), entrance: bool('a corridor from the first room off the nearest edge'),
      layout: oneOf('scatter (default), dense (rooms side by side) or blocks', GEN_LAYOUTS), density: num('dense: the share of the sheet filled'),
    }),
    grid: obj('the grid: a line every `size` cells, a fainter one at every cell with `sub`, on the floor or everywhere', { show: bool('draw it'), size: num('cells between lines (2 = 10 ft at 5 ft a cell)'), sub: bool('a line at every cell too'), clip: oneOf('floor (default) or all', ['floor', 'all']) }),
    style: obj('how it is drawn', {
      hatch: oneOf('rock hatching: a band along the walls, everywhere, or none', HATCH_STYLES), band: num('cells of the hatched band, 0..6'), wall: num('wall weight, 0.2..4'),
      sharedWalls: anyOf('walls where two floors meet: true (default) between any two units, "rooms" between rooms only (format 1\'s true), false none', { type: 'boolean' }, { const: 'rooms' }),
      rock: oneOf('what lies round the rooms: hatch (rock as hatch says; default), solid (rockColor), none, or water (open water, for a ship or an island)', ROCK_STYLES), rockColor: str('solid rock\'s colour, #rrggbb (default #bdbdbd)'),
      partition: num('the weight of the walls between floors, like wall (default: wall), 0.2..4'),
      palette: obj(`colours, each #rrggbb: ${PALETTE_KEYS.join(', ')}`, {
        rock: str('the solid rock (in place of rockColor)'), floor: str('the floor, and what fills doors and symbols (default #ffffff)'), ink: str('the ink: doors, symbols, labels, and the walls unless wall is set (default #000000)'),
        grid: str('the grid lines (default: the ink, faint)'), wall: str('the walls and partitions (default: the ink)'),
        water: str('flooded rooms and open water (default #bcd6e0, or #2f5566 under light ink)'), open: str('the ground of open rooms (default: the floor, lighter)'),
      }),
      numbers: oneOf('room numbers: a black badge (default) or plain bold numerals on the floor', NUMBER_STYLES),
      doors: oneOf('the door mark: a thin bar across the opening (default) or a square with a jamb each side', DOOR_GLYPHS),
      preset: oneOf('a named look that fills the style and grid settings the file leaves unset (`dungeon style --preset` writes its values)', PRESET_NAMES),
    }),
    scale: obj('the scale', { perCell: num('map units in one cell (5)'), unit: str('the unit (ft)') }),
    numbers: bool('room number badges'), scaleBar: bool('the scale bar'), compass: bool('the compass'), legend: bool('a key of the symbols used, of locked, secret and barred doors, and of open and flooded rooms'), furniture,
    rooms: arr('the rooms', obj('a room', {
      id: str('letters, digits, - and _'), shape: oneOf('the shape', ROOM_SHAPES), x: num('the box\'s left (cells)'), y: num('the box\'s top'), w: num('the box\'s width, at least 1 (a poly\'s is its points\' own, any size above 0)'), h: num('the box\'s height, at least 1 (a poly\'s: as for width)'),
      points: points('a poly\'s outline, cells; x, y, w, h are then its box'), seed: num('a cave\'s outline seed (default: from its id)'), label: str('its name'),
      number: anyOf('its number: a number, a key such as 15a (shown as written, not counted in the numbering), or false to hide it (default: file order)', { type: 'number' }, { type: 'string' }, { const: false }), fill: oneOf('what it is: floor (default), open (under the sky: a terrace, a court, a roofless hall), building, yard or cellar', ROOM_FILLS), flooded: bool('water over its floor (a floor or open room)'),
      href, origin, hand: arr('fields a hand edit changed on an entry of some origin; a sync reports them', { type: 'string' }),
      anchor: point('where its {room} corridors start and its badge sits (default: the centre, or a poly\'s deepest point)'),
      labelAt: anyOf('where its number and name stand: by a wall, at the anchor (c), or [dx, dy] from it; unset, they move off what they would lie on', oneOf('', ['c', 'n', 's', 'w', 'e']), point('')),
      cut: num('an octagon\'s corner cut, a share of its shorter side, exactly (default: 0.3 of it to the half cell)', { exclusiveMinimum: 0, exclusiveMaximum: 0.5 }),
      orient: oneOf('a hexagon: flat (points east and west; default) or pointy', ['flat', 'pointy']),
      edge: oneOf('wavy: a wavy line along its walls (a curtain, drapery, a rubble margin)', ['wavy']),
      edgeSides: arr('the walls edge runs along, by the side each faces (default: all)', side),
      partition: num('the weight of the walls it shares with other rooms, like style.partition (a connection\'s weight wins; the thinner of two rooms), 0.2..4'),
      exits: arr('ways out of the map inside the room', obj('a stair, a shaft or an arrow by a wall or at a point, and its note', { kind: oneOf('the mark', ROOM_EXIT_KINDS), side, at: point('the mark\'s point'), angle: num('degrees, 0 east, clockwise (default: toward its wall; a shaft stands upright)'), text: str('the note under it') }, ['kind'])),
    }, ['id', 'shape', 'x', 'y', 'w', 'h'])),
    corridors: arr('the corridors', obj('a corridor', {
      id: str('a name other corridors can join'), from: corridorEnd, to: corridorEnd, width: num(`width in cells, ${MIN_WIDTH}..6 (default 1; a maze corridor needs 0.5)`), span: num('width in the scale unit, in place of width (10 for a 10 ft passage)'),
      route: oneOf('auto (straight when the rooms line up, else an elbow), hv, vh, straight, around (round the rooms on the grid) or maze (on the lattice of its width, off other corridors)', ROUTES),
      maze: obj('route maze: cells kept off rooms\' walls (0 or 1; default 0 where walls are drawn along corridors), a bend\'s cost, the noise\'s seed', { clearance: oneOf('', [0, 1]), bend: num('', { minimum: 0 }), seed: num('') }),
      via: line('its bends, in order'), curve: oneOf('a smooth curve through the bends', CURVES), style: oneOf('built (default) or natural (rough walls)', CORRIDOR_STYLES), seed: num('a natural passage\'s seed'),
      doors: doorPair,
      midDoors: arr('doors standing in the run itself', obj('a door in the run', { at: anyOf('the distance from the corridor\'s start along its centre line (cells), or a point (the nearest point on the line)', { type: 'number' }, point('')), kind: oneOf('the door kind', DOOR_KINDS) }, ['at', 'kind'])),
      origin,
    }, ['from', 'to'])),
    connections: arr('doors and openings in the walls rooms share', obj('a connection', {
      a: str('a room'), b: str('the room it touches'), at: point('a point on their shared wall (default: the middle of its longest stretch)'), kind: oneOf('a door kind or open', [...DOOR_KINDS, 'open']), width: num('the opening, cells (default 1)'),
      weight: num('the stroke of the wall these rooms share, like style.partition, 0.2..4 (a thin gap or a heavy wall)'), line: oneOf('how that wall is drawn: solid (default), dashed (an illusory wall) or none (the floors run together)', WALL_LINES), origin,
    }, ['a', 'b'])),
    rings: arr('lines over the rock with no floor: a ring of dashes, an illusory wall', obj('a ring', {
      id: str('its id'), shape: oneOf('a circle (at, r) or a poly (points, closed)', ['circle', 'poly']), at: point('a circle\'s centre'), r: num('a circle\'s radius, cells'), points: points('a poly\'s outline'),
      line: oneOf('dashed (default) or solid', ['dashed', 'solid']), width: num('the line\'s width, cells, 0.02..2 (default 0.12)'), dash: arr('[dash, gap] in cells (default [0.5, 0.3])', { type: 'number' }, { minItems: 2, maxItems: 2 }), origin,
    }, ['shape'])),
    blocks: arr('shapes split into rooms that share walls', obj('a block', {
      id: str('its id'), shape: oneOf('the shape', BLOCK_SHAPES), x: num('left'), y: num('top'), w: num('width'), h: num('height'), points: points('a poly\'s outline'),
      split: obj('how it splits', { mode: oneOf('bsp, rows, cols, grid or cuts', SPLIT_MODES), min: num('about the size of each room, cells'), cuts: obj('where to cut', { x: arr('x lines', { type: 'number' }), y: arr('y lines', { type: 'number' }) }), seed: num('the seed') }, ['mode']),
      doors: num('the share of extra connections, 0..1'), origin,
    }, ['id', 'shape', 'x', 'y', 'w', 'h', 'split'])),
    overlay: obj('labels and symbols', {
      labels: arr('labels', obj('a label', { text: str('the text'), x: num('x'), y: num('y'), kind: oneOf('name (bold), note (italic) or area (spaced capitals)', LABEL_KINDS), size: num('a factor on its size'), angle: num('degrees'), href, origin }, ['text', 'x', 'y', 'kind'])),
      symbols: arr('symbols', obj('a symbol', { kind: str('a symbol kind (`artgen dungeon symbols`)'), x: num('x'), y: num('y'), scale: num('a factor on its size'), scaleX: num('a factor on its width, on top of scale (a stair run 0.8 wide: scaleX 0.8, scaleY 4)'), scaleY: num('a factor on its length, on top of scale'), sweep: num('curved-arrow: how far it turns, degrees (default 120; negative: anticlockwise)'), angle: num('degrees, 0 east, clockwise on the page'), origin }, ['kind', 'x', 'y'])),
    }, ['labels', 'symbols']),
    underlay: obj('a terrain map under the rooms', { map: str('the map file\'s path, from this file\'s folder'), origin: point('the map unit at the dungeon\'s top-left'), scale: num('map units in one cell'), theme: oneOf('color or bw', ['color', 'bw']), layers: obj('which of the map\'s layers are drawn: one set false is left out', { terrain: bool(''), rivers: bool(''), roads: bool(''), contours: bool('') }) }, ['map', 'origin', 'scale']),
    walls: arr('enclosing walls with towers and gates', obj('a wall', {
      id: str('its id'), rooms: arr('the rooms it goes round (their hull plus inset)', { type: 'string' }), poly: points('its own line'), thickness: num('cells, at most 4'), inset: num('cells round the rooms (default 1)'),
      towers: obj('towers', { shape: oneOf('round or square', ['round', 'square']), size: num('cells across (default 3)'), at: anyOf('at the corners or at these vertices', { const: 'corners' }, arr('', { type: 'integer' })) }, ['shape']),
      gates: arr('gates', obj('a gate', { at: point('near the wall'), kind: oneOf('gate or postern', ['gate', 'postern']), room: str('the room it opens into'), width: num('cells') }, ['at', 'kind'])), origin,
    })),
    grids: arr('rooms whose grid is turned with them; the rest of the map keeps its square grid', obj('a turned grid', {
      rooms: arr('the rooms it is drawn in, and in the corridors between two of them', { type: 'string' }), angle: num('degrees, clockwise on the page, -180..180'),
      at: point('where two main lines cross (default: the first corner of the first room)'), origin,
    }, ['rooms', 'angle'])),
    hulls: arr('ship hulls the rooms stand inside: solid in the rock\'s colour between the outline and the rooms', obj('a hull', {
      id: str('its id'), rooms: arr('the rooms it goes round (default: all of them)', { type: 'string' }), poly: points('its own line'), bow: oneOf('the way the bow points (default n)', SIDES),
      inset: num('cells clear of the rooms at the beam, half of that at the ends (default 1)'), thickness: num('the line\'s width, cells, at most 4 (default 0.4)'), origin,
    })),
    bounds: points('the ground the level occupies: the rock and grid are drawn inside it and its edge is drawn'),
    areas: arr('rock and voids within the level, which no floor may take', obj('an area', { points: points('its outline'), kind: oneOf('rock or void', AREA_KINDS), label: str('a note at its middle'), origin }, ['points', 'kind'])),
  }, ['id', 'cols', 'rows', 'seed', 'rooms', 'corridors']),
};

/** The ids of `dungeon check`'s findings, with what each means. */
export const DUNGEON_CHECKS: Record<string, string> = { ...CHECK_IDS };

// ---- graph (dungeon layout) ------------------------------------------------------------------------------------------

export const GRAPH_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'artgen dungeon layout graph', ...obj('rooms and the ways between them, laid out by `artgen dungeon layout` in a footprint (cells)', {
    id: str('the dungeon\'s id'), title: str('its title'),
    rooms: arr('the rooms', obj('a room', {
      id: str('its id (letters, digits, ., - and _)'), w: num('width, cells'), h: num('height, cells'), shape: oneOf('the shape (round is drawn as a circle)', GRAPH_SHAPES),
      points: arr('a poly\'s outline, cells from its box\'s centre (x,y pairs)', { type: 'number' }), label: str('its name (default: its id)'), turns: bool('may lie in any quarter turn or mirror of itself'),
      hall: bool('shows its name alone: its label is shorter'), against: obj('set against another room: its centre dx, dy cells from that room\'s', { room: str(''), dx: num(''), dy: num('') }, ['room', 'dx', 'dy']),
      over: obj('must stand over this box (cells, the graph\'s frame: see origin)', { x: num(''), y: num(''), w: num(''), h: num('') }, ['x', 'y', 'w', 'h']),
      at: obj('stands exactly here: its box\'s top-left (cells, the graph\'s frame, on the lattice); not moved by the packing', { x: num(''), y: num('') }, ['x', 'y']),
      pad: num('cells kept clear round it in the packing, in place of the graph\'s pad'),
      draw: obj('room fields written into the file as given (see the dungeon file\'s rooms)', Object.fromEntries(ROOM_DRAW_KEYS.map(k => [k, { description: `the room's ${k}` }]))),
      symbols: arr('symbols in the room', obj('a symbol, from the room\'s centre', { kind: str('a symbol kind'), dx: num('cells east of the centre'), dy: num('cells south of the centre'), scale: num(''), scaleX: num(''), scaleY: num(''), angle: num('degrees'), sweep: num('curved-arrow: degrees') }, ['kind'])),
      ring: obj('a ring round the room, centred on it', { pad: num('cells out from its box\'s longer half-side (default 1)'), line: oneOf('dashed (default) or solid', ['solid', 'dashed']), width: num('cells'), dash: arr('[on, off] cells', { type: 'number' }, { minItems: 2, maxItems: 2 }) }),
    }, ['id', 'w', 'h'])),
    ways: arr('the ways', obj('a way', {
      a: str('a room'), b: str('another room'), bearing: num('degrees clockwise from north: b lies this way from a'), wall: num('degrees clockwise from north: the wall a\'s door stands on'), wallB: num('degrees clockwise from north: the wall b\'s door stands on'),
      doors: doorPair, style: oneOf('built (default) or natural', CORRIDOR_STYLES), label: str('a note'),
      run: oneOf('passage: always a corridor; wall: a door through a shared wall where the packing can (unset: as passages says)', ['passage', 'wall']),
      hold: bool('keep the bearing as a rule: weighed ten times as hard, and a packing that strays past 45° ranks below one that keeps it'),
      ports: arr('with via: where it leaves a and enters b, on their walls ([ax, ay, bx, by] cells)', { type: 'number' }, { minItems: 4, maxItems: 4 }),
      via: arr('the passage\'s bends (x,y cells, the graph\'s frame), drawn as given: both rooms stand at a place', { type: 'number' }),
      draw: obj('corridor or connection fields written into the file as given', Object.fromEntries(WAY_DRAW_KEYS.map(k => [k, { description: `the passage's or the opening's ${k}` }]))),
    }, ['a', 'b'])),
    width: num('the passage width in cells, the lattice (default 2)'), scale: obj('the scale', { perCell: num(''), unit: str('') }),
    footprint: anyOf('a square\'s side in cells, or a polygon (x,y cells); unset, the least square `fill` allows', { type: 'number' }, arr('', { type: 'number' })),
    keepOut: arr('polygons no room or passage may take', arr('', { type: 'number' })), fill: arr('[least, most] share of the ground the rooms cover (default [0.35, 0.55])', { type: 'number' }, { minItems: 2, maxItems: 2 }),
    passages: num('the share of ways run as passages (default 0.35)'), detour: num('cells a way may walk past the straight line between its rooms'),
    seed: num('the seed (default 1)'), tries: int('packings tried at each side (default 12)'), margin: num('cells round the footprint in the file (default 2)'), clearance: oneOf('0 (default) or 1: cells a passage keeps off walls', [0, 1]),
    pad: num('cells kept clear round every room in the packing, to the lattice: joined rooms stand twice that apart'),
    origin: arr('[x, y]: where the footprint\'s top-left lies in the frame over, at, via and keepOut are given in (default [0, 0]; with no footprint, round the pinned rooms)', { type: 'number' }, { minItems: 2, maxItems: 2 }),
    mirrors: arr('rooms that mirror each other about a third', obj('a mirror pair', { a: str('a room'), b: str('its mirror'), about: str('the room they mirror about'), along: oneOf('ew: across the east-west line through its centre (one x); ns: across the north-south line (one y)', ['ew', 'ns']) }, ['a', 'b', 'about', 'along'])),
    lines: arr('rooms whose centres stand on one line', obj('a line', { rooms: arr('the rooms', { type: 'string' }), along: oneOf('ew: one y; ns: one x', ['ew', 'ns']) }, ['rooms', 'along'])),
    partial: bool('with no packing that routes every way, write the one that routes most and list the rest in the report'),
    reach: num('cells between joined rooms past which the packing pulls them together hard (default 24); the most a gap should be'),
    bounds: oneOf('the outline in the file: square (the footprint, default) or hull (round what the packing holds, a cell out)', ['square', 'hull']),
    crossings: bool('let a passage cross another as a crossroads where it finds no other way'),
    routeFirst: arr('ways the router takes before the rest, in this order: [a, b] pairs', arr('', { type: 'string' }, { minItems: 2, maxItems: 2 })),
    spokes: bool('passages from one room keep apart where they can, each its own spoke, rather than joining into one run'),
    style: { type: 'object', description: 'style settings for the file, over the layout\'s own (see the dungeon file\'s style)' },
    legend: bool('draw a legend of the symbols'),
  }, ['rooms', 'ways']),
};

// ---- layouts and designs (dungeon design) ---------------------------------------------------------------------------

const bearing = anyOf('a compass point (n ne e se s sw w nw) or degrees clockwise from north', oneOf('', ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']), { type: 'number' });
const layoutSize = anyOf('cells, [least, most] (its middle is taken), or a parameter: $name, $name*k, $name*k+c', { type: 'number' }, arr('', { type: 'number' }, { minItems: 2, maxItems: 2 }), { type: 'string' });
const pick = anyOf('first, last, each (default) or the n-th (1-based)', oneOf('', ['first', 'last', 'each']), { type: 'integer' });
export const LAYOUT_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'artgen dungeon layout (a design pattern)', ...obj('a design pattern: parts with roles, ties, sockets and constraints (cells)', {
    id: str('its id (letters, digits, - and _)'), name: str('what it is'), tags: arr('words to find it by', { type: 'string' }),
    source: obj('where it came from: topology and proportions, not the drawing', { kind: oneOf('written by hand or abstracted from a drawn map', ['written', 'drawn']), origin: str('the map or file'), note: str('') }, ['kind']),
    params: { type: 'object', description: 'parameters by name: {default, min?, max?, note?}', additionalProperties: obj('a parameter', { default: num('its value unless a use sets one'), min: num(''), max: num(''), note: str('') }, ['default']) },
    parts: arr('the parts', obj('a part: a role and its rooms', {
      role: str('its role (letters, digits, - and _)'), shape: oneOf('a graph shape, or hall (a rect that shows its name alone)', ['hall', ...GRAPH_SHAPES]), w: layoutSize, h: layoutSize,
      points: arr('a poly\'s outline, cells from its box\'s centre', { type: 'number' }), count: anyOf('rooms in it (default 1, or as many as a design binds)', { type: 'integer' }, { type: 'string' }),
      at: obj('where its rooms stand against another part', { part: str('the part'), side: bearing, touch: bool('set against it exactly (one room each)'), hold: bool('keep the bearing as a rule') }, ['part', 'side']),
      place: obj('rigid layouts: its box\'s top-left in the layout\'s frame', { x: num(''), y: num('') }, ['x', 'y']), turns: bool('may turn'), grow: bool('false: not grown when its walls are short for its ways'), focal: bool('the room the level is about'),
      draw: { type: 'object', description: 'room fields for the file (see the graph\'s rooms[].draw)' }, symbols: { type: 'array', description: 'symbols from the room\'s centre (see the graph\'s rooms[].symbols)' }, ring: { type: 'object', description: 'a ring round the room (see the graph\'s rooms[].ring)' },
    }, ['role', 'w', 'h'])),
    ties: arr('how the parts are joined', obj('a tie', {
      a: str('a part'), b: str('a part (the same: a chain of its rooms)'), kind: oneOf('passage, or door (through a shared wall); unset: as the graph\'s passages share', ['passage', 'door']), ofA: pick, ofB: pick,
      side: bearing, sides: arr('a chain\'s bearing step by step', bearing), loop: bool('close the chain'), doors: doorPair, style: oneOf('built (default) or natural', CORRIDOR_STYLES), hold: bool('keep its bearing as a rule'),
    }, ['a', 'b'])),
    sockets: arr('where it joins something else', obj('a socket', { name: str('its name'), part: str('the part'), of: pick, bearing: bearing, width: num('cells (default the graph\'s width)'), hold: bool('keep the join\'s bearing as a rule (default true)') }, ['name', 'part', 'bearing'])),
    constraints: arr('what keeps its shape', anyOf('a line or a mirror', obj('rooms on one line', { line: arr('parts', { type: 'string' }), along: oneOf('ew: one y; ns: one x', ['ew', 'ns']) }, ['line', 'along']), obj('a mirror', { mirror: arr('two parts of one size', { type: 'string' }, { minItems: 2, maxItems: 2 }), about: str('a part of one room'), along: oneOf('ew or ns', ['ew', 'ns']) }, ['mirror', 'about', 'along']))),
    rigid: bool('its parts are placed exactly and move as one block'), hold: bool('keep every at bearing as a rule'),
  }, ['id', 'parts']),
};
const { $schema: _g, title: _t, ...graphBody } = GRAPH_SCHEMA as Schema & { properties: Record<string, Schema> };
void _g; void _t;
export const DESIGN_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'artgen dungeon design', ...obj('a design: graph settings, the layouts it uses, its own rooms and ways, and joins between sockets and rooms', {
    ...Object.fromEntries(Object.entries((graphBody as { properties: Record<string, Schema> }).properties).filter(([k]) => k !== 'rooms' && k !== 'ways')),
    rooms: { ...(graphBody as { properties: Record<string, Schema> }).properties.rooms, description: 'rooms of its own (a graph\'s rooms)' },
    ways: { ...(graphBody as { properties: Record<string, Schema> }).properties.ways, description: 'ways of its own (a graph\'s ways)' },
    uses: arr('the layouts it uses', obj('a use', { id: str('its id (letters, digits, - and _)'), layout: str('a layout id'), params: { type: 'object', description: 'parameter values', additionalProperties: { type: 'number' } } }, ['id', 'layout'])),
    bind: arr('the rooms a use\'s role holds', obj('a binding', { use: str('a use'), role: str('a role of its layout'), rooms: arr('room ids, or rooms with what they set (a graph room\'s keys)', anyOf('', { type: 'string' }, { type: 'object' })) }, ['use', 'role', 'rooms'])),
    joins: arr('ways between sockets (use.socket) and rooms', obj('a join', { from: str('use.socket or a room'), to: str('use.socket or a room'), kind: oneOf('passage or door', ['passage', 'door']), doors: doorPair, style: oneOf('built (default) or natural', CORRIDOR_STYLES), hold: bool('keep its bearing as a rule (default: as the sockets say)') }, ['from', 'to'])),
    layouts: arr('layouts of its own, over the library\'s', { type: 'object', description: 'a layout (artgen schema layout)' }),
    blocks: arr('thematic blocks, for dungeon layout --nested: each laid out from its uses and rooms (and blocks within it), then the level from its blocks', obj('a block', { id: str('its id'), uses: arr('the uses in it', { type: 'string' }), rooms: arr('rooms of its own in it', { type: 'string' }), blocks: { type: 'array', description: 'blocks within it (the same keys)' } }, ['id'])),
  }, ['uses']),
};

// ---- terrain map -----------------------------------------------------------------------------------------------------

const shape = anyOf('where it applies', obj('a disc', { circle: arr('[x, y, r]', { type: 'number' }, { minItems: 3, maxItems: 3 }) }, ['circle']), obj('a polygon', { poly: points('') }, ['poly']), obj('a brush stroke', { stroke: line(''), width: num('') }, ['stroke', 'width']));
export const MAP_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'artgen terrain map file', ...obj(`a terrain map, format ${M.MAP_FORMAT}: generator settings, edits and an overlay. Map units: one grid cell.`, {
    id: str('its id'), version: int('the format version', { minimum: 1 }), preset: oneOf('regional (a hex crawl) or local (a battle map)', M.PRESETS), cols: int(`columns, 4..${M.MAX_SIDE}`), rows: int(`rows, 4..${M.MAX_SIDE}`), seed: num('the seed'), title: str('the title'),
    gen: obj('generator settings', {
      land: oneOf('mixed, island or inland', M.LAND_MODES), sea: num('the share under water, 0..0.9'), moisture: num('dry (0) to wet (1)'), roughness: num('smooth (0) to rugged (1)'), relief: num('flat (0) to peaked (1)'),
      rivers: num('generated rivers'), simplify: num('merges small patches (0 keeps all)'), feature: num('a hill\'s or valley\'s size, map units'),
    }),
    topo: obj('contours', { maxElevation: num('the highest ground, topo units'), interval: num('between contours'), majorEvery: num('every nth contour is major'), unit: str('the height unit'), labels: bool('label the major contours') }),
    grid: obj('the grid', { type: oneOf('hex, square or none', M.GRID_TYPES), size: num('map units a cell'), coords: bool('cell names') }),
    scale: obj('the scale', { perCell: num('scale units a map unit'), unit: str('mi, ft, …') }),
    hexes: obj('draw it as hex icons, each hex the icon its ground fits closest (on a hex grid)', { on: bool('hex icons (true) or smooth terrain (false)'), set: { type: 'object', description: 'icons set by hand: hex coordinates (0304) to an icon (`artgen map hexes --icons`)', additionalProperties: { enum: HEX_TILE_KINDS } } }, ['on']),
    legend: bool('a key'), scaleBar: bool('a scale bar'), compass: bool('a compass'),
    edits: arr('edits, in order', anyOf('an edit',
      obj('paint terrain', { op: { const: 'paint' }, terrain: oneOf('', M.TERRAINS), shape, origin }, ['op', 'terrain', 'shape']),
      obj('raise or lower the ground', { op: { const: 'elevate' }, amount: num('-1..1 of the height range'), shape, origin }, ['op', 'amount', 'shape']),
      obj('a river', { op: { const: 'river' }, points: line(''), width: num('at its last point, map units'), delta: bool('a delta where it ends in water (default true)'), origin }, ['op', 'points']),
      obj('a road', { op: { const: 'road' }, points: line(''), origin }, ['op', 'points']))),
    require: arr('what the ground must be (`map check` measures each)', anyOf('a requirement',
      obj('a share of terrain', { id: str(''), kind: { const: 'terrain' }, area: shape, terrain: oneOf('', M.TERRAINS), share: num('0..1'), blend: num(''), origin }, ['id', 'kind', 'area', 'terrain', 'share']),
      obj('heights', { id: str(''), kind: { const: 'height' }, area: shape, low: num(''), high: num(''), share: num(''), blend: num(''), origin }, ['id', 'kind', 'area', 'low', 'high']),
      obj('a stream or a road', { id: str(''), kind: { const: 'path' }, path: oneOf('', ['stream', 'road']), points: line(''), tolerance: num(''), width: num(''), delta: bool(''), blend: num(''), origin }, ['id', 'kind', 'path', 'points']),
      obj('no generated river', { id: str(''), kind: { const: 'clear' }, area: shape, blend: num(''), origin }, ['id', 'kind', 'area']))),
    overlay: obj('labels and symbols', {
      labels: arr('labels', obj('a label', { text: str(''), x: num(''), y: num(''), kind: oneOf('', M.LABEL_KINDS), size: num(''), angle: num(''), origin }, ['text', 'x', 'y', 'kind'])),
      symbols: arr('symbols', obj('a symbol', { kind: str('`artgen map symbols`'), x: num(''), y: num(''), scale: num(''), angle: num(''), origin }, ['kind', 'x', 'y'])),
    }, ['labels', 'symbols']),
  }, ['id', 'cols', 'rows', 'seed']),
};

// ---- settlement ------------------------------------------------------------------------------------------------------

const fixture = obj('furniture or a site prop', { kind: str('`artgen settlement fixtures`'), x: num('centre x'), y: num('centre y'), w: num('width (default: the kind\'s)'), h: num('height'), angle: num('degrees'), label: str(''), origin }, ['kind', 'x', 'y']);
const floor = obj('one storey', {
  level: int('0 ground, 1 up, -1 cellar'), name: str(''), rooms: (DUNGEON_SCHEMA.properties as Record<string, Schema>).rooms, connections: (DUNGEON_SCHEMA.properties as Record<string, Schema>).connections,
  doors: arr('doors in the outer wall', obj('a door', { at: point(''), kind: oneOf('', [...DOOR_KINDS, 'open']), width: num('') }, ['at'])),
  windows: arr('windows', obj('a window', { at: point(''), width: num('') }, ['at'])), fixtures: arr('furniture', fixture), origin,
}, ['level', 'rooms']);
export const SETTLEMENT_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'artgen settlement file', ...obj(`a settlement, format ${St.SETTLEMENT_FORMAT}: roads, water, walls, buildings with their floors, areas, trees and props. Cells: x right, y down.`, {
    id: str('its id'), version: int('the format version', { minimum: 1 }), kind: oneOf('', St.SETTLEMENT_KINDS), cols: int(`columns, 4..${St.MAX_SIDE}`), rows: int(`rows, 4..${St.MAX_SIDE}`), seed: num(''), title: str(''), ground: oneOf('', St.GROUNDS),
    gen: obj('generator settings', { buildings: num(''), density: num('0..1'), streets: oneOf('', St.STREET_PLANS), wall: oneOf('', St.GEN_WALLS), water: oneOf('', St.GEN_WATERS), trees: num('0..1'), fields: num('0..1'), market: bool(''), castle: bool(''), interiors: bool('') }),
    grid: obj('the grid', { show: bool(''), size: num('cells between lines'), sub: bool('') }), scale: obj('the scale', { perCell: num(''), unit: str('') }), interior: obj('the plans\' cell', { perCell: num('') }),
    numbers: bool(''), scaleBar: bool(''), compass: bool(''), legend: bool(''), furniture,
    roads: arr('roads', obj('a road', { id: str(''), kind: oneOf('', St.ROAD_KINDS), points: line(''), width: num('cells'), curve: oneOf('', St.CURVES), label: str(''), origin }, ['kind', 'points'])),
    water: arr('water', obj('a water line or area', { id: str(''), kind: oneOf('', St.WATER_KINDS), points: line(''), width: num(''), origin }, ['kind', 'points'])),
    walls: arr('walls', obj('a wall', {
      id: str(''), kind: oneOf('', St.WALL_KINDS), points: line(''), closed: bool(''), thickness: num(''),
      towers: obj('towers', { shape: oneOf('', St.TOWER_SHAPES), size: num(''), at: anyOf('', { const: 'corners' }, arr('', { type: 'integer' })), every: num('') }, ['shape']),
      gates: arr('gates', obj('a gate', { at: point(''), kind: oneOf('', St.GATE_KINDS), width: num(''), drawbridge: bool(''), label: str('') }, ['at', 'kind'])), origin,
    }, ['kind', 'points'])),
    buildings: arr('buildings', obj('a building', {
      id: str(''), kind: oneOf('', St.BUILDING_KINDS), shape: oneOf('', St.BUILDING_SHAPES), x: num(''), y: num(''), w: num(''), h: num(''), points: points(''), wing: point('an L\'s or T\'s wing, cells'),
      angle: num('degrees about the box\'s centre'), roof: oneOf('', St.ROOFS), stories: num(''), label: str(''), number: anyOf('', { type: 'number' }, { const: false }), href, floors: arr('its floors', floor), origin,
    }, ['id', 'kind', 'shape', 'x', 'y', 'w', 'h'])),
    areas: arr('areas', obj('an area', { id: str(''), kind: oneOf('', St.AREA_KINDS), points: points(''), label: str(''), origin }, ['kind', 'points'])),
    trees: arr('trees and rocks', obj('a tree', { kind: oneOf('', St.TREE_KINDS), x: num(''), y: num(''), size: num(''), origin }, ['kind', 'x', 'y'])),
    props: arr('site props', fixture),
    underlay: obj('a terrain map under it', { map: str(''), origin: point(''), scale: num(''), theme: oneOf('', ['color', 'bw']), layers: obj('which of the map\'s layers are drawn: one set false is left out', { terrain: bool(''), rivers: bool(''), roads: bool(''), contours: bool('') }) }, ['map', 'origin', 'scale']),
    overlay: obj('labels and symbols', {
      labels: arr('labels', obj('a label', { text: str(''), x: num(''), y: num(''), kind: oneOf('', St.LABEL_KINDS), size: num(''), angle: num(''), href, origin }, ['text', 'x', 'y', 'kind'])),
      symbols: arr('symbols', obj('a symbol', { kind: str(''), x: num(''), y: num(''), scale: num(''), angle: num(''), origin }, ['kind', 'x', 'y'])),
    }, ['labels', 'symbols']),
  }, ['id', 'cols', 'rows', 'seed']),
};

// ---- settlement graph (settlement layout) ----------------------------------------------------------------------------

const streetEnd = (what: string) => anyOf(`where it ${what}: a gate, on another street (a junction), or at a building's front`,
  obj('a gate', { gate: str('the gate\'s id') }, ['gate']), obj('a junction', { street: str('the street\'s id') }, ['street']), obj('a building', { building: str('the building\'s id') }, ['building']));

const graphBuildings = arr('the buildings, and open areas', obj('a building', {
  id: str('its id (letters, digits, ., - and _)'), w: num('cells along its front (the side that faces a street)'), h: num('cells back from its front'),
  kind: oneOf('a building kind, or an area kind drawn as open ground (default house)', [...St.BUILDING_KINDS, ...St.AREA_KINDS]), shape: oneOf('the footprint (default rect)', St.BUILDING_SHAPES),
  label: str('its label (default its id)'), turns: bool('may stand with its long side to the street (free: a quarter turn); the solver picks'),
  at: obj('stands exactly here: its box\'s top-left (cells, the graph\'s frame); not moved', { x: num(''), y: num('') }, ['x', 'y']), angle: num('with at: degrees clockwise'),
  outside: bool('stands beyond the wall, by at least its gap'), gap: num('its own target gap to its nearest neighbour (cells), in place of spacing.gap'),
  draw: obj('building fields written into the file as given', Object.fromEntries(BUILDING_DRAW_KEYS.map(k => [k, { description: `the building's ${k}` }]))),
}, ['id', 'w', 'h']));
const graphStreets = arr('the streets', obj('a street', {
  id: str('its id (default s1, s2, …)'), kind: oneOf('the road kind (default street)', St.ROAD_KINDS), width: num('cells (default: the kind\'s width)'),
  past: arr('the buildings it runs past, in order from its start: an id, or {id, side}; a building lines the first street that names it, and a later one runs past its front', anyOf('', { type: 'string' }, obj('a building and its side', { id: str('the building'), side: oneOf('left or right, walking from its start (default: alternating)', ['left', 'right']) }, ['id']))),
  from: streetEnd('starts'), to: streetEnd('ends'), label: str('its name, drawn along it'),
  crosses: arr('streets it may cross: a crossing with one of these is a junction, not a fault (either street naming the other is enough)', { type: 'string' }),
  fill: obj('line it with unkeyed buildings of one kind round what is placed: lots at a share of its frontage, facing it at the setback; a lot too close to a building or across a street is left empty', {
    kind: oneOf('the building kind (default house)', St.BUILDING_KINDS), share: num('the share of its frontage built on, above 0 and at most 1'),
    w: num('cells along a lot\'s front (default: the kind\'s middle size)'), h: num('cells deep (default: the kind\'s middle size)'),
    side: oneOf('which sides, walking from its start (default both)', ['left', 'right', 'both']),
  }, ['share']),
}, ['past']));
const graphGates = arr('gates in the wall', obj('a gate', {
  id: str('its id'), kind: oneOf('the gate kind (default gate)', St.GATE_KINDS), bearing: num('degrees clockwise from north: the side of the settlement it stands on'), label: str('a note by it'),
  road: anyOf('the road out of it to the sheet\'s edge (default a highway); false for none', obj('a road', { kind: oneOf('', St.ROAD_KINDS), label: str('') }), { type: 'boolean' }),
}, ['id', 'bearing']));
const graphTies = arr('targets between two buildings', obj('a tie', { a: str('a building'), b: str('another'), distance: num('cells between their centres'), bearing: num('degrees clockwise from north: b lies this way from a'), hold: bool('weigh it ten times as hard') }, ['a', 'b']));
const graphWall = anyOf('the wall round the buildings (not those outside); default a stone wall when there are gates; false for none', obj('a wall', {
  kind: oneOf('the wall kind (default stone)', St.WALL_KINDS), gap: num('cells between it and the nearest building (default 3)'),
  towers: obj('towers', { shape: oneOf('', St.TOWER_SHAPES), size: num(''), at: anyOf('', { const: 'corners' }, arr('', { type: 'number' })), every: num('') }, ['shape']),
  shape: oneOf('hull (default: round the buildings) or box', ['hull', 'box']),
}), { type: 'boolean' });

export const SETTLEMENT_GRAPH_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'artgen settlement graph', ...obj('buildings, the streets they line, the distances and bearings between them, gates and a wall, laid out by `artgen settlement layout` (cells)', {
    id: str('the settlement\'s id'), title: str('its title'), kind: oneOf('the settlement kind (default village)', St.SETTLEMENT_KINDS), ground: oneOf('the ground (default grass)', St.GROUNDS),
    scale: obj('the scale (default 5 ft a cell)', { perCell: num(''), unit: str('') }),
    buildings: graphBuildings,
    streets: graphStreets,
    gates: graphGates,
    ties: graphTies,
    wall: graphWall,
    sees: arr('places that must see one another: no building may stand between their middles (a wall is not counted)', obj('an open sight', { from: str('a building, an open area or a gate'), to: str('another') }, ['from', 'to'])),
    water: arr('water in the graph\'s frame, as the settlement file\'s own: buildings and walls keep out of it, and a street that crosses it gets a bridge', obj('a water', { id: str('its id'), kind: oneOf('a line (river, stream, canal, moat) or an area (pond, lake, sea)', St.WATER_KINDS), points: arr('x,y cells: its course, or its shore', { type: 'number' }), width: num('a line\'s width in cells (default: the kind\'s)') }, ['kind', 'points'])),
    settlements: arr('several settlements on the sheet, each in its own wall and clear of the others (ids are unique over the whole graph); the graph\'s own buildings, streets, ties and sees are then what lies between them', obj('a settlement', {
      id: str('its id (letters, digits, - and _)'), at: obj('where its middle should lie (cells, the graph\'s frame); default: dry ground the solver finds', { x: num(''), y: num('') }, ['x', 'y']),
      buildings: graphBuildings, streets: graphStreets, gates: graphGates, ties: graphTies, wall: graphWall,
    }, ['id', 'buildings'])),
    spacing: obj('the space between buildings (cells)', { gap: num('the target between a building and its nearest neighbour (default 2)'), least: num('closer is a fault (default 1)'), setback: num('from a street\'s edge to the buildings that line it (default 1)') }),
    bend: num('the most degrees a street turns at one building (default 25)'),
    footprint: anyOf('a square\'s side in cells, or a polygon (x,y cells, the graph\'s frame) the buildings, streets and walls stay on', { type: 'number' }, arr('', { type: 'number' })),
    margin: num('cells of sheet round what is drawn (default 6)'), seed: num('the seed (default 1)'), tries: int('layouts tried from the seed on (default 4); the lowest energy is kept'), steps: int('annealing steps a try (default: by size)'),
  }),
};

export const SCHEMAS = { dungeon: DUNGEON_SCHEMA, map: MAP_SCHEMA, settlement: SETTLEMENT_SCHEMA, graph: GRAPH_SCHEMA, layout: LAYOUT_SCHEMA, design: DESIGN_SCHEMA, 'settlement-graph': SETTLEMENT_GRAPH_SCHEMA } as const;
export type SchemaKind = keyof typeof SCHEMAS;

/** Every key path a schema declares (`rooms[].exits[].kind`), with its line, in the order declared. */
export function schemaKeys(s: Schema, at = ''): [string, string][] {
  const out: [string, string][] = [];
  const walk = (node: Schema, path: string) => {
    if (path && typeof node.description === 'string' && node.description) out.push([path, node.description]);
    const props = node.properties as Record<string, Schema> | undefined;
    if (props) for (const [k, v] of Object.entries(props)) walk(v, path ? `${path}.${k}` : k);
    if (node.items && typeof node.items === 'object') walk({ ...(node.items as Schema), description: '' }, `${path}[]`);
    for (const alt of [...((node.anyOf as Schema[]) ?? []), ...((node.oneOf as Schema[]) ?? [])]) walk({ ...alt, description: '' }, path);
  };
  walk(s, at);
  const seen = new Set<string>();
  return out.filter(([p]) => (seen.has(p) ? false : (seen.add(p), true)));
}

/** Whether a key path (`rooms[].shape`, array indexes as `[]`) is declared by a schema. */
export function declares(s: Schema, path: string): boolean {
  const parts = path.split('.').flatMap(p => p.split(/(?=\[\])/));
  const step = (nodes: Schema[], part: string): Schema[] => nodes.flatMap(n => {
    const alts = [n, ...((n.anyOf as Schema[]) ?? []), ...((n.oneOf as Schema[]) ?? [])];
    // a map (`additionalProperties` a schema) declares any key, each as that schema
    return alts.flatMap(a => (part === '[]' ? (a.items ? [a.items as Schema] : []) : a.properties && (a.properties as Record<string, Schema>)[part] ? [(a.properties as Record<string, Schema>)[part]]
      : a.additionalProperties && typeof a.additionalProperties === 'object' ? [a.additionalProperties as Schema] : []));
  });
  let nodes = [s];
  for (const p of parts) { nodes = step(nodes, p); if (!nodes.length) return false; }
  return true;
}
