// Test helper: a `.glb` loaded as a glTF viewer would load it (three.js nodes and clips), for the model tests.
import { AnimationClip, Group, Object3D, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three';
import { glbAccessor, readGlb } from 'artgen-core';

/** What GLTFLoader gives for a `.glb`, without textures: the node tree (names, TRS), the clips, and the file's extras as userData. */
export function loadNodes(bytes: Uint8Array) {
  const g = readGlb(bytes), j = g.json, objs: Object3D[] = j.nodes.map((n: any) => {
    const o = new Object3D();
    o.name = n.name ?? '';
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.mesh !== undefined) o.userData.mesh = n.mesh;
    return o;
  });
  j.nodes.forEach((n: any, i: number) => (n.children ?? []).forEach((c: number) => objs[i].add(objs[c])));
  const scene = new Group();
  for (const r of j.scenes[0].nodes) scene.add(objs[r]);
  const animations = (j.animations ?? []).map((a: any) => new AnimationClip(a.name, -1, a.channels.map((c: any) => {
    const s = a.samplers[c.sampler], times = Array.from(glbAccessor(g, s.input).data), values = Array.from(glbAccessor(g, s.output).data), name = objs[c.target.node].name;
    return c.target.path === 'rotation' ? new QuaternionKeyframeTrack(`${name}.quaternion`, times, values) : new VectorKeyframeTrack(`${name}.position`, times, values);
  })));
  return { g, scene, animations, userData: { artgen: j.extras.artgen }, objs };
}
