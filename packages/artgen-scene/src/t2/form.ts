/**
 * Form primitives and attachments (December 2026, Phase 3; docs/FORM.md). Below-bar reviewer notes in the megadungeon
 * review asked for form: silhouette and bulk, cloth, taper and joins, necks, wing membranes. These build scene specs
 * (`Spec`) for `Scene2D.add`, in sprite pixels, so they shade, outline and lint like any other shape.
 *
 * Form: `loft` (a body through width sections), `neck` (a tapered column blended into the chest), `membrane` (a wing
 * web between bone tips, scalloped), `cloth` (a panel hanging from two points, with flare and sway), `head` (presets).
 * Attachments: `attach(kind, at, o)` puts a held or worn object on a rig anchor (`hand`, `head`, `hip`, `back`), scaled
 * to the body and turned by `angle`; it may extend the outline, and `behind` sends it behind the body.
 */
import type { Pt } from 'artgen-primitives/geom.ts';
import type { Spec } from './scene.ts';

type Mat = string | string[];
const r1 = (v: number) => Math.round(v * 100) / 100;
/** A material property only when one is given, so a parent group's material is inherited otherwise. */
const mo = (mat: Mat | undefined) => (mat === undefined ? {} : { mat });

/** A smooth closed outline through points (Catmull-Rom, `k` steps per span). */
function smoothRing(pts: Pt[], k = 4): Pt[] {
  const n = pts.length, out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([r1(f(p0[0], p1[0], p2[0], p3[0])), r1(f(p0[1], p1[1], p2[1], p3[1]))]);
    }
  }
  return out;
}

/** A lofted body: width sections top to bottom (`cx` default `o.cx`), joined by a smooth outline. */
export function loft(sections: { y: number; w: number; cx?: number }[], o: { cx?: number; mat?: Mat; name?: string; shade?: Spec['shade'] } = {}): Spec {
  if (sections.length < 2) throw new Error('loft: needs two sections or more');
  const c = (s: { cx?: number }) => s.cx ?? o.cx ?? 0;
  const left: Pt[] = sections.map(s => [c(s) - s.w / 2, s.y]), right: Pt[] = sections.map(s => [c(s) + s.w / 2, s.y]).reverse() as Pt[];
  return { type: 'poly', name: o.name ?? 'torso', pts: smoothRing([...left, ...right]), ...mo(o.mat), shade: o.shade ?? 'normal' };
}

/** A neck: a column from the head (`top`) to the chest (`base`) that widens into the chest without a notch. */
export function neck(top: Pt, base: Pt, o: { w: number; w1?: number; mat?: Mat; name?: string } ): Spec {
  const w1 = o.w1 ?? o.w * 1.6;
  return { type: 'smooth', name: o.name ?? 'neck', r: Math.max(1, o.w * 0.4), ...mo(o.mat), shade: 'cyl', axis: 'y', shapes: [
    { type: 'capsule', a: top, b: base, r: o.w / 2, r1: w1 / 2 },
    { type: 'ellipse', cx: base[0], cy: base[1], rx: w1 * 0.75, ry: Math.max(1, w1 * 0.3) },
  ] };
}

/**
 * A wing membrane from `root` through bone tips (leading edge first): the trailing edge between neighbouring tips is
 * pulled toward the root by `sag` (0–0.6) of their distance, the scallops a bat's or dragon's wing has.
 */
export function membrane(root: Pt, tips: Pt[], o: { sag?: number; mat?: Mat; name?: string } = {}): Spec {
  if (tips.length < 2) throw new Error('membrane: needs two bone tips or more');
  const sag = Math.max(0, Math.min(0.6, o.sag ?? 0.3)), pts: Pt[] = [root, tips[0]];
  for (let i = 1; i < tips.length; i++) {
    const a = tips[i - 1], b = tips[i], m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const toRoot = Math.hypot(root[0] - m[0], root[1] - m[1]) || 1, pull = Math.min(sag * d, toRoot * 0.8);
    pts.push([r1(m[0] + ((root[0] - m[0]) / toRoot) * pull), r1(m[1] + ((root[1] - m[1]) / toRoot) * pull)], b);
  }
  return { type: 'poly', name: o.name ?? 'membrane', pts, ...mo(o.mat), shade: 'flat', band: 1 };
}

/**
 * A cloth panel hanging from `a` and `b` (a cape from the shoulders, a tabard from the belt): `length` px down, the hem
 * `flare` (share of the top width) wider, swung `sway` px sideways (pass `Math.sin(2π t)·k` to animate it), with a
 * curved hem `sag` px deep.
 */
export function cloth(a: Pt, b: Pt, length: number, o: { flare?: number; sway?: number; sag?: number; mat?: Mat; name?: string } = {}): Spec {
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]), fl = (o.flare ?? 0.25) * w / 2, sw = o.sway ?? 0, sag = o.sag ?? Math.max(1, length * 0.08);
  const bl: Pt = [a[0] - fl + sw, a[1] + length], br: Pt = [b[0] + fl + sw, b[1] + length], mid: Pt = [(bl[0] + br[0]) / 2, (bl[1] + br[1]) / 2 + sag];
  const f = (p: Pt) => `${r1(p[0])} ${r1(p[1])}`;
  return { type: 'path', name: o.name ?? 'cloth', d: `M${f(a)} L${f(b)} Q${f([b[0] + fl * 0.3 + sw * 0.5, b[1] + length * 0.5])} ${f(br)} Q${f(mid)} ${f(bl)} Q${f([a[0] - fl * 0.3 + sw * 0.5, a[1] + length * 0.5])} ${f(a)} Z`, ...mo(o.mat), shade: 'normal' };
}

export const HEAD_PRESETS = ['round', 'long', 'beast'] as const;
export type HeadPreset = (typeof HEAD_PRESETS)[number];

/** A head from a preset, `h` px tall with its top at `top`: round (a sphere), long (an egg, narrow chin), beast (a skull and a snout toward `sx`). */
export function head(preset: HeadPreset, cx: number, top: number, h: number, o: { w?: number; sx?: number; mat?: Mat; name?: string } = {}): Spec {
  const w = o.w ?? h * 0.9, sx = o.sx ?? 0, name = o.name ?? 'head';
  if (preset === 'round') return { type: 'ellipse', name, cx, cy: top + h / 2, rx: w / 2, ry: h / 2, ...mo(o.mat), shade: 'sphere' };
  if (preset === 'long') return { type: 'poly', name, pts: smoothRing([[cx, top], [cx + w / 2, top + h * 0.35], [cx + w * 0.3, top + h * 0.85], [cx, top + h], [cx - w * 0.3, top + h * 0.85], [cx - w / 2, top + h * 0.35]]), ...mo(o.mat), shade: 'sphere' };
  if (preset === 'beast') return { type: 'smooth', name, r: Math.max(1, h * 0.15), ...mo(o.mat), shade: 'sphere', shapes: [
    { type: 'ellipse', cx, cy: top + h * 0.42, rx: w * 0.45, ry: h * 0.42 },
    { type: 'capsule', a: [cx, top + h * 0.6], b: [cx + (sx || 1) * w * 0.55, top + h * 0.72], r: h * 0.22, r1: h * 0.16 },
  ] };
  throw new Error(`head: preset must be one of ${HEAD_PRESETS.join(', ')}`);
}

export const ATTACHMENTS = ['blade', 'staff', 'shield', 'pouch', 'quiver', 'plume', 'hat', 'head'] as const;
export type AttachmentKind = (typeof ATTACHMENTS)[number];
const DEFAULT_MAT: Record<AttachmentKind, string> = { blade: 'metal', staff: 'wood', shield: 'metal', pouch: 'leather', quiver: 'leather', plume: 'accent', hat: 'cloth', head: 'skin' };

export interface AttachOptions {
  /** The body's drawn height in px (sizes scale with it; default 30). */
  size?: number;
  /** Degrees, 0 = up, 90 = toward +x (clockwise): a blade or staff's direction, a quiver's lean. */
  angle?: number;
  /** The facing's side, -1 or 1: which way a shield, plume or snout points. */
  sx?: number;
  /** Draw it behind the body (from the back, the far hand). */
  behind?: boolean;
  /** Material (ramp, ramp name or direction material); default by kind. */
  mat?: Mat;
  /** A second material: guard, boss, orb, band, fletching (default `accent`, a staff's orb `glow`). */
  trim?: Mat;
  name?: string;
}

/**
 * A held or worn object on an anchor point (`rig.anchors(pose).hand`, `.head`, …): it moves with the facing and the
 * animation because the anchor does. Sizes follow `size` (the body's height), so one call serves 16 to 64 px sprites.
 */
export function attach(kind: AttachmentKind, at: Pt, o: AttachOptions = {}): Spec {
  if (!(ATTACHMENTS as readonly string[]).includes(kind)) throw new Error(`attach: kind must be one of ${ATTACHMENTS.join(', ')}`);
  const u = (o.size ?? 30) / 30, a = ((o.angle ?? 0) * Math.PI) / 180, d: Pt = [Math.sin(a), -Math.cos(a)], n: Pt = [-d[1], d[0]], sx = o.sx ?? 1;
  const mat = o.mat ?? DEFAULT_MAT[kind], trim = o.trim ?? (kind === 'staff' ? 'glow' : 'accent');
  const P = (k: number, m = 0): Pt => [r1(at[0] + d[0] * k + n[0] * m), r1(at[1] + d[1] * k + n[1] * m)];
  const px = (v: number) => Math.max(1, v * u);
  let children: Spec[];
  switch (kind) {
    case 'blade': {
      const L = 15 * u, hw = Math.max(0.6, 1.1 * u), g = px(1.4);
      children = [
        { type: 'poly', pts: [P(g, -hw), P(L - 3 * u, -hw), P(L, 0), P(L - 3 * u, hw), P(g, hw)], mat, shade: 'bevel' },
        { type: 'poly', pts: [P(0, -2.5 * u), P(g, -2.5 * u), P(g, 2.5 * u), P(0, 2.5 * u)], mat: trim, shade: 'flat', band: 1 },
      ];
      break;
    }
    case 'staff': children = [
      { type: 'capsule', a: P(-14 * u), b: P(12 * u), r: Math.max(0.5, 0.75 * u), mat, shade: 'cyl' },
      { type: 'circle', cx: P(13 * u)[0], cy: P(13 * u)[1], r: px(2), mat: trim, shade: 'sphere' },
    ]; break;
    case 'shield': children = [
      { type: 'ellipse', cx: at[0] + sx * u, cy: at[1], rx: px(4.5), ry: px(5.5), mat, shade: 'sphere' },
      { type: 'circle', cx: at[0] + sx * u, cy: at[1], r: Math.max(0.6, 1.2 * u), mat: trim, shade: 'flat', band: 0 },
    ]; break;
    case 'pouch': children = [{ type: 'rect', x: at[0] - 1.5 * u, y: at[1], w: px(3), h: px(3), mat, shade: 'normal', round: u }]; break;
    case 'quiver': children = [
      { type: 'capsule', a: P(-6 * u), b: P(6 * u), r: px(1.5), mat, shade: 'cyl' },
      { type: 'poly', pts: [P(6 * u, -1.5 * u), P(9 * u, -0.5 * u), P(9 * u, 0.5 * u), P(6 * u, 1.5 * u)], mat: trim, shade: 'flat', band: 1 },
    ]; break;
    case 'plume': children = [{ type: 'tube', pts: [at, [at[0] + sx * 2 * u, at[1] - 4 * u], [at[0] + sx * 5 * u, at[1] - 5 * u]], w: px(2.2), w1: Math.max(0.5, 0.6 * u), mat, shade: 'flat', band: 1 }]; break;
    case 'hat': children = [
      { type: 'ellipse', cx: at[0], cy: at[1], rx: px(6), ry: px(1.2), mat, shade: 'flat', band: 2 },
      { type: 'rect', x: at[0] - 3.5 * u, y: at[1] - 5 * u, w: px(7), h: px(5), mat, shade: 'normal', round: u },
      { type: 'rect', x: at[0] - 3.5 * u, y: at[1] - 1.8 * u, w: px(7), h: px(1), mat: trim, shade: 'flat', band: 1 },
    ]; break;
    case 'head': children = [head('round', at[0], at[1] - 4 * u, 8 * u, { mat })]; break;
  }
  return { type: 'group', name: o.name ?? kind, underlay: true, ...(o.behind && { z: -5 }), children: children! };
}
