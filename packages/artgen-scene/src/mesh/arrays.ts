/**
 * A model as arrays a worker can transfer (A6, docs/BREADTH3D.md §6.5): the meshes, nodes, textures (raw RGBA) and clips
 * of a `.glb` the library writes, each typed array in a buffer of its own, so `postMessage` can transfer them all and the
 * main thread builds geometry and textures with no parsing and no PNG decoding. The arrays also keep the file's glTF JSON
 * and where each buffer view's bytes are, so the same `.glb` can be written from them byte for byte.
 */
import { decodePNG } from 'artgen-primitives/lib/png.ts';
import { Grid } from 'artgen-primitives/lib/grid.ts';
import { glbOf, readGlb, type GlbDoc } from './gltf.ts';

export type MeshAttribute = 'position' | 'normal' | 'tangent' | 'uv' | 'joints' | 'weights' | 'sway' | 'index';
export type TextureMap = 'color' | 'normal' | 'roughMetal';

export interface ArrayMesh {
  /** The node that draws it, and that node's parent (null: a root). */
  node: string; parent: string | null;
  /** The level of detail (0: the finest). */
  lod: number;
  /** Index into `textures`: the mesh's material. */
  texture: number;
  position: Float32Array; normal: Float32Array; tangent: Float32Array; uv: Float32Array;
  joints?: Uint8Array; weights?: Float32Array; sway?: Float32Array;
  index: Uint16Array | Uint32Array;
}

export interface ArrayNode {
  name: string; parent: string | null;
  translation: [number, number, number]; rotation: [number, number, number, number];
}

export interface ArrayTextures { width: number; height: number; color: Uint8Array; normal: Uint8Array; roughMetal: Uint8Array }

export interface ArrayClip {
  name: string; duration: number; times: Float32Array;
  tracks: { node: string; path: 'rotation' | 'translation'; values: Float32Array }[];
}

/** Where a buffer view's bytes are in the arrays. */
export type ViewSource =
  | { mesh: number; attribute: MeshAttribute }
  | { texture: number; map: TextureMap }
  | { clip: number; times: true }
  | { clip: number; track: number }
  | { skin: true }
  | { extra: number };

export interface ModelArraysOf<Info = unknown> {
  form: 'static' | 'rigged' | 'articulated' | 'kit';
  /** One entry per mesh node: a level of detail of the model, a part or a piece. */
  meshes: ArrayMesh[];
  /** Every node of the file, parents first: the root, bones, parts, pieces, levels and sockets. */
  nodes: ArrayNode[];
  /** One set per material, as raw RGBA (width × height × 4 bytes each). */
  textures: ArrayTextures[];
  clips: ArrayClip[];
  /** A rigged model's skin: the joint nodes and their inverse bind matrices. */
  skin?: { joints: string[]; inverseBindMatrices: Float32Array };
  info: Info;
  /** The file's glTF JSON (buffer view offsets and the buffer's length at 0) and each buffer view's bytes in the arrays. */
  gltf: { json: unknown; views: ViewSource[] };
  /** Buffer views the arrays do not otherwise hold. */
  extra: Uint8Array[];
}

const ATTRIBUTES: Record<string, MeshAttribute> = { POSITION: 'position', NORMAL: 'normal', TANGENT: 'tangent', TEXCOORD_0: 'uv', JOINTS_0: 'joints', WEIGHTS_0: 'weights', _SWAY: 'sway' };
const COMPONENTS: Record<number, new (b: ArrayBuffer) => Uint8Array | Uint16Array | Uint32Array | Float32Array> = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

/** A copy of `bytes` as the component type, in a buffer of its own. */
function own(bytes: Uint8Array, componentType: number) {
  const b = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(b).set(bytes);
  return new COMPONENTS[componentType](b);
}

const rgba = (g: Grid) => { const b = new Uint8Array(g.d.length); b.set(g.d); return b; };

/** The arrays of a document (a `.glb` before or after it is written; its textures as pixels). */
export function docArrays<Info>(doc: GlbDoc, form: ModelArraysOf['form'], info: Info): ModelArraysOf<Info> {
  // the JSON with its layout cleared, so a written file and an unwritten one give the same arrays
  const json = JSON.parse(JSON.stringify(doc.json));
  json.bufferViews.forEach((v: any, i: number) => { v.byteOffset = 0; if (doc.parts[i] instanceof Grid) v.byteLength = 0; });
  json.buffers[0].byteLength = 0;
  const views: (ViewSource | undefined)[] = new Array(doc.parts.length), nodes: any[] = json.nodes ?? [], acc: any[] = json.accessors ?? [];
  const parentOf = new Map<number, number>();
  nodes.forEach((n, i) => { for (const c of n.children ?? []) parentOf.set(c, i); });
  const nameOf = (i: number | undefined) => (i === undefined ? null : nodes[i].name as string);
  const bytesOf = (a: number) => doc.parts[acc[a].bufferView] as Uint8Array;
  const meshes: ArrayMesh[] = (json.meshes ?? []).map((m: any, mi: number) => {
    const p = m.primitives[0], ni = nodes.findIndex(n => n.mesh === mi), out: any = { node: nameOf(ni), parent: nameOf(parentOf.get(ni)), lod: Number(/_LOD(\d+)$/.exec(m.name ?? '')?.[1] ?? 0), texture: p.material ?? 0 };
    for (const [k, a] of Object.entries(p.attributes as Record<string, number>)) {
      const name = ATTRIBUTES[k];
      if (!name) continue;
      out[name] = own(bytesOf(a), acc[a].componentType);
      views[acc[a].bufferView] = { mesh: mi, attribute: name };
    }
    out.index = own(bytesOf(p.indices), acc[p.indices].componentType);
    views[acc[p.indices].bufferView] = { mesh: mi, attribute: 'index' };
    return out as ArrayMesh;
  });
  const imageOf = (t: number) => json.images[json.textures[t].source].bufferView as number;
  const textures: ArrayTextures[] = (json.materials ?? []).map((mt: any, i: number) => {
    const at = { color: mt.pbrMetallicRoughness.baseColorTexture.index, normal: mt.normalTexture.index, roughMetal: mt.pbrMetallicRoughness.metallicRoughnessTexture.index } as Record<TextureMap, number>;
    const g = (k: TextureMap) => { const v = imageOf(at[k]); views[v] = { texture: i, map: k }; return doc.parts[v] as Grid; };
    const c = g('color'), n = g('normal'), r = g('roughMetal');
    return { width: c.w, height: c.h, color: rgba(c), normal: rgba(n), roughMetal: rgba(r) };
  });
  const clips: ArrayClip[] = (json.animations ?? []).map((an: any, ci: number) => {
    const input = an.samplers[0].input, times = own(bytesOf(input), 5126) as Float32Array;
    views[acc[input].bufferView] = { clip: ci, times: true };
    const tracks = an.channels.map((ch: any, k: number) => {
      const smp = an.samplers[ch.sampler];
      views[acc[smp.output].bufferView] = { clip: ci, track: k };
      return { node: nameOf(ch.target.node)!, path: ch.target.path, values: own(bytesOf(smp.output), 5126) as Float32Array };
    });
    return { name: an.name, duration: times.length ? times[times.length - 1] : 0, times, tracks };
  });
  let skin: ModelArraysOf['skin'];
  if (json.skins?.length) {
    const sk = json.skins[0], ibm = sk.inverseBindMatrices;
    skin = { joints: sk.joints.map((j: number) => nodes[j].name), inverseBindMatrices: own(bytesOf(ibm), 5126) as Float32Array };
    views[acc[ibm].bufferView] = { skin: true };
  }
  const extra: Uint8Array[] = [];
  for (let v = 0; v < views.length; v++) if (!views[v]) { const p = doc.parts[v]; views[v] = { extra: extra.length }; extra.push(p instanceof Grid ? rgba(p) : (own(p, 5121) as Uint8Array)); }
  return {
    form, meshes,
    nodes: nodes.map((n, i) => ({ name: n.name, parent: nameOf(parentOf.get(i)), translation: n.translation ?? [0, 0, 0], rotation: n.rotation ?? [0, 0, 0, 1] })),
    textures, clips, ...(skin && { skin }), info, gltf: { json, views: views as ViewSource[] }, extra,
  };
}

/** The arrays of `.glb` bytes the library wrote. */
export function glbArrays<Info>(glb: Uint8Array, form: ModelArraysOf['form'], info: Info): ModelArraysOf<Info> {
  const { json, bin } = readGlb(glb), images = new Set<number>((json.images ?? []).map((im: any) => im.bufferView));
  const parts = json.bufferViews.map((v: any, i: number) => {
    const bytes = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    return images.has(i) ? decodePNG(bytes) : bytes;
  });
  return docArrays({ json, parts }, form, info);
}

/** The `.glb` bytes of arrays: the file they were made from. */
export function arraysGlb(a: ModelArraysOf): Uint8Array {
  const json = JSON.parse(JSON.stringify(a.gltf.json)), bytes = (x: ArrayBufferView) => new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  const parts = a.gltf.views.map((src): Uint8Array | Grid => {
    if ('mesh' in src) return bytes(a.meshes[src.mesh][src.attribute]!);
    if ('texture' in src) { const t = a.textures[src.texture]; return new Grid(t.width, t.height, new Uint8ClampedArray(t[src.map])); }
    if ('times' in src) return bytes(a.clips[src.clip].times);
    if ('track' in src) return bytes(a.clips[src.clip].tracks[src.track].values);
    if ('skin' in src) return bytes(a.skin!.inverseBindMatrices);
    return a.extra[src.extra];
  });
  return glbOf({ json, parts });
}

/** Every buffer the arrays hold, once each: the transfer list for `postMessage`. */
export function arrayBuffers(a: ModelArraysOf): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>(), add = (x?: ArrayBufferView) => { if (x) out.add(x.buffer as ArrayBuffer); };
  for (const m of a.meshes) for (const k of ['position', 'normal', 'tangent', 'uv', 'joints', 'weights', 'sway', 'index'] as const) add(m[k]);
  for (const t of a.textures) { add(t.color); add(t.normal); add(t.roughMetal); }
  for (const c of a.clips) { add(c.times); for (const t of c.tracks) add(t.values); }
  add(a.skin?.inverseBindMatrices);
  for (const e of a.extra) add(e);
  return [...out];
}
