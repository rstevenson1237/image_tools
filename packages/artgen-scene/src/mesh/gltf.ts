/**
 * glTF for meshes (docs/MESHES.md §7). `meshGlb` writes a baked mesh as one `.glb`: one node, one primitive (positions,
 * normals, tangents, UVs, indices) and one material with colour, normal and roughness-metal textures, sampled nearest
 * with no mipmaps so texels stay square pixels; `baked` meshes are unlit (`KHR_materials_unlit`). Axes and origin as
 * `voxelGlb` has them: artgen x / y / z become glTF x / z / y, the footprint centre at the origin, the ground at y = 0.
 *
 * `readGlb` and `glbTriangles` read any binary glTF 2.0 the converters take in: accessors of every component type,
 * strides, normalised integers, the node tree (matrices or TRS), triangle lists, strips and fans, and per-vertex colour
 * from `COLOR_0`, the base colour texture (PNG) and the base colour factor.
 */
import { decodePNG, encodePNG } from 'artgen-primitives/lib/png.ts';
import type { Grid } from 'artgen-primitives/lib/grid.ts';
import type { V3 } from '../t2/scene3d.ts';
import { glbBytes } from '../voxel/gltf.ts';
import type { MeshResult } from './build.ts';
import { socketNodeJson, type GameData, type SocketNode } from './game.ts';

export interface MeshGlbOptions {
  name?: string;
  /** Metres (glTF units) per model unit. */
  metresPerUnit: number;
  /** Levels of detail (A5): with more than one, a node per level `<name>_LOD<n>` under the root and `extras.artgen.lods`. */
  levels?: { result: MeshResult; budget: number }[];
  /** Switch distances of the levels, metres (default: the model's height × 0, 4, 12, 30). */
  distances?: number[];
  /** Game data (A5): `extras.artgen.game`. */
  game?: GameData;
  /** Sockets (A5): empty nodes under the root. */
  sockets?: SocketNode[];
}

export const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963, NEAREST = 9728, CLAMP = 33071;

/** A baked mesh's vertex arrays in glTF's frame: metres, artgen x / y / z → glTF x / z / y about `origin` (x, y), the winding reversed for the mirror. */
export function glMeshArrays(r: MeshResult, s: number, origin: [number, number]) {
  const { positions: P, normals: N, tangents: T, uvs: U, indices: I } = r.mesh, n = P.length / 3, [cx, cy] = origin;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), tan = new Float32Array(n * 4), idx = new Uint32Array(I.length);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const p = [(P[i * 3] - cx) * s, P[i * 3 + 2] * s, (P[i * 3 + 1] - cy) * s];
    pos.set(p, i * 3);
    for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], p[a]); max[a] = Math.max(max[a], p[a]); }
    nor.set([N[i * 3], N[i * 3 + 2], N[i * 3 + 1]], i * 3);
    // swapping y and z is a mirror: the bitangent's sign flips with it
    tan.set([T[i * 4], T[i * 4 + 2], T[i * 4 + 1], -T[i * 4 + 3]], i * 4);
  }
  // the mirror also reverses the winding
  for (let t = 0; t < I.length; t += 3) { idx[t] = I[t]; idx[t + 1] = I[t + 2]; idx[t + 2] = I[t + 1]; }
  return { n, pos, nor, tan, uv: new Float32Array(U), idx, min, max };
}

/**
 * The buffer views of a `.glb` being written, in order: raw bytes, or a texture still as its pixels (A6), PNG-encoded
 * only when the file is written (`glbOf`), so a model can be handed over as arrays without encoding.
 */
export function binWriter() {
  const parts: (Uint8Array | Grid)[] = [], views: any[] = [];
  const view = (bytes: Uint8Array, target?: number) => {
    views.push({ buffer: 0, byteOffset: 0, byteLength: bytes.length, ...(target && { target }) });
    parts.push(bytes);
    return views.length - 1;
  };
  const image = (g: Grid) => { views.push({ buffer: 0, byteOffset: 0, byteLength: 0 }); parts.push(g); return views.length - 1; };
  return { views, view, image, parts };
}

/** A `.glb` before it is written: its glTF JSON and each buffer view's bytes or pixels. */
export interface GlbDoc { json: any; parts: (Uint8Array | Grid)[] }

/** Write a document: each texture PNG-encoded, the buffer views laid out 4-byte aligned, then the `.glb` bytes. */
export function glbOf(doc: GlbDoc): Uint8Array {
  const bytes = doc.parts.map(p => (p instanceof Uint8Array ? p : encodePNG(p)));
  let offset = 0;
  bytes.forEach((b, i) => { const v = doc.json.bufferViews[i]; v.byteOffset = offset; v.byteLength = b.length; offset += b.length + ((4 - (b.length % 4)) % 4); });
  doc.json.buffers[0].byteLength = offset;
  const bin = new Uint8Array(offset);
  bytes.forEach((b, i) => bin.set(b, doc.json.bufferViews[i].byteOffset));
  return glbBytes(doc.json, bin);
}

export const typedBytes = (a: Float32Array | Uint32Array | Uint16Array | Uint8Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

/** `.glb` bytes for a baked mesh. */
export function meshGlb(r: MeshResult, o: MeshGlbOptions): Uint8Array {
  return glbOf(meshDoc(r, o));
}

/** A baked mesh's `.glb`, not yet written. */
export function meshDoc(r: MeshResult, o: MeshGlbOptions): GlbDoc {
  const s = o.metresPerUnit, name = o.name ?? 'mesh', levels = o.levels?.length ? o.levels : [{ result: r, budget: r.budget }], multi = levels.length > 1;
  // every level about the first level's footprint centre, so they sit on one another
  const origin: [number, number] = [(r.bounds[0] + r.bounds[3]) / 2, (r.bounds[1] + r.bounds[4]) / 2];
  const w = binWriter(), view = w.view, bytes = typedBytes, accessors: any[] = [], meshes: any[] = [], materials: any[] = [], images: any[] = [], textures: any[] = [];
  const nodes: any[] = [{ name }], height = (r.bounds[5] - Math.min(0, r.bounds[2])) * s, dists = o.distances ?? [0, 4, 12, 30].map(k => Math.round(k * height * 100) / 100);
  const lodInfo = levels.map((l, i) => {
    const { n, pos, nor, tan, uv, idx, min, max } = glMeshArrays(l.result, s, origin), at = accessors.length;
    accessors.push(
      { bufferView: view(bytes(pos), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC3', min, max },
      { bufferView: view(bytes(nor), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: view(bytes(tan), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC4' },
      { bufferView: view(bytes(uv), ARRAY_BUFFER), componentType: 5126, count: n, type: 'VEC2' },
      { bufferView: view(bytes(idx), ELEMENT_ARRAY_BUFFER), componentType: 5125, count: idx.length, type: 'SCALAR' },
    );
    // plants (A4c): the wind weight per vertex, after the others so a mesh without sway keeps its bytes
    const sway = swayWeights(l.result), attributes: Record<string, number> = { POSITION: at, NORMAL: at + 1, TANGENT: at + 2, TEXCOORD_0: at + 3 };
    if (sway) { attributes._SWAY = accessors.length; accessors.push({ bufferView: view(bytes(sway), ARRAY_BUFFER), componentType: 5126, count: n, type: 'SCALAR', min: [sway.reduce((a, b) => Math.min(a, b), Infinity)], max: [sway.reduce((a, b) => Math.max(a, b), -Infinity)] }); }
    const first = textures.length, lname = multi ? `${name}_LOD${i}` : name;
    for (const g of [l.result.textures.color, l.result.textures.normal, l.result.textures.orm]) { images.push({ bufferView: w.image(g), mimeType: 'image/png' }); textures.push({ sampler: 0, source: images.length - 1 }); }
    materials.push(materialOf(lname, l.result.look, first));
    meshes.push({ name: lname, primitives: [{ attributes, indices: at + 4, material: i }] });
    if (multi) { nodes.push({ name: lname, mesh: i }); (nodes[0].children ??= []).push(nodes.length - 1); } else nodes[0].mesh = 0;
    return { name: lname, triangles: idx.length / 3, budget: l.budget, texelsPerUnit: l.result.texels, distance: dists[i] ?? dists[dists.length - 1] };
  });
  // sockets (A5): empty nodes under the root, which they move with
  for (const k of o.sockets ?? []) { nodes.push(socketNodeJson(k)); (nodes[0].children ??= []).push(nodes.length - 1); }
  const unlit = r.look === 'baked';
  const json = {
    asset: { version: '2.0', generator: 'artgen' }, ...(unlit && { extensionsUsed: ['KHR_materials_unlit'] }),
    scene: 0, scenes: [{ nodes: [0] }], nodes, meshes, materials,
    samplers: [{ magFilter: NEAREST, minFilter: NEAREST, wrapS: CLAMP, wrapT: CLAMP }],
    textures, images, accessors, bufferViews: w.views,
    buffers: [{ byteLength: 0 }],
    extras: {
      artgen: {
        budget: levels[0].budget, triangles: lodInfo[0].triangles, mode: r.mode, look: r.look, texelsPerUnit: r.texels, atlas: r.atlas, metresPerUnit: s,
        ...(multi && { lods: lodInfo }), ...(o.game && { game: o.game }),
      },
    },
  };
  return { json, parts: w.parts };
}

/**
 * The wind weight of each vertex (A4c, docs/BREADTH3D.md §4.6), or undefined when no part of the scene has `sway`: its
 * height above the ground (z = 0) as a share of the model's top, times the stiffness of the stiffest part it lies on,
 * from 0 (rooted) to 1 (moves most). The engine's vertex shader reads it as `_sway` and adds the wind.
 */
export function swayWeights(r: MeshResult): Float32Array | undefined {
  const { positions: P, indices: I, sway } = r.mesh;
  if (!sway) return undefined;
  const n = P.length / 3, stiff = new Float32Array(n), top = r.bounds[5] > 0 ? r.bounds[5] : 1, out = new Float32Array(n);
  for (let t = 0; t < I.length / 3; t++) for (let k = 0; k < 3; k++) { const v = I[t * 3 + k]; stiff[v] = Math.max(stiff[v], sway[t]); }
  for (let i = 0; i < n; i++) out[i] = stiff[i] * Math.max(0, Math.min(1, P[i * 3 + 2] / top));
  return out;
}

/** The material of a baked mesh whose colour, normal and roughness-metal textures are `first`, `first + 1` and `first + 2`. */
export function materialOf(name: string, look: MeshResult['look'], first: number) {
  return {
    name, pbrMetallicRoughness: { baseColorTexture: { index: first }, metallicRoughnessTexture: { index: first + 2 }, metallicFactor: 1, roughnessFactor: 1 },
    normalTexture: { index: first + 1 }, ...(look === 'baked' && { extensions: { KHR_materials_unlit: {} } }),
  };
}

// ---- reading

export interface Glb { json: any; bin: Uint8Array }

export function readGlb(bytes: Uint8Array): Glb {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a binary glTF (.glb) file');
  if (dv.getUint32(4, true) !== 2) throw new Error(`glTF version ${dv.getUint32(4, true)}: only 2 is read`);
  let o = 12, json: any, bin: Uint8Array = new Uint8Array(0);
  while (o + 8 <= bytes.length) {
    const n = dv.getUint32(o, true), type = dv.getUint32(o + 4, true), body = bytes.subarray(o + 8, o + 8 + n);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    o += 8 + n;
  }
  if (!json) throw new Error('glb: no JSON chunk');
  return { json, bin };
}

const COMPONENTS: Record<number, [number, (dv: DataView, o: number) => number, number]> = {
  5120: [1, (dv, o) => dv.getInt8(o), 127], 5121: [1, (dv, o) => dv.getUint8(o), 255], 5122: [2, (dv, o) => dv.getInt16(o, true), 32767],
  5123: [2, (dv, o) => dv.getUint16(o, true), 65535], 5125: [4, (dv, o) => dv.getUint32(o, true), 4294967295], 5126: [4, (dv, o) => dv.getFloat32(o, true), 1],
};
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** An accessor's values, flat (normalised integers as 0–1 or −1–1). */
export function accessor(g: Glb, i: number): { data: Float64Array; width: number; count: number } {
  const a = g.json.accessors?.[i];
  if (!a) throw new Error(`glb: no accessor ${i}`);
  if (a.sparse) throw new Error('glb: sparse accessors are not read');
  const [size, read, max] = COMPONENTS[a.componentType] ?? (() => { throw new Error(`glb: component type ${a.componentType}`); })();
  const width = WIDTH[a.type], data = new Float64Array(a.count * width);
  if (a.bufferView === undefined) return { data, width, count: a.count };
  const v = g.json.bufferViews[a.bufferView], buf = bufferOf(g, v.buffer), base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = v.byteStride ?? size * width;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < width; c++) {
    const x = read(dv, base + k * stride + c * size);
    data[k * width + c] = a.normalized ? (a.componentType === 5126 ? x : Math.max(-1, x / max)) : x;
  }
  return { data, width, count: a.count };
}

function bufferOf(g: Glb, i: number): Uint8Array {
  const b = g.json.buffers?.[i];
  if (!b) throw new Error(`glb: no buffer ${i}`);
  if (b.uri === undefined) return g.bin;
  const m = /^data:[^;]*;base64,(.*)$/.exec(b.uri);
  if (!m) throw new Error(`glb: buffer ${i} is an outside file (${b.uri}); give a self-contained .glb`);
  return Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
}

type M4 = number[];
const IDENTITY: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Column-major 4×4 product a·b. */
const mul = (a: M4, b: M4): M4 => { const r = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) for (let k = 0; k < 4; k++) r[c * 4 + rr] += a[k * 4 + rr] * b[c * 4 + k]; return r; };
function local(n: any): M4 {
  if (n.matrix) return n.matrix;
  const [tx, ty, tz] = n.translation ?? [0, 0, 0], [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

const toSrgb = (c: number) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const toLinear = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };

/** Triangles of a glTF scene in artgen's frame (metres; x right, y toward the viewer, z up), each corner with its sRGB colour. */
export interface GlbTriangles {
  /** 9 numbers per triangle. */
  positions: Float32Array;
  /** 9 numbers per triangle: sRGB 0–255 per corner. */
  colors: Float32Array;
  /** Per triangle, when its material has a base colour texture that was read: the image and the corners' UVs. */
  textured: ({ image: Grid; uv: [number, number, number, number, number, number] } | undefined)[];
  warnings: string[];
}

/** The colour of a point on triangle `t` with barycentric weights (sRGB 0–255). */
export function triangleColor(m: GlbTriangles, t: number, w: V3): [number, number, number] {
  const tx = m.textured[t], C = m.colors;
  const base = [0, 1, 2].map(c => C[t * 9 + c] * w[0] + C[t * 9 + 3 + c] * w[1] + C[t * 9 + 6 + c] * w[2]);
  if (!tx) return base as [number, number, number];
  const u = tx.uv[0] * w[0] + tx.uv[2] * w[1] + tx.uv[4] * w[2], v = tx.uv[1] * w[0] + tx.uv[3] * w[1] + tx.uv[5] * w[2], img = tx.image;
  const x = ((Math.floor(u * img.w) % img.w) + img.w) % img.w, y = ((Math.floor(v * img.h) % img.h) + img.h) % img.h, i = (y * img.w + x) * 4;
  return [0, 1, 2].map(c => toSrgb(toLinear(img.d[i + c]) * toLinear(base[c]))) as [number, number, number];
}

export function glbTriangles(g: Glb): GlbTriangles {
  const pos: number[] = [], col: number[] = [], textured: GlbTriangles['textured'] = [], warnings: string[] = [], images = new Map<number, Grid | null>();
  const imageOf = (ti: number): Grid | null => {
    const src = g.json.textures?.[ti]?.source;
    if (src === undefined) return null;
    if (!images.has(src)) {
      const im = g.json.images[src];
      let grid: Grid | null = null;
      if (im.bufferView !== undefined && (im.mimeType ?? 'image/png') === 'image/png') {
        const v = g.json.bufferViews[im.bufferView], buf = bufferOf(g, v.buffer);
        try { grid = decodePNG(buf.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)); } catch (e) { warnings.push(`image ${src}: ${(e as Error).message}; using the base colour`); }
      } else warnings.push(`image ${src}: ${im.mimeType ?? im.uri ?? 'not embedded'} is not read (PNG only); using the base colour`);
      images.set(src, grid);
    }
    return images.get(src) ?? null;
  };
  const visit = (ni: number, parent: M4) => {
    const node = g.json.nodes[ni], m = mul(parent, local(node));
    if (node.mesh !== undefined) for (const prim of g.json.meshes[node.mesh].primitives) {
      const mode = prim.mode ?? 4;
      if (mode < 4) { warnings.push(`mesh ${node.mesh}: points and lines skipped`); continue; }
      if (prim.attributes.POSITION === undefined) continue;
      const P = accessor(g, prim.attributes.POSITION), C = prim.attributes.COLOR_0 !== undefined ? accessor(g, prim.attributes.COLOR_0) : undefined;
      const mat = g.json.materials?.[prim.material], pbr = mat?.pbrMetallicRoughness ?? {}, f = pbr.baseColorFactor ?? [1, 1, 1, 1];
      const texInfo = pbr.baseColorTexture, uvAcc = texInfo ? prim.attributes[`TEXCOORD_${texInfo.texCoord ?? 0}`] : undefined;
      const img = texInfo && uvAcc !== undefined ? imageOf(texInfo.index) : null, UV = img ? accessor(g, uvAcc) : undefined;
      let order = prim.indices !== undefined ? Array.from(accessor(g, prim.indices).data) : Array.from({ length: P.count }, (_, i) => i);
      if (mode === 5) order = order.slice(2).flatMap((_, i) => (i % 2 ? [order[i + 1], order[i], order[i + 2]] : [order[i], order[i + 1], order[i + 2]]));
      else if (mode === 6) order = order.slice(2).flatMap((_, i) => [order[0], order[i + 1], order[i + 2]]);
      for (let t = 0; t + 2 < order.length; t += 3) {
        const uv: number[] = [];
        // glTF → artgen swaps y and z (a mirror): the corners go in reverse to keep the triangles wound outward
        for (const c of [0, 2, 1]) {
          const v = order[t + c], x = P.data[v * 3], y = P.data[v * 3 + 1], z = P.data[v * 3 + 2];
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          pos.push(wx, wz, wy);
          const lin = [0, 1, 2].map(k => f[k] * (C ? C.data[v * C.width + k] : 1));
          col.push(...lin.map(toSrgb));
          if (UV) uv.push(UV.data[v * 2], UV.data[v * 2 + 1]);
        }
        textured.push(img ? { image: img, uv: uv as [number, number, number, number, number, number] } : undefined);
      }
    }
    for (const c of node.children ?? []) visit(c, m);
  };
  const scene = g.json.scenes?.[g.json.scene ?? 0];
  const roots: number[] = scene?.nodes ?? (g.json.nodes ?? []).map((_: unknown, i: number) => i);
  for (const r of roots) visit(r, IDENTITY);
  return { positions: new Float32Array(pos), colors: new Float32Array(col), textured, warnings };
}
