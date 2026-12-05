/**
 * The recipe bundle's format (docs/GENERATE.md §5.2, A2): the JSON Schema of `recipes.json`, which `artgen export --recipes`
 * writes and `artgen schema recipes` prints, and a small validator for the part of JSON Schema it uses. Pure data, so the
 * maps-only bundle (which holds `artgen schema`) may carry it.
 *
 * Adding an optional field keeps `format: 1`; removing or changing one needs `format: 2` (the engine contract, handoff D2).
 */

type Schema = Record<string, unknown>;

/** The bundle format `artgen export --recipes` writes. */
export const RECIPE_BUNDLE_FORMAT = 1;

const num = (description: string, o: Schema = {}): Schema => ({ type: 'number', description, ...o });
const int = (description: string, o: Schema = {}): Schema => ({ type: 'integer', description, ...o });
const str = (description: string, o: Schema = {}): Schema => ({ type: 'string', description, ...o });
const arr = (description: string, items: Schema, o: Schema = {}): Schema => ({ type: 'array', description, items, ...o });
const obj = (description: string, properties: Record<string, Schema>, required: string[] = [], o: Schema = {}): Schema => ({ type: 'object', description, properties, ...(required.length && { required }), additionalProperties: false, ...o });
const map = (description: string, values: Schema): Schema => ({ type: 'object', description, additionalProperties: values });
const hex16 = (description: string): Schema => str(description, { pattern: '^[0-9a-f]{16}$' });
const bounds = arr('min x, y, z, then max x, y, z, in metres in glTF\'s frame (y up)', { type: 'number' }, { minItems: 6, maxItems: 6 });
const clips = map('a clip per state of the brief: its length in seconds and whether it loops', obj('a clip', {
  duration: num('seconds', { minimum: 0 }), loop: { type: 'boolean', description: 'whether it loops' },
  speed: num('locomotion clips (A5): the ground speed, metres a second, at which the feet do not slide at 1×', { minimum: 0 }),
  events: map('named moments (A5: hit, footL, footR, foot0…, fire, open), seconds from the clip\'s start', num('seconds', { minimum: 0 })),
}, ['duration', 'loop']));

const paramSpec: Schema = {
  description: 'a declared parameter (artgen-scene t2/params): a range, a toggle, a choice or a ramp swap',
  anyOf: [
    obj('a number from min to max', { type: { const: 'range', description: '' }, min: num('the least value'), max: num('the greatest value'), step: num('values are min plus a whole number of steps'), default: num('variant 0\'s value (default the middle)') }, ['type', 'min', 'max']),
    obj('true or false', { type: { const: 'toggle', description: '' }, default: { type: 'boolean', description: 'variant 0\'s value (default false)' }, p: num('the chance of true when sampled (default 0.5)', { minimum: 0, maximum: 1 }) }, ['type']),
    obj('one of a list', { type: { const: 'choice', description: '' }, options: arr('the values', {}, { minItems: 1 }), default: { description: 'variant 0\'s value (default the first option)' } }, ['type', 'options']),
    obj('a ramp name from a list: a palette swap', { type: { const: 'swap', description: '' }, options: arr('ramp names', { type: 'string' }, { minItems: 1 }), default: str('variant 0\'s ramp (default the first)') }, ['type', 'options']),
  ],
};

const v3 = (d: string) => arr(d, { type: 'number' }, { minItems: 3, maxItems: 3 });
const part = obj('a joint, in glTF\'s frame', {
  name: str('the joint\'s node name'), parent: { anyOf: [str('the parent joint'), { type: 'null' }], description: 'the parent joint, null for the root' },
  kind: { enum: ['fixed', 'yaw', 'pitch', 'roll', 'spin', 'hinge', 'slide'], description: 'how the game may move it' },
  axis: v3('the axis a positive value turns about (right-handed) or slides along'),
  limits: { anyOf: [arr('degrees (metres for slide)', { type: 'number' }, { minItems: 2, maxItems: 2 }), { type: 'null' }], description: 'null when unlimited' },
  radius: { anyOf: [num('a wheel\'s radius in metres'), { type: 'null' }], description: 'spin joints only' },
  pivot: v3('metres from the model\'s (or the piece\'s) origin'),
}, ['name', 'parent', 'kind', 'axis', 'limits', 'radius', 'pivot']);
const kit = obj('a kit\'s dimensions and pieces (A4d), so a level builder can plan a level without generating', {
  cell: num('metres a grid cell', { minimum: 0 }), height: num('a wall\'s height, metres', { minimum: 0 }),
  wall: num('a wall\'s thickness, metres', { minimum: 0 }), floor: num('the floor slab\'s thickness, metres', { minimum: 0 }),
  pieces: arr('every piece, a root node of the kit\'s .glb', obj('a piece', {
    name: str('the node name: wall, wall_2, door, …'),
    kind: { enum: ['floor', 'ceiling', 'wall', 'post', 'doorway', 'door', 'doorway-double', 'door-double', 'arch', 'portcullis', 'stairs-down', 'stairs-up'], description: 'from the fixed list' },
    variant: int('1 for the first version', { minimum: 1 }), origin: str('where the piece\'s origin sits'),
    leaves: arr('a door\'s leaves, a portcullis\'s gate: joints under the piece', part),
  }, ['name', 'kind', 'variant', 'origin', 'leaves'])),
}, ['cell', 'height', 'wall', 'floor', 'pieces']);

const centre = v3('the centre, metres');
const collision: Schema = {
  description: 'a collision shape in metres, in glTF\'s frame (A5, docs/BREADTH3D.md §5.3)',
  anyOf: [
    obj('an upright capsule', { shape: { const: 'capsule', description: '' }, radius: num('metres', { minimum: 0 }), height: num('metres, end to end', { minimum: 0 }), centre }, ['shape', 'radius', 'height', 'centre']),
    obj('a box', { shape: { const: 'box', description: '' }, size: v3('metres along x, y, z'), centre }, ['shape', 'size', 'centre']),
    obj('an upright cylinder', { shape: { const: 'cylinder', description: '' }, radius: num('metres', { minimum: 0 }), height: num('metres', { minimum: 0 }), centre }, ['shape', 'radius', 'height', 'centre']),
    obj('a convex hull', { shape: { const: 'hull', description: '' }, points: arr('at most 32 points', v3('a point'), { maxItems: 32 }) }, ['shape', 'points']),
    obj('no collision', { shape: { const: 'none', description: '' } }, ['shape']),
  ],
};
const game = obj('game data for variant 0 (A5): what the content build may copy into content with from="art"', {
  collision,
  sockets: arr('named points that move with a bone or part: an empty node socket_<name> in the .glb', obj('a socket', { name: str('the socket\'s name'), parent: { anyOf: [str('the bone or part node'), { type: 'null' }], description: 'null: the root' } }, ['name', 'parent'])),
  pieces: map('kits: each piece\'s boxes about its origin (a leaf\'s, with part, about its hinge node)', arr('the boxes', {})),
  scales: map('the brief\'s vary.scales: what scales in proportion to an open parameter (height only, in version 1)', arr('what scales', { enum: ['collision', 'speed'] }, { uniqueItems: true })),
}, ['collision', 'sockets']);

const entry = obj('one recipe: an asset\'s module, its brief and what a game can know without generating it', {
  id: str('the brief id', { pattern: '^[a-z][a-z0-9_-]*$' }),
  kind: str('the asset kind (character, creature, prop, tile, …)'),
  brief: { type: 'object', description: 'the brief as artgen read it (art/briefs.yaml over the asset\'s brief.json)', required: ['id', 'kind'] },
  module: str('the base module\'s path, relative to recipes.json (modules/<id>.<hash8>.js)'),
  finish: str('the finish module\'s path, relative to recipes.json, when the approved final is a finish (modules/<id>.finish.<hash8>.js)'),
  version: str('the base version the module is (base.vN)', { pattern: '^base\\.v[0-9]+$' }),
  sourceHash: hex16('over the base module, the finish module and the brief, as written: a changed recipe gets a new hash, file names and keys'),
  status: { enum: ['approved', 'final', 'draft'], description: 'approved (the user approved the final); final and draft only with --include-drafts' },
  can: arr('what the library can make of it', { enum: ['model', 'rigged', 'articulated', 'kit', 'sprites'] }, { uniqueItems: true }),
  params: map('the declared parameters a variant number samples', paramSpec),
  vary: obj('the approval of a counted set of variants (A3)', {
    variants: int('variant numbers 1..variants may be used', { minimum: 0 }),
    open: map('parameters a game may set itself, and the values allowed', { description: 'a range or a list of values', anyOf: [obj('a range', { min: num('the least value'), max: num('the greatest value') }, ['min', 'max']), arr('the values allowed', {})] }),
    sourceHash: hex16('the approval lapses when the recipe changes'),
    direction: int('and when the direction version changes', { minimum: 1 }),
    swept: int('how many variants the sweep generated', { minimum: 0 }),
  }, ['variants', 'open', 'sourceHash', 'direction', 'swept']),
  model: obj('variant 0\'s model, so a game knows its size and clip lengths without generating (present when can has model)', {
    height: num('metres from the ground', { minimum: 0 }), bounds, clips,
    lods: arr('each level of detail\'s switch distance in metres (one level, at 0, for a static model)', { type: 'number', minimum: 0 }, { minItems: 1 }),
    parts: arr('an articulated model\'s joints, parents first (A4a)', part),
    game,
  }, ['height', 'bounds', 'clips', 'lods']),
  kit,
}, ['id', 'kind', 'brief', 'module', 'version', 'sourceHash', 'status', 'can', 'params']);

/** The JSON Schema (draft 2020-12) of `recipes.json`. */
export const RECIPES_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'artgen recipe bundle',
  ...obj(`a recipe bundle, format ${RECIPE_BUNDLE_FORMAT} (artgen export --recipes): the recipes a game generates from with artgen-generate, and the art direction they draw under`, {
    format: { const: RECIPE_BUNDLE_FORMAT, description: `the bundle format (${RECIPE_BUNDLE_FORMAT})` },
    generator: str('the artgen release that wrote it (artgen <version>)'),
    generation: int('GENERATION of that release: it rises only when the bytes for an unchanged request can change', { minimum: 1 }),
    direction: { type: 'object', description: 'the locked art direction, in full', required: ['id', 'version', 'palette'] },
    directionHash: hex16('FNV-1a 64 of the direction\'s JSON with keys sorted (artgen-generate directionHash): part of every request key'),
    recipes: map('the recipes by id', entry),
  }, ['format', 'generator', 'generation', 'direction', 'directionHash', 'recipes']),
};

const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' && Number.isInteger(v) ? 'integer' : typeof v);
const fits = (t: string, v: unknown) => { const a = typeOf(v); return a === t || (t === 'number' && a === 'integer'); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Check a value against a JSON Schema, as far as artgen's own schemas use it: type, const, enum, properties, required,
 * additionalProperties, items, minItems, maxItems, uniqueItems, minimum, maximum, pattern and anyOf. Returns each fault
 * with its JSON path (empty when the value fits).
 */
export function validateJson(schema: Schema, value: unknown, at = '$'): string[] {
  const out: string[] = [], s = schema;
  if (s.anyOf) {
    const alts = (s.anyOf as Schema[]).map(a => validateJson(a, value, at));
    if (!alts.some(e => !e.length)) out.push(alts.length === 1 ? alts[0][0] : `${at}: matches none of the ${alts.length} forms (${alts.map(e => e[0]).join('; ')})`);
  }
  if ('const' in s && !same(s.const, value)) out.push(`${at}: must be ${JSON.stringify(s.const)}`);
  if (s.enum && !(s.enum as unknown[]).some(x => same(x, value))) out.push(`${at}: must be one of ${(s.enum as unknown[]).map(x => JSON.stringify(x)).join(', ')}`);
  if (s.type) {
    const types = Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
    if (!types.some(t => fits(t, value))) { out.push(`${at}: must be ${types.join(' or ')}, not ${typeOf(value)}`); return out; }
  }
  if (typeof value === 'number') {
    if (typeof s.minimum === 'number' && value < s.minimum) out.push(`${at}: must be at least ${s.minimum}`);
    if (typeof s.maximum === 'number' && value > s.maximum) out.push(`${at}: must be at most ${s.maximum}`);
  }
  if (typeof value === 'string' && typeof s.pattern === 'string' && !new RegExp(s.pattern).test(value)) out.push(`${at}: must match ${s.pattern}`);
  if (Array.isArray(value)) {
    if (typeof s.minItems === 'number' && value.length < s.minItems) out.push(`${at}: needs at least ${s.minItems} items`);
    if (typeof s.maxItems === 'number' && value.length > s.maxItems) out.push(`${at}: takes at most ${s.maxItems} items`);
    if (s.uniqueItems && new Set(value.map(x => JSON.stringify(x))).size !== value.length) out.push(`${at}: items must differ`);
    if (s.items && typeof s.items === 'object') value.forEach((x, i) => out.push(...validateJson(s.items as Schema, x, `${at}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Record<string, unknown>, props = (s.properties ?? {}) as Record<string, Schema>;
    for (const k of (s.required as string[] | undefined) ?? []) if (!(k in o)) out.push(`${at}: ${k} is required`);
    for (const [k, v] of Object.entries(o)) {
      if (props[k]) out.push(...validateJson(props[k], v, `${at}.${k}`));
      else if (s.additionalProperties === false) out.push(`${at}: ${k} is not a key here`);
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') out.push(...validateJson(s.additionalProperties as Schema, v, `${at}.${k}`));
    }
  }
  return out;
}
