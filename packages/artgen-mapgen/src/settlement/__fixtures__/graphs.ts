/**
 * Settlement graphs for the tests of `settlement layout` (R8). `TOWN`: a walled village of fourteen buildings on three
 * streets with three gates. `DRIFTED_STREETS`: setting_builder's region A block A.a (The Drifted Streets, a WILD ruin), from
 * its Locations, Dressing and Connections tables at 940fdb9: each location at its bearing and distance from the statues
 * (A.1, the way in) in 10 ft cells, the dry canal A.8 as a street, and A.9 thirty yards south-south-west of A.2. Its spike
 * (`plans/visual-design/spike-settlement.md`) found `dungeon layout` packs these within 300 ft; here they hold 360 to 990 ft.
 */
import type { SettlementGraph } from '../graph.ts';

export const TOWN: SettlementGraph = {"id": "town", "kind": "village", "title": "Test town", "buildings": [{"id": "inn", "kind": "inn", "w": 8, "h": 6}, {"id": "smithy", "kind": "smithy", "w": 5, "h": 4}, {"id": "h1", "w": 4, "h": 4}, {"id": "h2", "w": 4, "h": 5}, {"id": "h3", "w": 5, "h": 4}, {"id": "h4", "w": 4, "h": 4}, {"id": "shop", "kind": "shop", "w": 5, "h": 4}, {"id": "temple", "kind": "temple", "w": 8, "h": 12, "turns": true}, {"id": "h5", "w": 4, "h": 4}, {"id": "h6", "w": 5, "h": 5}, {"id": "market", "kind": "market", "w": 12, "h": 10}, {"id": "barn", "kind": "barn", "w": 8, "h": 6}, {"id": "h7", "w": 4, "h": 4}, {"id": "h8", "w": 4, "h": 4}], "gates": [{"id": "north", "bearing": 0, "kind": "gatehouse", "label": "North gate"}, {"id": "south", "bearing": 180}, {"id": "east", "bearing": 90, "kind": "postern"}], "streets": [{"id": "high", "kind": "street", "from": {"gate": "north"}, "to": {"gate": "south"}, "past": ["inn", "h1", "smithy", "h2", "market", "h3", "shop", "h4"], "label": "High Street"}, {"id": "lane", "kind": "lane", "from": {"street": "high"}, "to": {"gate": "east"}, "past": ["temple", "h5", "h6"]}, {"id": "back", "kind": "alley", "from": {"street": "high"}, "past": ["barn", "h7", "h8"]}], "ties": [{"a": "market", "b": "temple", "distance": 18}], "wall": {"kind": "palisade", "gap": 3}, "spacing": {"gap": 2, "least": 1, "setback": 1}};

export const DRIFTED_STREETS: SettlementGraph = {"id": "A-a", "kind": "town", "title": "The Drifted Streets", "ground": "sand", "scale": {"perCell": 10, "unit": "ft"}, "buildings": [{"id": "A.1", "kind": "ruin", "w": 4, "h": 4, "at": {"x": -2, "y": -2}, "label": "A.1"}, {"id": "A.2", "kind": "ruin", "w": 3, "h": 2.5}, {"id": "A.3", "kind": "ruin", "shape": "circle", "w": 4, "h": 4}, {"id": "A.4", "kind": "market", "w": 9, "h": 7}, {"id": "A.5", "kind": "ruin", "w": 12, "h": 2.5, "turns": true}, {"id": "A.6", "kind": "temple", "w": 10, "h": 5, "turns": true}, {"id": "A.7", "kind": "yard", "w": 7, "h": 6}, {"id": "A.9", "kind": "ruin", "w": 2, "h": 1.5}], "streets": [{"id": "A.8", "kind": "street", "width": 2, "past": [{"id": "A.3", "side": "right"}], "to": {"building": "A.1"}, "label": "A.8 The Dry Canal"}], "ties": [{"a": "A.1", "b": "A.2", "bearing": 225, "distance": 36}, {"a": "A.1", "b": "A.3", "bearing": 315, "distance": 60}, {"a": "A.1", "b": "A.4", "bearing": 90, "distance": 54}, {"a": "A.1", "b": "A.5", "bearing": 0, "distance": 90}, {"a": "A.1", "b": "A.6", "bearing": 135, "distance": 75}, {"a": "A.1", "b": "A.7", "bearing": 180, "distance": 99}, {"a": "A.2", "b": "A.9", "bearing": 202.5, "distance": 9}], "spacing": {"gap": 6, "least": 1, "setback": 1}, "wall": false};

/** A palisaded village on one street (issues #111, #112): seven houses, an inn, a market and a hall, with a boatyard outside the wall. */
export const OAKFORD: SettlementGraph = {
  id: 'oakford', kind: 'village', ground: 'grass', scale: { perCell: 5, unit: 'ft' },
  buildings: [
    { id: 'hall', kind: 'manor', w: 8, h: 8 }, { id: 'market', kind: 'market', w: 14, h: 10 }, { id: 'inn', kind: 'inn', w: 8, h: 5 },
    ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'].map(id => ({ id, w: 6, h: 5 })), { id: 'boatyard', kind: 'warehouse', w: 10, h: 8, outside: true },
  ],
  gates: [{ id: 'north', bearing: 0, road: false }, { id: 'south', bearing: 180, road: false }],
  streets: [{ id: 'high', from: { gate: 'north' }, to: { gate: 'south' }, past: ['market', 'inn', 'hall', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'] }],
  wall: { kind: 'palisade', shape: 'hull' },
};
