/** Square and hex (flat-top, odd columns shifted down) grid geometry over a `cols × rows` map, in map units. */
import type { MapSpec } from './spec.ts';
import { clipSegment, type ClipRect } from './clip.ts';

export interface GridCell { x: number; y: number; name: string }

const letters = (n: number): string => { let s = ''; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const two = (n: number) => String(n).padStart(2, '0');

/** Grid line path data (map units × k) and the named cells whose centre lies on the map. */
export function gridGeometry(spec: Pick<MapSpec, 'cols' | 'rows' | 'grid'>, k = 1, clip?: ClipRect): { d: string; cells: GridCell[] } {
  const { cols: W, rows: H } = spec, s = spec.grid.size, f = (v: number) => (Math.round(v * k * 10) / 10).toString();
  const cells: GridCell[] = [];
  let d = '';
  if (clip) {
    // a cropped render draws only the grid lines near the window: clip each line to the clip rectangle
    const [cx0, cy0, cx1, cy1] = clip, edge = (x1: number, y1: number, x2: number, y2: number) => {
      const c = clipSegment(x1, y1, x2, y2, clip);
      if (c) d += `M${f(c[0])} ${f(c[1])}L${f(c[2])} ${f(c[3])}`;
    };
    if (spec.grid.type === 'square') {
      for (let x = 0; x <= W + 1e-9; x += s) edge(x, 0, x, H);
      for (let y = 0; y <= H + 1e-9; y += s) edge(0, y, W, y);
      for (let c = 0; (c + 0.5) * s < W; c++) for (let r = 0; (r + 0.5) * s < H; r++) {
        const x = (c + 0.5) * s, y = (r + 0.5) * s;
        if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1) cells.push({ x, y, name: `${letters(c)}${r + 1}` });
      }
    } else if (spec.grid.type === 'hex') {
      const R = s / Math.sqrt(3);
      for (let c = 0; c * 1.5 * R - R < W; c++) for (let r = -1; r * s - s < H; r++) {
        const cx = R + c * 1.5 * R, cy = s / 2 + r * s + (c % 2 ? s / 2 : 0);
        if (cx + R < cx0 || cx - R > cx1 || cy + R < cy0 || cy - R > cy1) continue;
        const P = (a: number): [number, number] => [cx + R * Math.cos((a * Math.PI) / 3), cy + R * Math.sin((a * Math.PI) / 3)];
        for (let a = 0; a < 6; a++) { const p = P(a), q = P(a + 1); edge(p[0], p[1], q[0], q[1]); }
        if (r >= 0 && cx < W && cy < H && cx > 0 && cy > 0 && cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1) cells.push({ x: cx, y: cy, name: `${two(c + 1)}${two(r + 1)}` });
      }
    }
    return { d, cells };
  }
  if (spec.grid.type === 'square') {
    for (let x = 0; x <= W + 1e-9; x += s) d += `M${f(x)} 0V${f(H)}`;
    for (let y = 0; y <= H + 1e-9; y += s) d += `M0 ${f(y)}H${f(W)}`;
    for (let c = 0; (c + 0.5) * s < W; c++) for (let r = 0; (r + 0.5) * s < H; r++) cells.push({ x: (c + 0.5) * s, y: (r + 0.5) * s, name: `${letters(c)}${r + 1}` });
  } else if (spec.grid.type === 'hex') {
    const R = s / Math.sqrt(3);
    for (let c = 0; c * 1.5 * R - R < W; c++) for (let r = -1; r * s - s < H; r++) {
      const cx = R + c * 1.5 * R, cy = s / 2 + r * s + (c % 2 ? s / 2 : 0);
      // whole hexagons in one path: shared edges overlap but one stroked path never darkens where it overlaps itself
      const P = (a: number) => `${f(cx + R * Math.cos((a * Math.PI) / 3))} ${f(cy + R * Math.sin((a * Math.PI) / 3))}`;
      d += `M${P(0)}L${P(1)}L${P(2)}L${P(3)}L${P(4)}L${P(5)}Z`;
      if (r >= 0 && cx < W && cy < H && cx > 0 && cy > 0) cells.push({ x: cx, y: cy, name: `${two(c + 1)}${two(r + 1)}` });
    }
  }
  return { d, cells };
}
