# Reference sheets and the review leftovers (December 2026, Phase 4)

## 1. `artgen refsheet <id> [--version v] [--images a.png,b.png]`

One picture that the maker and the blind reviewer both read before they start. A script builds it, with no model:

- **Size row**: the direction's anchors and the asset's blockout (`base.v1`, or `--version`) on one ground line, at 1x
  and at 3x. It uses the roster's lineup, so heights compare the way the roster and the size gate measure them.
- **Title**: the brief's `reads` line, what must read at game size ("three heads", "blades in both hands"), set with
  `brief add --reads "…"`. A brief without one falls back to its `notes`.
- **References**: the brief's `refs` and any `--images` (PNG paths under `art/`), in the review sheet's references row.

It writes `<asset>/out/refsheet.png` and adds no ledger entry: it is a view, like `lineup`. An image costs a maker about
1k to 2k tokens to read (estimate), small against a 45k spawn.

### `make` builds it and names it in the packet

For every brief with a `reads` line or reference images, `make` builds `out/refsheet.png` before it hands out the next
step and rebuilds it when it is older than `briefs.yaml`, the version it shows or a reference image. The path goes in the
work packet (`refsheet`) of every maker step and blind re-score, and in `next.refsheet` without `--parallel`; the text
output says `read <path> first`. A brief with neither gets no sheet (nothing on it would say what must read).

## 2. Gate-aware `selout` and `rim` (review item 8)

Under a dark outer line, the finish ops `px.outline.selout` and `px.light.rim` could turn a passing `line` or `light`
check into a failure: selout recolours outline pixels, so the dark line drops under `lineMin`, and the darkened lit
edges count against `light`. Each op now writes only the longest prefix of its pixels that keeps both checks passing
on the cell, measured by the conformance gate itself. `{ force: true }` writes them all, as before. Checks that were
already failing do not stop the op.

## 3. The at-the-bar warning (review item 9)

`approve` warns when four or more assets are approved and more than half of them scored exactly `review.approveMin`.
It uses the blind score where there is one. In megadungeon, 62 % of shipped assets sat at exactly 6.5. That pattern
means the bar is reached by retrying through score noise, not by better art, so after two attempts change the approach.
The warning goes into the approval's `warnings`, like the other rev 9 notes. The function is `atTheBar` (w2.ts).

## 4. Tests

- `artgen-cli/src/refsheet.test.ts`: the sheet and `atTheBar`
- `artgen-core/src/scene/t2.test.ts`: gate-aware selout and rim

## 5. Not done

The design's A/B test still needs maker runs and blind reviewers: do makers with the sheet score higher, on six assets?
