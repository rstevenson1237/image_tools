// Page of the kit acceptance (scripts/artgen-kit-accept.mjs): three.js loads the bench crypt kit's `.kit.glb` with its
// GLTFLoader, builds a 6 × 6 room from the pieces (as a level builder would: each piece placed on the grid by its origin),
// draws it in the browser's WebGL and reads the pictures back. Bundled by esbuild; not part of the vendored runtime.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const N = 6, BG = [255, 0, 255];

/** A repeatable pick of a variant, by a hash of the cell (the level builder's rule, docs/BREADTH3D.md §4.7.3). */
const pick = (names: string[], i: number, j: number) => names[(((i * 73856093) ^ (j * 19349663)) >>> 0) % names.length];

async function load(b64: string) {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '');
  const pieces = new Map<string, THREE.Object3D>();
  for (const o of gltf.scene.children) {
    // the first level of detail only
    o.traverse(c => { const m = /_LOD(\d+)$/.exec(c.name); if (m) c.visible = m[1] === '0'; });
    pieces.set(o.name, o);
  }
  return { pieces, kit: gltf.userData.artgen?.kit ?? gltf.parser.json.extras.artgen.kit };
}

/** A 6 × 6 room: a floor on every cell, a wall on every outer edge (a doorway and its door in the north wall), a post at every corner. */
function room(pieces: Map<string, THREE.Object3D>, kit: { cell: number }, o: { walls: boolean }) {
  const g = new THREE.Group(), C = kit.cell, h = (N * C) / 2, kinds = (k: string) => [...pieces.keys()].filter(n => n === k || /^_\d+$/.test(n.slice(k.length)) && n.startsWith(k));
  const put = (name: string, x: number, z: number, turn = 0) => {
    const p = pieces.get(name)!.clone(true);
    p.position.set(x, 0, z); p.rotation.y = turn;
    g.add(p);
  };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) put(pick(kinds('floor'), i, j), -h + C / 2 + i * C, -h + C / 2 + j * C);
  if (!o.walls) return g;
  const walls = kinds('wall');
  for (let i = 0; i < N; i++) {
    const x = -h + C / 2 + i * C;
    // north (−z): room side +z as built; the doorway and its door on the third edge
    if (i === 2) { put('doorway', x, -h); put('door', x, -h); } else put(pick(walls, i, -1), x, -h);
    put(pick(walls, i, N), x, h, Math.PI);                    // south: turned to face −z
    put(pick(walls, -1, i), -h, x, Math.PI / 2);              // west: faces +x
    put(pick(walls, N, i), h, x, -Math.PI / 2);               // east: faces −x
  }
  for (let i = 0; i <= N; i++) for (const [x, z] of [[-h + i * C, -h], [-h + i * C, h], [-h, -h + i * C], [h, -h + i * C]]) put('post', x, z);
  return g;
}

function draw(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
  const r = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(w, h); r.setClearColor(new THREE.Color(BG[0] / 255, BG[1] / 255, BG[2] / 255));
  document.body.appendChild(r.domElement);
  r.render(scene, camera);
  const gl = r.getContext(), px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  // rows bottom-up in GL: flip to top-down
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  return { w, h, rgba: Array.from(out), png: r.domElement.toDataURL('image/png') };
}

function lights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xdde4ff, 0x302820, 1.2));
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
  sun.position.set(-4, 10, 6);
  scene.add(sun);
}

(globalThis as any).runAccept = async (b64: string) => {
  const { pieces, kit } = await load(b64), C = kit.cell, span = N * C;
  // 1. the floor from straight above, orthographic, 80 px a cell: the seams fall on known pixel columns and rows
  const top = new THREE.Scene(); lights(top); top.add(room(pieces, kit, { walls: false }));
  const ortho = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.1, 100);
  ortho.position.set(0, 20, 0); ortho.up.set(0, 0, -1); ortho.lookAt(0, 0, 0);
  const floor = draw(top, ortho, 80 * N, 80 * N);
  // 2. the whole room in perspective, from above a corner: the stored picture
  const full = new THREE.Scene(); lights(full); full.add(room(pieces, kit, { walls: true }));
  const cam = new THREE.PerspectiveCamera(50, 4 / 3, 0.1, 100);
  cam.position.set(span * 0.55, span * 0.85, span * 0.9); cam.lookAt(0, 0, 0);
  const view = draw(full, cam, 480, 360);
  return { pieces: [...pieces.keys()], floor, view, renderer: (document.querySelector('canvas')!.getContext('webgl2') as WebGL2RenderingContext | null)?.getParameter(0x1f01) ?? 'webgl' };
};
