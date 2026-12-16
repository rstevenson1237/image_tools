/** Cutting map geometry to the crop window (with a margin), so a cropped render's paths stay inside the canvas. */
export type ClipRect = [number, number, number, number]; // x0, y0, x1, y1 in map units

/** A segment cut to a rectangle (Liang–Barsky); null when it lies wholly outside. */
export function clipSegment(x0: number, y0: number, x1: number, y1: number, r: ClipRect): [number, number, number, number] | null {
  const dx = x1 - x0, dy = y1 - y0, p = [-dx, dx, -dy, dy], q = [x0 - r[0], r[2] - x0, y0 - r[1], r[3] - y0];
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; }
    else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
      else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
  }
  return t0 === 0 && t1 === 1 ? [x0, y0, x1, y1] : [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

/** A closed ring cut to a rectangle (Sutherland–Hodgman: the rectangle is convex, so concave rings cut cleanly). */
export function clipRing(pts: number[], [x0, y0, x1, y1]: ClipRect): number[] {
  let p: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) p.push([pts[i], pts[i + 1]]);
  const edges: [(q: [number, number]) => boolean, (a: [number, number], b: [number, number]) => [number, number]][] = [
    [q => q[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [q => q[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [q => q[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [q => q[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  for (const [inside, cut] of edges) {
    const out: [number, number][] = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i];
      if (inside(b)) { if (!inside(a)) out.push(cut(a, b)); out.push(b); }
      else if (inside(a)) out.push(cut(a, b));
    }
    p = out;
    if (!p.length) return [];
  }
  return p.length >= 3 ? p.flat() : [];
}

/** A polyline cut to a rectangle: the runs of its pieces that lie inside. */
export function clipRuns(pts: number[], closed: boolean, r: ClipRect): number[][] {
  const runs: number[][] = [], n = pts.length / 2;
  let cur: number[] | null = null;
  const seg = (ax: number, ay: number, bx: number, by: number) => {
    const c = clipSegment(ax, ay, bx, by, r);
    if (!c) { if (cur) { runs.push(cur); cur = null; } return; }
    if (cur && Math.abs(cur[cur.length - 2] - c[0]) < 1e-9 && Math.abs(cur[cur.length - 1] - c[1]) < 1e-9) cur.push(c[2], c[3]);
    else { if (cur) runs.push(cur); cur = [c[0], c[1], c[2], c[3]]; }
  };
  for (let i = 1; i < n; i++) seg(pts[(i - 1) * 2], pts[(i - 1) * 2 + 1], pts[i * 2], pts[i * 2 + 1]);
  if (closed && n > 1) seg(pts[(n - 1) * 2], pts[(n - 1) * 2 + 1], pts[0], pts[1]);
  if (cur) runs.push(cur);
  return runs.filter(a => a.length >= 4);
}
