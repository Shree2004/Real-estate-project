import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bounds, contains, liftOf, type Item, type LayoutRoom, type Opening, type Pt, type UnitLayout } from '@re/shared';
import { OWN_UV, type MatKey } from './materials';

/**
 * The whole home built in 3D for standing inside it, from its layout (feet) and the
 * sample-flat brief: walls with real door, window and balcony openings, tiled floors, a
 * flat white ceiling with recessed spots, and every room furnished and finished as the
 * brief describes it wall by wall. Plan x is x, plan y is z, y is up; feet throughout.
 *
 * Static pieces are merged into one mesh per material, so the home draws in a few dozen
 * calls; ceiling fans come back separately so they can turn.
 */

export const CEIL = 9.5;
const DOOR_H = 7;
const HEAD = 7.25;

export type Style = 'master' | 'b2' | 'b3' | 'living' | 'dining' | 'hall' | 'foyer' | 'kitchen' | 'utility' | 'masterBath' | 'bath' | 'balcony';

/** Which of the brief's rooms a layout room is. */
export function styleOf(r: LayoutRoom): Style {
  const n = r.name.toLowerCase();
  if (r.kind === 'outdoor') return 'balcony';
  if (/master bed/.test(n)) return 'master';
  if (/bedroom 3/.test(n)) return 'b3';
  if (r.kind === 'bedroom') return 'b2';
  if (/master (toilet|bath)/.test(n) || n === 'toilet') return 'masterBath';
  if (r.kind === 'bath') return 'bath';
  if (/utility/.test(n)) return 'utility';
  if (/kitchen/.test(n)) return 'kitchen';
  if (/dining/.test(n)) return 'dining';
  if (/living/.test(n)) return 'living';
  if (/foyer/.test(n)) return 'foyer';
  return 'hall';
}

const WET: Style[] = ['masterBath', 'bath', 'utility', 'balcony'];

// ---------------------------------------------------------------- kit

/** Texture coordinates in feet, laid flat on whichever face each vertex faces. */
function feetUV(g: THREE.BufferGeometry) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const tmp = new THREE.Matrix4();
const euler = new THREE.Euler();

class Kit {
  /** Pieces by what they belong to (a room's shell, an opening, a piece of furniture) and material. */
  buckets = new Map<string, { tag: string; key: MatKey; list: THREE.BufferGeometry[] }>();
  tag = 'shell';
  m = new THREE.Matrix4();
  private stack: THREE.Matrix4[] = [];

  push(mm: THREE.Matrix4) {
    this.stack.push(this.m.clone());
    this.m.multiply(mm);
  }
  pop() {
    this.m = this.stack.pop()!;
  }
  add(key: MatKey, g: THREE.BufferGeometry, keepUV = false) {
    if (!keepUV && !OWN_UV.includes(key)) feetUV(g);
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv') g.deleteAttribute(a);
    g.clearGroups();
    g.applyMatrix4(this.m);
    const id = `${this.tag}|${key}`;
    const b = this.buckets.get(id) ?? { tag: this.tag, key, list: [] };
    b.list.push(g);
    this.buckets.set(id, b);
  }
  /** A box with its bottom at y, centred on x and z; turned about its centre. */
  box(key: MatKey, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, rx = 0, rz = 0) {
    if (w <= 0 || h <= 0 || d <= 0) return;
    const g = new THREE.BoxGeometry(w, h, d);
    feetUV(g);
    g.applyMatrix4(tmp.makeRotationFromEuler(euler.set(rx, ry, rz)));
    g.translate(x, y + h / 2, z);
    this.add(key, g, true);
  }
  /** An upright slab from corner to corner, d thick from z; its pattern runs on from one slab to the next. */
  slab(key: MatKey, x0: number, x1: number, y0: number, y1: number, z: number, d: number) {
    if (x1 <= x0 || y1 <= y0) return;
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, z + d / 2);
    feetUV(g);
    this.add(key, g, true);
  }
  /** An upright cylinder (or cone) with its bottom at y. */
  cyl(key: MatKey, x: number, y: number, z: number, rTop: number, rBot: number, h: number, seg = 20) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    feetUV(g);
    g.translate(x, y + h / 2, z);
    this.add(key, g, true);
  }
  /** A round plate or rod centred at (x, y, z), its axis along x, y or z. */
  disc(key: MatKey, x: number, y: number, z: number, r: number, t: number, axis: 'x' | 'y' | 'z', seg = 24) {
    const g = new THREE.CylinderGeometry(r, r, t, seg);
    feetUV(g);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    this.add(key, g, true);
  }
  /** An ellipsoid centred at (x, y, z). */
  ball(key: MatKey, x: number, y: number, z: number, rx: number, ry: number, rz: number, seg = 12, turn = 0, tilt = 0) {
    const g = new THREE.SphereGeometry(1, seg, Math.max(6, seg * 0.6));
    g.scale(rx, ry, rz);
    feetUV(g);
    g.rotateX(tilt);
    g.rotateY(turn);
    g.translate(x, y, z);
    this.add(key, g, true);
  }
  /** A flat four-cornered face, corners in order round it, with its own texture coordinates. */
  quad(key: MatKey, c: THREE.Vector3[], uv: [number, number][], n: THREE.Vector3) {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        c.flatMap((v) => [v.x, v.y, v.z]),
        3,
      ),
    );
    g.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(
        [0, 1, 2, 3].flatMap(() => [n.x, n.y, n.z]),
        3,
      ),
    );
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.add(key, g, true);
  }
}

const at = (x: number, y: number, z: number, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);

// ---------------------------------------------------------------- plan geometry

/** Where an opening lies along the edge p→q, if it does: [from, to] in feet along it. */
function along(o: Opening, p: Pt, q: Pt): [number, number] | null {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const L = Math.hypot(dx, dy);
  if (L < 0.01) return null;
  const ux = dx / L;
  const uy = dy / L;
  const off = (t: Pt) => Math.abs((t[0] - p[0]) * uy - (t[1] - p[1]) * ux);
  if (off(o.a) > 0.2 || off(o.b) > 0.2) return null;
  const s = (t: Pt) => (t[0] - p[0]) * ux + (t[1] - p[1]) * uy;
  const s0 = Math.max(0, Math.min(s(o.a), s(o.b)));
  const s1 = Math.min(L, Math.max(s(o.a), s(o.b)));
  return s1 - s0 > 0.2 ? [s0, s1] : null;
}

/** The normal of the edge p→q pointing into the room. */
function inward(room: LayoutRoom, p: Pt, q: Pt): Pt {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const n: Pt = [-(q[1] - p[1]) / L, (q[0] - p[0]) / L];
  const m: Pt = [(p[0] + q[0]) / 2 + n[0] * 0.3, (p[1] + q[1]) / 2 + n[1] * 0.3];
  return contains(room.outline, m) ? n : [-n[0], -n[1]];
}

const edges = (pts: Pt[]) => pts.map((p, i) => [p, pts[(i + 1) % pts.length]] as [Pt, Pt]);

/**
 * A frame on an opening (or any edge piece): x runs along it from 0 to its length, z points
 * into the room on side n, y is up. Kept right-handed so faces show the right way.
 */
function frameOn(a: Pt, b: Pt, n: Pt) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let u: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  let o = a;
  // x × y must be z: (ux, 0, uz) × (0, 1, 0) = (−uz, 0, ux).
  if (Math.abs(-u[1] - n[0]) + Math.abs(u[0] - n[1]) > 0.5) {
    u = [-u[0], -u[1]];
    o = b;
  }
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(u[0], 0, u[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(n[0], 0, n[1])).setPosition(o[0], 0, o[1]);
  return { m, len };
}

// ---------------------------------------------------------------- the home

export interface Fan {
  x: number;
  z: number;
  wood: boolean;
}

export interface BuiltHome {
  meshes: { key: MatKey; geo: THREE.BufferGeometry }[];
  fans: Fan[];
  /** Where each place's ceiling lights are, for lighting the room you stand in. */
  lights: Pt[][];
}

export function buildHome(l: UnitLayout): BuiltHome {
  const { kit, fans, lights } = assemble(l);
  // One mesh per material for the live view.
  const byKey = new Map<MatKey, THREE.BufferGeometry[]>();
  for (const b of kit.buckets.values()) byKey.set(b.key, [...(byKey.get(b.key) ?? []), ...b.list]);
  const meshes = [...byKey.entries()].map(([key, list]) => ({ key, geo: mergeGeometries(list, false)! }));
  return { meshes, fans, lights };
}

/**
 * The home in parts, for rendering it offline: each room's shell, each opening and each
 * piece of furniture on its own, split by material. Tags: `shell:<room>`, `opening:<i>`,
 * `item:<i>:<kind>`.
 */
export function buildHomeParts(l: UnitLayout): {
  parts: { tag: string; key: MatKey; geo: THREE.BufferGeometry }[];
  fans: Fan[];
  lights: Pt[][];
  /** For each door (by opening index), the space its open leaf stands in. */
  leafIn: Record<number, number>;
} {
  const { kit, fans, lights, leafIn } = assemble(l);
  const parts = [...kit.buckets.values()].map((b) => ({ tag: b.tag, key: b.key, geo: mergeGeometries(b.list, false)! }));
  return { parts, fans, lights, leafIn };
}

function assemble(l: UnitLayout) {
  const kit = new Kit();
  const fans: Fan[] = [];
  const lights: Pt[][] = [];
  const spaces = [...l.rooms, ...l.outdoor];
  const styles = spaces.map(styleOf);
  const roomAt = (p: Pt) => spaces.findIndex((r) => contains(r.outline, p));
  const items = (l.furniture ?? []).map((it) => ({
    it,
    room: roomAt([it.x + it.w / 2, it.y + it.d / 2]),
  }));

  // Which rooms each opening joins.
  const beside = l.openings.map((o) => spaces.map((r, i) => (edges(r.outline).some(([p, q]) => along(o, p, q)) ? i : -1)).filter((i) => i >= 0));

  // Open passages that meet at an end are one open space: full height, with no post where they join.
  const opens = l.openings.filter((o) => o.kind === 'open');
  const meets = (o: Opening, [x, y]: Pt) => opens.some((q) => q !== o && [q.a, q.b].some(([u, v]) => Math.hypot(u - x, v - y) < 0.1));
  const wide = (o: Opening) => Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) >= 5.5 || meets(o, o.a) || meets(o, o.b);

  /** Window sill and head: higher in bathrooms and kitchens, and over a bed's headboard. */
  const sillOf = (o: Opening, oi: number): [number, number] => {
    const st = styles[beside[oi][0]] ?? 'hall';
    if (st === 'bath' || st === 'masterBath') return [5.2, 7];
    if (st === 'kitchen' || st === 'utility') return [3.6, HEAD];
    const behindBed = items.some(({ it }) => {
      if (it.kind !== 'bed') return false;
      const e = backEdge(it);
      return !!along(o, e[0], e[1]) || !!along({ ...o, a: e[0], b: e[1] }, o.a, o.b);
    });
    return behindBed ? [4.6, HEAD] : [2.25, HEAD];
  };
  const holeOf = (o: Opening, oi: number): [number, number] => {
    if (o.kind === 'door' || o.kind === 'entry') return [0, DOOR_H];
    if (o.kind === 'open') return wide(o) ? [0, CEIL] : [0, 7.5];
    if (o.kind === 'slider') return [0, 7.5];
    return sillOf(o, oi);
  };

  // ---- shells
  spaces.forEach((room, ri) => {
    kit.tag = `shell:${ri}`;
    const st = styles[ri];
    const outdoor = st === 'balcony';
    const B = bounds(room.outline);

    // Floor and ceiling.
    const shape = (flip: number) => new THREE.Shape(room.outline.map(([x, y]) => new THREE.Vector2(x, flip * y)));
    const floor = new THREE.ShapeGeometry(shape(-1));
    floor.rotateX(-Math.PI / 2);
    kit.add(WET.includes(st) ? 'antiSkid' : 'floor', floor);
    const ceil = new THREE.ShapeGeometry(shape(1));
    ceil.rotateX(Math.PI / 2);
    ceil.translate(0, CEIL, 0);
    kit.add('ceiling', ceil);

    // Recessed spots, about four feet apart.
    const nx = Math.max(1, Math.round((B.w - 1) / 4.2));
    const nz = Math.max(1, Math.round((B.h - 1) / 4.2));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const x = B.x + (B.w * (i + 0.5)) / nx;
        const z = B.y + (B.h * (j + 0.5)) / nz;
        if (!contains(room.outline, [x, z])) continue;
        kit.disc('aluminium', x, CEIL - 0.012, z, 0.24, 0.02, 'y');
        kit.disc('lamp', x, CEIL - 0.026, z, 0.17, 0.02, 'y');
      }

    // Walls, edge by edge, with their openings cut out.
    const homeEdge = outdoor ? edges(room.outline).findIndex(([p, q]) => l.openings.some((o) => (o.kind === 'slider' || o.kind === 'door' || o.kind === 'open') && along(o, p, q))) : -1;
    edges(room.outline).forEach(([p, q], ei) => {
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 0.05) return;
      const n = inward(room, p, q);
      const u: Pt = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
      if (outdoor && homeEdge >= 0) {
        const opposite = Math.abs(ei - homeEdge) === 2;
        if (opposite) return railing(kit, p, q, n);
      }
      const holes: { s0: number; s1: number; y0: number; y1: number }[] = [];
      l.openings.forEach((o, oi) => {
        const s = along(o, p, q);
        if (!s) return;
        const [y0, y1] = holeOf(o, oi);
        holes.push({ s0: s[0], s1: s[1], y0, y1 });
      });
      const cuts = [...new Set([0, L, ...holes.flatMap((h) => [h.s0, h.s1])])].sort((a, b) => a - b);
      const mat: MatKey = st === 'masterBath' ? 'stoneBeige' : st === 'bath' ? 'bandTile' : 'paint';
      const N = new THREE.Vector3(n[0], 0, n[1]);
      // (ux,0,uz) × up = (−uz,0,ux): if that is the inward normal, corners go round as listed.
      const ccw = Math.abs(-u[1] - n[0]) + Math.abs(u[0] - n[1]) < 0.5;
      const P = (s: number, y: number, off = 0) => new THREE.Vector3(p[0] + u[0] * s + n[0] * off, y, p[1] + u[1] * s + n[1] * off);
      const face = (key: MatKey, s0: number, s1: number, y0: number, y1: number, off = 0) => {
        const c = [P(s0, y0, off), P(s1, y0, off), P(s1, y1, off), P(s0, y1, off)];
        const t: [number, number][] = [
          [s0, y0],
          [s1, y0],
          [s1, y1],
          [s0, y1],
        ];
        kit.quad(key, ccw ? c : [c[0], c[3], c[2], c[1]], ccw ? t : [t[0], t[3], t[2], t[1]], N);
      };
      const shade = (s0: number, s1: number, top: boolean) => {
        // A soft dark band where wall meets floor (or ceiling), lying on that surface.
        const y = top ? CEIL - 0.01 : 0.01;
        const c = [P(s0, y, 0), P(s1, y, 0), P(s1, y, 0.9), P(s0, y, 0.9)];
        const t: [number, number][] = [
          [0, 1],
          [1, 1],
          [1, 0],
          [0, 0],
        ];
        const up = new THREE.Vector3(0, top ? -1 : 1, 0);
        // Facing up (floor) or down (ceiling): wind to match.
        const flip = (top ? 1 : -1) * (ccw ? 1 : -1) > 0;
        kit.quad('aoEdge', flip ? c : [c[0], c[3], c[2], c[1]], flip ? t : [t[0], t[3], t[2], t[1]], up);
      };
      for (let k = 0; k < cuts.length - 1; k++) {
        const s0 = cuts[k];
        const s1 = cuts[k + 1];
        if (s1 - s0 < 0.01) continue;
        const mid = (s0 + s1) / 2;
        const gaps = holes.filter((h) => h.s0 <= mid && h.s1 >= mid).sort((a, b) => a.y0 - b.y0);
        let y = 0;
        const solid: [number, number][] = [];
        for (const g of gaps) {
          if (g.y0 > y + 0.01) solid.push([y, g.y0]);
          y = Math.max(y, g.y1);
        }
        if (y < CEIL - 0.01) solid.push([y, CEIL]);
        for (const [y0, y1] of solid) {
          face(mat, s0, s1, y0, y1, 0.012 + (ri % 4) * 0.008);
          if (y0 === 0 && mat === 'paint' && !outdoor) {
            const c = P(mid, 0, 0.02);
            kit.box('skirt', c.x, 0, c.z, s1 - s0, 0.33, 0.04, Math.atan2(-u[1], u[0]));
          }
          if (y0 === 0 && !outdoor) shade(s0, s1, false);
          if (y1 === CEIL && !outdoor) shade(s0, s1, true);
        }
      }
    });

    // Ceiling fans in the living room and bedrooms: walnut in the living and master, white elsewhere.
    if (st === 'living' || st === 'master' || st === 'b2' || st === 'b3')
      fans.push({
        x: B.x + B.w / 2,
        z: B.y + B.h / 2,
        wood: st === 'living' || st === 'master',
      });
    lights[ri] =
      B.w * B.h > 130
        ? B.w > B.h
          ? [
              [B.x + B.w * 0.28, B.y + B.h / 2],
              [B.x + B.w * 0.72, B.y + B.h / 2],
            ]
          : [
              [B.x + B.w / 2, B.y + B.h * 0.28],
              [B.x + B.w / 2, B.y + B.h * 0.72],
            ]
        : [[B.x + B.w / 2, B.y + B.h / 2]];
  });

  // ---- doors, windows and balcony glass, once each
  const leafIn: Record<number, number> = {};
  l.openings.forEach((o, oi) => {
    kit.tag = `opening:${oi}`;
    const rooms = beside[oi];
    if (!rooms.length) return;
    const pick = (o.kind === 'door' ? [...rooms].sort((a, b) => doorPref(styles[b]) - doorPref(styles[a])) : rooms)[0];
    const indoor = rooms.find((r) => styles[r] !== 'balcony') ?? pick;
    const side = o.kind === 'slider' ? indoor : pick;
    const room = spaces[side];
    const e = edges(room.outline).find(([p, q]) => along(o, p, q));
    if (!e) return;
    const n = inward(room, e[0], e[1]);
    const { m, len } = frameOn(o.a, o.b, n);
    kit.push(m);
    const [y0, y1] = holeOf(o, oi);
    const st = styles[side];
    if (o.kind === 'door') {
      // Which end of the opening the frame starts from, so the leaf hangs at its hinged end.
      const o0 = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
      const fromA = Math.hypot(o0.x - o.a[0], o0.z - o.a[1]) < 0.01;
      door(kit, len, true, o.hinge ? (o.hinge === 'a') !== fromA : false);
      leafIn[oi] = side;
    }
    else if (o.kind === 'entry') door(kit, len, false);
    else if (o.kind === 'open') {
      // A lining at each end that finishes against a wall.
      for (const x of [0.03, len - 0.03]) {
        const end = new THREE.Vector3(x < len / 2 ? 0 : len, 0, 0).applyMatrix4(m);
        if (!meets(o, [end.x, end.z])) kit.box('paint', x, 0, 0, 0.06, y1, 0.5);
      }
      if (y1 < CEIL) kit.box('paint', len / 2, y1 - 0.03, 0, len, 0.06, 0.5);
    } else if (o.kind === 'window') {
      windowFrame(kit, len, y0, y1, st === 'bath' || st === 'masterBath');
      kit.box('stoneWhite', len / 2, y0 - 0.12, 0.18, len + 0.4, 0.12, 0.42);
      dress(kit, len, y1, st, false);
      if (st === 'kitchen') {
        kit.cyl('terracotta', len / 2, y0, 0.22, 0.2, 0.15, 0.36);
        for (let k = 0; k < 7; k++) kit.ball('leafLight', len / 2 + Math.cos(k * 0.9) * 0.12, y0 + 0.5 + (k % 3) * 0.08, 0.22 + Math.sin(k * 0.9) * 0.12, 0.09, 0.07, 0.09, 8);
      }
    } else if (o.kind === 'slider') {
      sliderFrame(kit, len);
      dress(kit, len, 7.5, st, true);
    }
    kit.pop();
  });

  // ---- furniture and fittings
  for (const [ii, { it, room }] of items.entries()) {
    kit.tag = `item:${ii}:${it.kind}`;
    const st = styles[room] ?? 'hall';
    const turned = it.back === 'left' || it.back === 'right';
    const W = turned ? it.d : it.w;
    const D = turned ? it.w : it.d;
    const rot = {
      top: 0,
      bottom: Math.PI,
      left: Math.PI / 2,
      right: -Math.PI / 2,
    }[it.back];
    const [z0, h] = liftOf(it);
    kit.push(at(it.x + it.w / 2, 0, it.y + it.d / 2, rot));
    furnish(
      kit,
      it,
      W,
      D,
      z0,
      h,
      st,
      items.filter((x) => x.room === room).map((x) => x.it),
      wallAt(l, spaces[room], it, holeOf),
    );
    kit.pop();
    if (z0 === 0 && it.kind !== 'rug' && it.kind !== 'shower' && it.kind !== 'garden') {
      const g = new THREE.PlaneGeometry(it.w + 0.9, it.d + 0.9);
      g.rotateX(-Math.PI / 2);
      g.translate(it.x + it.w / 2, it.kind === 'mirrorOval' ? 0.012 : 0.03, it.y + it.d / 2);
      kit.add('ao', g);
    }
  }

  return { kit, fans, lights, leafIn };
}

/**
 * Which way a door opens: into the smaller, more private room, never out into a passage or
 * into someone's way in the bedroom (toilets, then the utility, then bedrooms and kitchens).
 */
const doorPref = (s: Style) => (s === 'bath' || s === 'masterBath' ? 3 : s === 'utility' ? 2 : s === 'hall' || s === 'foyer' || s === 'dining' || s === 'living' ? 0 : 1);

/** The plan edge an item's back is against. */
function backEdge(it: Item): [Pt, Pt] {
  const { x, y, w, d } = it;
  if (it.back === 'top')
    return [
      [x, y],
      [x + w, y],
    ];
  if (it.back === 'bottom')
    return [
      [x, y + d],
      [x + w, y + d],
    ];
  if (it.back === 'left')
    return [
      [x, y],
      [x, y + d],
    ];
  return [
    [x + w, y],
    [x + w, y + d],
  ];
}

/** The wall at an item's back, in feet along the item's own left to right from its middle. */
interface Wall {
  /** How far it runs either way before a corner or a doorway. */
  from: number;
  to: number;
  windows: { x0: number; x1: number; y0: number; y1: number }[];
}

function wallAt(l: UnitLayout, room: LayoutRoom | undefined, it: Item, holeOf: (o: Opening, oi: number) => [number, number]): Wall {
  const u = { top: [1, 0], bottom: [-1, 0], left: [0, -1], right: [0, 1] }[it.back];
  const s = (p: Pt) => (p[0] - it.x - it.w / 2) * u[0] + (p[1] - it.y - it.d / 2) * u[1];
  const span = (a: Pt, b: Pt) => [Math.min(s(a), s(b)), Math.max(s(a), s(b))];
  const [a, b] = backEdge(it);
  const edge = room && edges(room.outline).find(([p, q]) => along({ kind: 'open', a, b }, p, q));
  if (!edge) return { from: -Infinity, to: Infinity, windows: [] };
  let [from, to] = span(...edge);
  const windows: Wall['windows'] = [];
  l.openings.forEach((o, oi) => {
    if (!along(o, ...edge)) return;
    const [x0, x1] = span(o.a, o.b);
    if (o.kind === 'window') {
      const [y0, y1] = holeOf(o, oi);
      windows.push({ x0, x1, y0, y1 });
    } else if (x0 + x1 < 0) from = Math.max(from, x1);
    else to = Math.min(to, x0);
  });
  return { from, to, windows };
}

// ---------------------------------------------------------------- openings

/** Walnut casing; an inside door stands open against the wall, the front door is shut. */
function door(k: Kit, len: number, open: boolean, far = false) {
  const t = 0.62;
  k.box('walnut', 0.13, 0, 0, 0.26, DOOR_H + 0.25, t);
  k.box('walnut', len - 0.13, 0, 0, 0.26, DOOR_H + 0.25, t);
  k.box('walnut', len / 2, DOOR_H, 0, len, 0.25, t);
  const w = len - 0.52;
  if (open) {
    // Swung 90° into the room, hinged at the near jamb or the far one. A part of its own, so
    // the offline renders can leave out the leaf of the door you're standing in.
    const was = k.tag;
    const x = far ? len - 0.36 : 0.36;
    k.tag = `${was}:leaf`;
    k.box('walnut', x, 0, 0.32 + w / 2, 0.15, DOOR_H - 0.05, w);
    k.box('brass', x + 0.1, 3.3, 0.32 + w - 0.3, 0.05, 0.05, 0.42);
    k.box('brass', x - 0.1, 3.3, 0.32 + w - 0.3, 0.05, 0.05, 0.42);
    k.tag = was;
  } else {
    // The main door: walnut, brass inlays and a long brass pull on the inside.
    k.box('walnut', len / 2, 0, 0, w, DOOR_H - 0.04, 0.2);
    for (const y of [1.6, 3.6, 5.6]) k.box('brass', len / 2, y, 0.105, w - 0.6, 0.035, 0.012);
    k.box('brass', len - 0.62, 2.6, 0.17, 0.06, 1.6, 0.06);
    k.box('blackGlass', len - 0.62, 4.5, 0.12, 0.3, 0.55, 0.04);
  }
}

/** Aluminium sliding window: frame, meeting rail, glass. */
function windowFrame(k: Kit, len: number, y0: number, y1: number, frosted: boolean) {
  const d = 0.32;
  k.box('aluminium', len / 2, y0, 0, len, 0.12, d);
  k.box('aluminium', len / 2, y1 - 0.12, 0, len, 0.12, d);
  k.box('aluminium', 0.05, y0, 0, 0.1, y1 - y0, d);
  k.box('aluminium', len - 0.05, y0, 0, 0.1, y1 - y0, d);
  if (len > 2.6) k.box('aluminium', len / 2, y0, 0.03, 0.12, y1 - y0, 0.1);
  k.box(frosted ? 'frosted' : 'glass', len / 2, y0 + 0.1, 0, len - 0.15, y1 - y0 - 0.2, 0.02);
}

/** Full-height aluminium sliding doors to the balcony. */
function sliderFrame(k: Kit, len: number) {
  const top = 7.5;
  const d = 0.4;
  k.box('aluminium', len / 2, 0, 0, len, 0.12, d);
  k.box('aluminium', len / 2, top - 0.14, 0, len, 0.14, d);
  k.box('aluminium', 0.06, 0, 0, 0.12, top, d);
  k.box('aluminium', len - 0.06, 0, 0, 0.12, top, d);
  const n = len > 8 ? 4 : 2;
  for (let i = 1; i < n; i++) k.box('aluminium', (len * i) / n, 0, i % 2 ? 0.06 : -0.06, 0.12, top, 0.12);
  k.box('glass', len / 2, 0.1, 0, len - 0.2, top - 0.24, 0.02);
}

/** Beige linen curtains in the living room, master and dining; grey Roman blinds in bedrooms 2 and 3. */
function dress(k: Kit, len: number, head: number, st: Style, slider: boolean) {
  if (st === 'living' || st === 'master' || st === 'dining') {
    const top = CEIL - 0.45;
    k.disc('blackMetal', len / 2, top + 0.12, 0.45, 0.04, len + 1.4, 'x', 10);
    for (const x0 of [-0.55, len - 0.75]) curtain(k, x0, 1.3, top, 0.45);
  } else if ((st === 'b2' || st === 'b3') && !slider) {
    k.box('aluminium', len / 2, head - 0.08, 0.2, len + 0.3, 0.1, 0.16);
    k.box('blind', len / 2, head - 1.5, 0.2, len + 0.2, 1.42, 0.08);
    for (let y = head - 1.5; y < head - 0.2; y += 0.42) k.box('linen', len / 2, y, 0.25, len + 0.21, 0.04, 0.02);
  }
}

/** A gathered linen curtain, floor length. */
function curtain(k: Kit, x0: number, w: number, top: number, z: number) {
  const seg = 18;
  const g = new THREE.PlaneGeometry(w, top - 0.05, seg, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / w) * Math.PI * 7) * 0.09);
  g.computeVertexNormals();
  g.translate(x0 + w / 2, (top - 0.05) / 2 + 0.05, z);
  k.add('curtain', g);
}

/** Glass balustrade with a steel top rail. */
function railing(k: Kit, p: Pt, q: Pt, n: Pt) {
  const { m, len } = frameOn(p, q, n);
  k.push(m);
  k.box('glass', len / 2, 0.25, 0.25, len, 3.3, 0.04);
  k.box('aluminium', len / 2, 0, 0.25, len, 0.25, 0.3);
  k.disc('steel', len / 2, 3.62, 0.25, 0.08, len, 'x', 12);
  kit_fascia(k, len);
  k.pop();
}
const kit_fascia = (k: Kit, len: number) => k.box('paint', len / 2, -0.9, 0, len, 0.9, 0.12);

// ---------------------------------------------------------------- furniture

/** A plant: pot, soil, and leaves round a stem. */
function plant(k: Kit, x: number, z: number, s: number, pot: MatKey = 'terracotta') {
  const r = 0.34 * s;
  const ph = 0.95 * s;
  k.cyl(pot, x, 0, z, r, r * 0.8, ph);
  k.disc('soil', x, ph - 0.03, z, r * 0.92, 0.02, 'y');
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const tilt = 0.35 + (i % 4) * 0.18;
    k.push(at(x, ph + 0.1 * s, z, a));
    k.push(new THREE.Matrix4().makeRotationX(tilt));
    k.ball(i % 2 ? 'leaf' : 'leafLight', 0, 0.55 * s, 0, 0.17 * s, 0.55 * s, 0.025, 10);
    k.pop();
    k.pop();
  }
}

/** Bird of paradise in a woven basket: paddle leaves on long stems. */
function tallPlant(k: Kit, x: number, z: number, s: number) {
  k.cyl('cane', x, 0, z, 0.5 * s, 0.42 * s, 1.25 * s);
  k.disc('soil', x, 1.22 * s, z, 0.46 * s, 0.02, 'y');
  for (let i = 0; i < 8; i++) {
    const a = i * 2.3;
    const lean = 0.12 + (i % 3) * 0.12;
    const hgt = (2.6 + (i % 4) * 0.7) * s;
    k.push(at(x, 1.2 * s, z, a));
    k.push(new THREE.Matrix4().makeRotationX(lean));
    k.cyl('stem', 0, 0, 0, 0.025, 0.035, hgt, 6);
    k.ball(i % 2 ? 'leaf' : 'leafLight', 0, hgt + 0.75 * s, 0, 0.32 * s, 0.85 * s, 0.03, 10, 0, 0.25);
    k.pop();
    k.pop();
  }
}

function books(k: Kit, x: number, y: number, z: number, w: number, ry = 0) {
  k.box('books', x, y, z, w, 0.12, 0.62, ry);
  k.box('books', x, y + 0.12, z, w * 0.85, 0.1, 0.55, ry + 0.1);
}

/** Pierre Jeanneret style chair: walnut V legs, cane seat and back. */
function caneChair(k: Kit, W: number, D: number, cushion: MatKey | null, lounge: boolean) {
  const seat = lounge ? 1.25 : 1.5;
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - 0.1);
    k.box('walnut', x, 0, -0.15, 0.12, seat + 0.6, 0.14, 0, 0.32);
    k.box('walnut', x, 0, 0.15, 0.12, seat + 0.6, 0.14, 0, -0.32);
    k.box('walnut', x, seat + 0.62, 0.05, 0.14, 0.1, D * 0.8);
  }
  k.box('walnut', 0, seat - 0.05, 0.05, W - 0.2, 0.1, D * 0.66);
  k.box('cane', 0, seat + 0.05, 0.05, W - 0.4, 0.05, D * 0.6, 0, 0.06);
  k.box('walnut', 0, seat + 0.15, -D / 2 + 0.32, W - 0.2, lounge ? 1.55 : 1.35, 0.1, 0, lounge ? -0.3 : -0.14);
  k.box('cane', 0, seat + 0.3, -D / 2 + 0.38, W - 0.42, lounge ? 1.2 : 1.0, 0.04, 0, lounge ? -0.3 : -0.14);
  if (cushion) {
    k.box(cushion, 0, seat + 0.1, 0.1, W - 0.5, 0.22, D * 0.55);
    if (lounge) k.box(cushion, 0, seat + 0.4, -D / 2 + 0.55, W - 0.55, 1.05, 0.25, 0, -0.3);
  }
}

/** A dining or study chair: walnut frame, linen seat, cane back. */
function chair(k: Kit, W: number, D: number) {
  const w = Math.min(W, 1.75);
  const d = Math.min(D, 1.75);
  for (const [x, z] of [
    [-w / 2 + 0.12, -d / 2 + 0.12],
    [w / 2 - 0.12, -d / 2 + 0.12],
    [-w / 2 + 0.12, d / 2 - 0.12],
    [w / 2 - 0.12, d / 2 - 0.12],
  ])
    k.box('walnut', x, 0, z, 0.11, 1.45, 0.11);
  k.box('walnut', 0, 1.42, 0, w, 0.1, d);
  k.box('linen', 0, 1.52, 0.04, w - 0.12, 0.12, d - 0.2);
  for (const sx of [-1, 1]) k.box('walnut', sx * (w / 2 - 0.1), 1.5, -d / 2 + 0.1, 0.1, 1.55, 0.1, 0, -0.08);
  k.box('walnut', 0, 2.95, -d / 2 + 0.03, w - 0.1, 0.12, 0.1, 0, -0.08);
  k.box('cane', 0, 1.95, -d / 2 + 0.07, w - 0.3, 0.95, 0.04, 0, -0.08);
}

function furnish(k: Kit, it: Item, W: number, D: number, z0: number, h: number, st: Style, roomItems: Item[], wall: Wall) {
  const back = -D / 2;
  const r = Math.min(W, D) / 2;
  switch (it.kind) {
    case 'bed': {
      // Headboard by room: panelled walnut (master), slatted walnut (bedroom 2), upholstered on fluted walnut (bedroom 3).
      if (st === 'master') {
        const hw = W + 3.4;
        const n = 4;
        const pw = (hw - 0.05 * (n - 1)) / n;
        for (let i = 0; i < n; i++) k.box('walnut', -hw / 2 + pw / 2 + i * (pw + 0.05), 0, back + 0.1, pw, 4.4, 0.2);
      } else if (st === 'b3') {
        k.box('fluted', 0, 0, back + 0.05, W + 4.2, 4.1, 0.1);
        k.box('upholstery', 0, 1.15, back + 0.28, W + 0.2, 2.8, 0.34);
        for (let x = -W / 2 + 0.6; x < W / 2; x += 0.6) k.box('linen', x, 1.2, back + 0.455, 0.03, 2.7, 0.02);
      } else {
        for (let x = -W / 2 - 0.2; x <= W / 2 + 0.2; x += 0.42) k.box('walnut', x, 0, back + 0.08, 0.28, 4.0, 0.12);
        k.box('walnutDark', 0, 0, back + 0.02, W + 0.7, 4.0, 0.04);
      }
      const f0 = back + 0.35;
      const L = D - 0.35;
      k.box('walnutDark', 0, 0, f0 + L / 2, W - 0.5, 0.3, L - 0.5);
      k.box('walnut', 0, 0.3, f0 + L / 2, W, 0.72, L);
      k.box('bedding', 0, 1.02, f0 + L / 2 + 0.05, W - 0.25, 0.62, L - 0.3);
      const dl = (L - 0.3) * 0.66;
      const dz = f0 + L - 0.15 - dl / 2;
      k.box('bedding', 0, 1.6, dz, W - 0.1, 0.12, dl);
      for (const sx of [-1, 1]) k.box('bedding', sx * ((W - 0.1) / 2 - 0.03), 1.08, dz, 0.06, 0.62, dl);
      const quilt: MatKey = st === 'master' ? 'olive' : st === 'b3' ? 'sage' : 'patchwork';
      k.box(quilt, 0, 1.72, f0 + L - 0.15 - 0.65, W, 0.1, 1.3);
      k.box(quilt, 0, 1.02, f0 + L - 0.12, W, 0.78, 0.06);
      for (const sx of [-1, 1]) k.box(quilt, sx * (W / 2 - 0.02), 1.02, f0 + L - 0.15 - 0.65, 0.06, 0.78, 1.3);
      const pillows = W > 5.6 ? [-W / 4, W / 4] : [-W / 4 + 0.1, W / 4 - 0.1];
      for (const x of pillows) k.ball('bedding', x, 1.86, f0 + 0.75, W / 4 - 0.2, 0.24, 0.55, 14);
      const cush: MatKey[] = st === 'master' ? ['rust', 'olive', 'rust'] : st === 'b3' ? ['mustard', 'sage', 'mustard'] : ['blue', 'indigo', 'blue'];
      [-0.95, 0, 0.95].forEach((x, i) => k.box(cush[i], x * (W / 6), 1.66, f0 + 1.3, i === 1 ? 1.0 : 1.25, i === 1 ? 0.95 : 1.15, 0.32, (i - 1) * 0.12, -0.28));
      break;
    }
    case 'nightstand': {
      k.box('walnutDark', 0, 0, 0, W - 0.4, 0.3, D - 0.4);
      k.box('walnut', 0, 0.3, 0, W - 0.05, 1.55, D - 0.05);
      if (st === 'b3') k.box('sageRib', 0, 0.42, D / 2 - 0.02, W - 0.25, 1.3, 0.04);
      else k.box('walnutDark', 0, 1.15, D / 2 - 0.01, W - 0.2, 0.025, 0.03);
      k.box('brass', 0, 1.35, D / 2 + 0.01, 0.35, 0.04, 0.04);
      books(k, -0.1, 1.85, 0, Math.min(0.8, W - 0.4));
      k.cyl('ceramic', W / 4, 1.85, -0.1, 0.1, 0.14, 0.5, 14);
      k.ball('leafLight', W / 4, 2.55, -0.1, 0.18, 0.24, 0.18, 8);
      break;
    }
    case 'wardrobe': {
      const H = CEIL - 0.03;
      k.box('walnut', 0, 0, -0.04, W, H, D - 0.08);
      k.box('walnutDark', 0, 0, D / 2 - 0.12, W - 0.1, 0.3, 0.04);
      const n = Math.max(2, Math.round(W / 1.6));
      const sw = W / n;
      const niche = st === 'b2' && n >= 3 ? Math.floor(n / 2) : -1;
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + sw * (i + 0.5);
        if (i === niche) {
          // A lit open niche: towels and a small plant.
          k.box('oak', x, 3.0, -D / 2 + 0.3, sw - 0.1, 2.6, 0.06);
          k.box('led', x, 5.52, 0, sw - 0.2, 0.03, 0.08);
          for (let t = 0; t < 3; t++) k.disc('towel', x - 0.35 + t * 0.35, 3.18, 0.1, 0.16, D - 0.6, 'z', 12);
          k.cyl('potWhite', x + 0.1, 4.3, 0, 0.18, 0.15, 0.35);
          k.ball('leafLight', x + 0.1, 4.85, 0, 0.3, 0.3, 0.3, 8);
          k.box('walnut', x, 4.28, 0, sw - 0.1, 0.06, D - 0.2);
          k.box('fluted', x, 0.32, D / 2 - 0.03, sw - 0.04, 2.6, 0.05);
          k.box('fluted', x, 5.6, D / 2 - 0.03, sw - 0.04, H - 5.6, 0.05);
          continue;
        }
        const face: MatKey = st === 'master' ? (i < n / 2 ? 'walnut' : 'fluted') : st === 'b2' ? 'fluted' : 'walnut';
        k.box(face, x, 0.32, D / 2 - 0.03, sw - 0.035, H - 0.34, 0.05);
      }
      for (let i = 1; i < n; i += 2) {
        const x = -W / 2 + sw * i;
        const long = st === 'b2';
        for (const dx of [-0.1, 0.1]) k.box('brass', x + dx, long ? 2.2 : 3.4, D / 2 + 0.01, 0.035, long ? 4.2 : 1.8, 0.05);
      }
      break;
    }
    case 'loungeChair':
      caneChair(k, W, D, st === 'balcony' ? 'olive' : st === 'living' ? 'linen' : 'linen', true);
      break;
    case 'armchair':
      caneChair(k, W, D, 'linen', false);
      break;
    case 'sideTable':
    case 'roundTable': {
      const rr = Math.min(r * 0.95, 0.9);
      const top = it.kind === 'roundTable' ? 1.55 : 1.75;
      k.cyl('walnut', 0, top - 0.08, 0, rr, rr, 0.08, 28);
      k.cyl('walnut', 0, 0.05, 0, 0.1, 0.12, top - 0.12, 12);
      k.cyl('walnut', 0, 0, 0, rr * 0.55, rr * 0.6, 0.06, 20);
      if (st === 'balcony') {
        k.disc('brass', 0, top + 0.01, 0, rr * 0.6, 0.02, 'y');
        for (const sx of [-1, 1]) {
          k.cyl('ceramic', sx * 0.2, top + 0.03, 0, 0.11, 0.08, 0.22, 14);
          k.disc('ceramic', sx * 0.2, top + 0.03, 0, 0.17, 0.015, 'y');
        }
      } else {
        books(k, 0, top, 0, 0.75, 0.4);
        k.cyl('brass', 0.15, top + 0.22, 0.1, 0.07, 0.09, 0.25, 12);
      }
      break;
    }
    case 'plant':
      plant(k, 0, 0, Math.min(W, D) / 1.05, st === 'foyer' || st === 'hall' ? 'potWhite' : 'terracotta');
      break;
    case 'plantTall':
      tallPlant(k, 0, 0, Math.min(W, D) / 1.2);
      break;
    case 'rug':
      k.box(st === 'b2' ? 'rugVintage' : st === 'b3' ? 'rugNavy' : 'jute', 0, 0.006, 0, W, 0.025, D);
      break;
    case 'tv': {
      if (st === 'living') {
        // Fluted walnut wall, floating walnut unit with cane fronts, brass lamp and books.
        // The panel stays on its wall, clear of the corner and any doorway, with the TV in its middle.
        const half = Math.min(W + 2.6, 9.5) / 2;
        const p0 = Math.max(-half, wall.from + 0.1);
        const p1 = Math.min(half, wall.to - 0.1);
        const pw = p1 - p0;
        k.push(at((p0 + p1) / 2, 0, 0));
        k.box('fluted', 0, 0, back + 0.06, pw, 8.2, 0.12);
        const uw = pw - 1.2;
        k.box('walnut', 0, 0.7, back + 0.12 + 0.7, uw, 1.15, 1.4);
        const n = 4;
        for (let i = 0; i < n; i++) k.box('cane', -uw / 2 + (uw * (i + 0.5)) / n, 0.8, back + 0.12 + 1.41, uw / n - 0.08, 0.95, 0.03);
        k.box('screen', 0, 3.1, back + 0.18, 4.6, 2.6, 0.08);
        k.box('blackMetal', 0, 3.08, back + 0.15, 4.65, 2.65, 0.04);
        k.cyl('brass', uw / 2 - 0.5, 1.85, back + 0.8, 0.14, 0.18, 0.06);
        k.cyl('brass', uw / 2 - 0.5, 1.9, back + 0.8, 0.03, 0.03, 1.25, 8);
        k.cyl('linenShade', uw / 2 - 0.5, 2.95, back + 0.8, 0.3, 0.42, 0.55, 20);
        books(k, -uw / 2 + 0.7, 1.85, back + 0.8, 1.0);
        k.cyl('ceramic', -uw / 2 + 1.5, 1.85, back + 0.8, 0.14, 0.2, 0.7, 14);
        k.pop();
      } else {
        k.box('screen', 0, 3.7, back + 0.08, Math.min(W, 3.6), 2.05, 0.08);
      }
      break;
    }
    case 'sofa': {
      // Low beige linen three-seater with indigo, olive and rust handloom cushions.
      for (const [x, z] of [
        [-W / 2 + 0.3, -D / 2 + 0.3],
        [W / 2 - 0.3, -D / 2 + 0.3],
        [-W / 2 + 0.3, D / 2 - 0.3],
        [W / 2 - 0.3, D / 2 - 0.3],
      ])
        k.box('walnut', x, 0, z, 0.18, 0.32, 0.18);
      k.box('linen', 0, 0.32, 0, W, 0.72, D);
      for (const sx of [-1, 1]) k.box('linen', sx * (W / 2 - 0.3), 0.32, 0.03, 0.6, 1.25, D - 0.06);
      k.box('linen', 0, 0.32, back + 0.35, W, 2.0, 0.7);
      const n = 3;
      const cw = (W - 1.2) / n;
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + 0.6 + cw * (i + 0.5);
        k.box('linen', x, 1.04, 0.2, cw - 0.06, 0.38, D - 0.85);
        k.box('linen', x, 1.42, back + 0.85, cw - 0.1, 1.3, 0.42, 0, -0.12);
      }
      (['indigo', 'olive', 'rust'] as MatKey[]).forEach((m, i) => k.box(m, -W / 2 + 1.0 + (i * (W - 2)) / 2, 1.42, back + 1.25, 1.25, 1.15, 0.32, (i - 1) * 0.15, -0.22));
      break;
    }
    case 'coffeeTable': {
      const rr = Math.max(1.05, Math.min(r, 1.55));
      k.cyl('walnut', 0, 1.1, 0, rr, rr, 0.12, 36);
      k.cyl('fluted', 0, 0, 0, rr * 0.62, rr * 0.66, 1.1, 32);
      k.disc('brass', 0.25, 1.235, -0.1, 0.45, 0.025, 'y');
      books(k, -0.45, 1.22, 0.2, 0.8, 0.5);
      k.cyl('ceramic', 0.3, 1.25, -0.1, 0.18, 0.12, 0.2, 16);
      break;
    }
    case 'diningTable': {
      // Solid walnut six-seater; a linen runner, a vase and brass candle holders.
      k.box('walnut', 0, 2.33, 0, W, 0.16, D);
      const long = W >= D;
      const span = long ? W : D;
      for (const s of [-1, 1]) {
        const off = s * (span / 2 - 0.75);
        k.box('walnut', long ? off : 0, 0, long ? 0 : off, long ? 0.26 : D * 0.7, 2.33, long ? D * 0.7 : 0.26);
      }
      k.box('linen', 0, 2.495, 0, long ? W - 0.6 : 0.9, 0.01, long ? 0.9 : D - 0.6);
      k.cyl('ceramic', 0, 2.5, 0, 0.16, 0.22, 0.75, 16);
      for (let i = 0; i < 5; i++) k.ball('leafLight', Math.cos(i * 1.3) * 0.18, 3.45 + (i % 2) * 0.15, Math.sin(i * 1.3) * 0.18, 0.12, 0.3, 0.06, 8, i, 0.4);
      for (const s of [-1, 1]) k.cyl('brass', long ? s * 1.1 : 0, 2.5, long ? 0 : s * 1.1, 0.07, 0.1, 0.5, 12);
      break;
    }
    case 'chair':
      chair(k, W, D);
      break;
    case 'console': {
      k.box('walnut', 0, 2.5, 0, W, 0.12, D);
      for (const s of [-1, 1]) k.box('walnut', s * (W / 2 - 0.06), 0, 0, 0.12, 2.5, D);
      k.box('walnut', 0, 0.45, 0, W - 0.2, 0.08, D - 0.1);
      k.disc('brass', -W / 4, 2.65, 0, 0.32, 0.05, 'y');
      books(k, W / 5, 2.62, 0, 0.8);
      k.cyl('ceramic', W / 2 - 0.45, 2.62, 0, 0.15, 0.2, 0.8, 14);
      k.ball('leafLight', W / 2 - 0.45, 3.65, 0, 0.3, 0.35, 0.3, 8);
      break;
    }
    case 'counter': {
      k.box('walnutDark', 0, 0, 0.05, W, 0.35, D - 0.2);
      k.box('walnut', 0, 0.35, -0.02, W, 2.48, D - 0.04);
      const n = Math.max(1, Math.round(W / 1.5));
      for (let i = 1; i < n; i++) k.box('walnutDark', -W / 2 + (W * i) / n, 0.4, D / 2 - 0.02, 0.025, 2.38, 0.03);
      k.box('walnutDark', 0, 2.25, D / 2 - 0.02, W - 0.05, 0.025, 0.03);
      for (let i = 0; i < n; i++) k.box('brass', -W / 2 + (W * (i + 0.5)) / n, 2.45, D / 2 + 0.01, 0.6, 0.04, 0.04);
      k.box('quartz', 0, 2.83, 0.02, W + 0.02, 0.12, D + 0.06);
      if (st === 'kitchen') {
        k.box('zelligeWhite', 0, 2.95, back + 0.025, W, 0.68, 0.03);
        // Spice jars, the steel masala dabba and a pressure cooker on the counter.
        for (let i = 0; i < 4; i++) k.cyl('glass', -W / 2 + 0.4 + i * 0.28, 2.95, back + 0.35, 0.09, 0.09, 0.35, 10);
        k.cyl('steel', -W / 2 + 1.7, 2.95, back + 0.5, 0.32, 0.32, 0.18, 20);
      }
      break;
    }
    case 'hob': {
      const hd = Math.min(D, 2) * 0.75;
      k.box('blackGlass', 0, 2.955, 0.05, W * 0.92, 0.04, hd);
      for (const [x, z] of [
        [-W / 4, -hd / 4],
        [W / 4, -hd / 4],
        [-W / 4, hd / 4],
        [W / 4, hd / 4],
      ])
        k.disc('steelDark', x, 3.0, z + 0.05, 0.17, 0.04, 'y');
      // Brass kadhai on one burner, pressure cooker on another.
      k.cyl('brass', -W / 4, 3.02, -hd / 4 + 0.05, 0.42, 0.22, 0.28, 24);
      k.cyl('steel', W / 4, 3.02, hd / 4 + 0.05, 0.28, 0.28, 0.55, 20);
      k.box('blackMetal', W / 4 + 0.45, 3.45, hd / 4 + 0.05, 0.5, 0.06, 0.08);
      // White zellige up the wall, black glass chimney above.
      k.box('zelligeWhite', 0, 2.95, back + 0.02, W + 1.4, 3.1, 0.03);
      k.box('steel', 0, 5.75, back + 0.65, W + 0.4, 0.45, 1.2);
      k.box('blackGlass', 0, 6.0, back + 0.95, W + 0.38, 0.06, 1.25, 0, 0.42);
      k.box('steel', 0, 6.2, back + 0.4, 0.95, CEIL - 6.2, 0.7);
      break;
    }
    case 'sink': {
      // Only touching the end of a counter (an L-shaped kitchen) it needs its own cabinet.
      const onCounter = roomItems.some((o) => o !== it && o.kind === 'counter' && shared(o, it) > 0.6);
      if (!onCounter) {
        k.box('walnutDark', 0, 0, 0.05, W, 0.35, D - 0.2);
        k.box('walnut', 0, 0.35, -0.02, W, 2.48, D - 0.04);
        k.box('walnutDark', 0, 0.4, D / 2 - 0.02, 0.025, 2.38, 0.03);
        k.box('quartz', 0, 2.83, 0.02, W + 0.02, 0.12, D + 0.06);
        if (st === 'kitchen') k.box('zelligeWhite', 0, 2.95, back + 0.025, W, 0.68, 0.03);
      }
      const bw = Math.min(W * 0.6, st === 'utility' ? 1.4 : 2.4);
      k.box('steelDark', 0, 2.955, 0.1, bw, 0.012, Math.min(1.4, D - 0.5));
      k.box('steel', 0, 2.95, 0.1, bw + 0.1, 0.015, Math.min(1.4, D - 0.5) + 0.1);
      k.cyl('steel', 0, 2.95, back + 0.3, 0.05, 0.06, 1.0, 10);
      k.box('steel', 0, 3.9, back + 0.55, 0.06, 0.06, 0.55);
      break;
    }
    case 'fridge': {
      k.box('steel', 0, 0, 0, W - 0.05, 6.2, D - 0.05);
      k.box('steelDark', 0, 0.1, D / 2 - 0.02, 0.025, 6.0, 0.03);
      for (const s of [-1, 1]) k.box('steelDark', s * 0.18, 2.6, D / 2 + 0.02, 0.06, 2.4, 0.08);
      k.box('blackGlass', -W / 4, 3.8, D / 2 - 0.01, 0.5, 0.75, 0.03);
      break;
    }
    case 'washer': {
      k.box('whiteAppliance', 0, 0, 0, W - 0.1, 2.75, D - 0.1);
      k.disc('steel', 0, 1.3, D / 2 - 0.04, 0.62, 0.06, 'z', 28);
      k.disc('blackGlass', 0, 1.3, D / 2, 0.5, 0.05, 'z', 28);
      k.box('steelDark', 0, 2.45, D / 2 - 0.03, W - 0.3, 0.2, 0.03);
      if (st === 'utility') k.box('quartz', 0, 2.8, 0, W, 0.1, D);
      break;
    }
    case 'wc': {
      // White wall-hung WC with a concealed cistern plate and a health faucet.
      // The pan narrows towards its foot; seat and lid are straight at the wall and round in front.
      const pan = (y: number, thick: number, half: number, long: number) => {
        const s = new THREE.Shape();
        const flat = long - half * 1.15;
        s.moveTo(-half, 0);
        s.lineTo(-half, flat);
        s.absellipse(0, flat, half, half * 1.15, Math.PI, 0, true);
        s.lineTo(half, 0);
        s.closePath();
        const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 28 });
        // Drawn flat, then laid down: its length runs out from the wall.
        g.rotateX(Math.PI / 2);
        g.translate(0, y + thick, back + 0.06);
        // (Every other piece is indexed, and they are merged together.)
        g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
        feetUV(g);
        k.add('ceramic', g, true);
      };
      [0.36, 0.44, 0.5, 0.54, 0.56, 0.57].forEach((r, i) => pan(0.82 + i * 0.12, 0.11, r, 1.15 + i * 0.09));
      pan(1.56, 0.05, 0.6, 1.66);
      pan(1.63, 0.06, 0.58, 1.62);
      k.box('ceramic', 0, 3.15, back + 0.02, 0.8, 0.5, 0.04);
      k.box(st === 'masterBath' ? 'blackMetal' : 'brass', 0, 3.33, back + 0.05, 0.3, 0.14, 0.02);
      k.cyl(st === 'masterBath' ? 'blackMetal' : 'brass', W / 2 - 0.05, 2.1, back + 0.15, 0.04, 0.05, 0.4, 8);
      break;
    }
    case 'basin': {
      // Floating walnut vanity, white top and countertop basin; master: round backlit mirror and matte black tap, common: mirror cabinet and brass tap.
      const tap: MatKey = st === 'masterBath' ? 'blackMetal' : 'brass';
      k.box('walnut', 0, 1.9, 0, W, 0.88, D);
      k.box('walnutDark', 0, 2.3, D / 2 - 0.01, W - 0.15, 0.02, 0.03);
      k.box('stoneWhite', 0, 2.78, 0, W + 0.02, 0.06, D + 0.02);
      // A real bowl, turned from its profile (radius, height): foot, outer wall, rim, the
      // hollow inside and a small drain (a flat dark disc on the top read as a black hole).
      const bowl = new THREE.LatheGeometry(
        [
          [0, 0],
          [0.42, 0],
          [0.54, 0.3],
          [0.55, 0.4],
          [0.5, 0.42],
          [0.46, 0.3],
          [0.3, 0.16],
          [0, 0.13],
        ].map(([r, h]) => new THREE.Vector2(r, h)),
        36,
      );
      feetUV(bowl);
      bowl.translate(0, 2.84, 0.1);
      k.add('ceramic', bowl, true);
      k.cyl('steel', 0, 2.976, 0.1, 0.06, 0.06, 0.004, 16);
      k.cyl(tap, 0, 2.84, back + 0.22, 0.05, 0.05, 0.85, 10);
      k.box(tap, 0, 3.6, back + 0.4, 0.06, 0.06, 0.4);
      if (st === 'masterBath') {
        const mr = Math.min(W / 2, 1.0);
        k.disc('led', 0, 5.0, back + 0.04, mr + 0.18, 0.02, 'z', 40);
        k.disc('walnut', 0, 5.0, back + 0.08, mr + 0.1, 0.08, 'z', 40);
        k.disc('mirror', 0, 5.0, back + 0.13, mr, 0.02, 'z', 40);
      } else {
        k.box('walnut', 0, 3.95, back + 0.18, Math.min(W, 1.9), 2.1, 0.35);
        k.box('mirror', 0, 4.0, back + 0.36, Math.min(W, 1.9) - 0.12, 2.0, 0.02);
        k.cyl('cane', -W / 2 + 0.4, 0, 0.1, 0.32, 0.28, 0.7, 16);
        for (let i = 0; i < 3; i++) k.disc('towel', -W / 2 + 0.4, 0.75, 0.1 - 0.15 + i * 0.15, 0.09, 0.5, 'x', 10);
      }
      k.cyl('potWhite', W / 2 - 0.25, 2.81, back + 0.3, 0.12, 0.1, 0.28, 12);
      k.ball('leafLight', W / 2 - 0.25, 3.3, back + 0.3, 0.2, 0.26, 0.2, 8);
      break;
    }
    case 'shower': {
      // Glass partition, rain shower and mixer, tiled niche; the master's in green zellige with a wooden stool.
      const metal: MatKey = st === 'masterBath' ? 'blackMetal' : 'brass';
      if (st === 'masterBath') {
        // Tiled round the window, not across it.
        const w = wall.windows[0] ?? { x0: 0, x1: 0, y0: 7.6, y1: 7.6 };
        k.slab('zelligeGreen', -W / 2, W / 2, 0, w.y0, back, 0.04);
        k.slab('zelligeGreen', -W / 2, W / 2, w.y1, 7.6, back, 0.04);
        k.slab('zelligeGreen', -W / 2, w.x0, w.y0, w.y1, back, 0.04);
        k.slab('zelligeGreen', w.x1, W / 2, w.y0, w.y1, back, 0.04);
      }
      const gw = W * 0.62;
      k.box('glass', -W / 2 + gw / 2, 0.05, D / 2, gw, 6.6, 0.04);
      k.box(metal, -W / 2 + gw / 2, 6.62, D / 2, gw, 0.05, 0.06);
      k.box(metal, -W / 2 + gw, 0.05, D / 2, 0.05, 6.6, 0.06);
      k.box(metal, 0, 7.15, back + 0.5, 0.06, 0.06, 1.0);
      k.disc(metal, 0, 7.12, back + 1.0, 0.38, 0.05, 'y', 28);
      k.disc(metal, 0, 3.6, back + 0.06, 0.2, 0.06, 'z', 20);
      k.box(metal, 0.6, 3.1, back + 0.06, 0.05, 1.85, 0.05);
      k.box('blackGlass', -0.9, 4.2, back + 0.045, 1.1, 0.9, 0.01);
      k.cyl('ceramic', -1.15, 4.2, back + 0.15, 0.08, 0.08, 0.42, 10);
      k.cyl('terracotta', -0.85, 4.2, back + 0.15, 0.07, 0.07, 0.34, 10);
      k.box('steel', 0.4, 0.005, 0.2, 0.35, 0.01, 0.35);
      if (st === 'masterBath') {
        k.box('walnut', 0.5, 0.9, 0.3, 1.1, 0.12, 0.7);
        for (const sx of [-1, 1]) k.box('walnut', 0.5 + sx * 0.42, 0, 0.3, 0.1, 0.9, 0.6);
      }
      break;
    }
    case 'planter': {
      k.box('terracotta', 0, 0, 0, W, 1.4, D);
      k.box('soil', 0, 1.36, 0, W - 0.15, 0.04, D - 0.15);
      for (let z = -D / 2 + 0.5; z < D / 2 - 0.2; z += 0.9)
        for (let i = 0; i < 6; i++) k.ball(i % 2 ? 'leaf' : 'leafLight', Math.cos(i) * W * 0.22, 1.7 + (i % 3) * 0.25, z + Math.sin(i) * 0.25, 0.28, 0.45, 0.1, 8, i, 0.5);
      break;
    }
    case 'ac': {
      // White split AC high on the wall.
      k.box('whiteAppliance', 0, z0, back + D / 2, W, h, D);
      k.box('steelDark', 0, z0 + 0.1, D / 2 + 0.005, W * 0.85, 0.08, 0.02);
      k.box('display', W / 2 - 0.4, z0 + h * 0.5, D / 2 + 0.005, 0.12, 0.04, 0.01);
      break;
    }
    case 'art': {
      k.box('walnut', 0, z0, back + 0.06, W, h, 0.12);
      k.box('carved', 0, z0 + 0.14, back + 0.13, W - 0.28, h - 0.28, 0.04);
      break;
    }
    case 'mirror': {
      const mr = Math.min(W, h) / 2;
      k.disc('walnut', 0, z0 + mr, back + 0.06, mr + 0.12, 0.1, 'z', 40);
      k.disc('mirror', 0, z0 + mr, back + 0.12, mr, 0.02, 'z', 40);
      break;
    }
    case 'mirrorTall':
    case 'mirrorArch': {
      k.box('walnut', 0, z0, back + 0.05, W, h - (it.kind === 'mirrorArch' ? W / 2 : 0), 0.1);
      k.box('mirror', 0, z0 + 0.12, back + 0.11, W - 0.24, h - 0.24 - (it.kind === 'mirrorArch' ? W / 2 - 0.12 : 0), 0.02);
      if (it.kind === 'mirrorArch') {
        k.disc('walnut', 0, z0 + h - W / 2, back + 0.04, W / 2, 0.08, 'z', 32);
        k.disc('mirror', 0, z0 + h - W / 2, back + 0.09, W / 2 - 0.12, 0.02, 'z', 32);
      }
      if (st === 'master') {
        // A brass sconce beside it.
        k.disc('brass', W / 2 + 0.5, z0 + h * 0.7, back + 0.03, 0.1, 0.04, 'z', 12);
        k.cyl('linenShade', W / 2 + 0.5, z0 + h * 0.7, back + 0.32, 0.17, 0.22, 0.4, 16);
      }
      break;
    }
    case 'mirrorOval': {
      // Walnut-framed oval floor mirror leaning on the wall.
      k.push(new THREE.Matrix4().makeRotationX(-0.07).setPosition(0, 0, back + 0.45));
      k.push(new THREE.Matrix4().makeScale(Math.min(W, 1.9) / 2, h / 2, 1).setPosition(0, z0 + h / 2, 0));
      k.disc('walnut', 0, 0, 0, 1, 0.1, 'z', 40);
      k.pop();
      k.push(new THREE.Matrix4().makeScale(Math.min(W, 1.9) / 2 - 0.12, h / 2 - 0.12, 1).setPosition(0, z0 + h / 2, 0.06));
      k.disc('mirror', 0, 0, 0, 1, 0.02, 'z', 40);
      k.pop();
      k.pop();
      break;
    }
    case 'shelf': {
      k.box('walnut', 0, z0, 0, W, 0.1, D);
      k.box('books', -W * 0.15, z0 + 0.1, 0, W * 0.55, 0.72, D * 0.7);
      k.cyl('potWhite', W * 0.3, z0 + 0.1, 0, 0.12, 0.1, 0.3, 12);
      k.ball('leafLight', W * 0.3, z0 + 0.6, 0, 0.2, 0.25, 0.2, 8);
      break;
    }
    case 'photos': {
      const frames: [number, number, number, number][] = [
        [-W * 0.25, 0.75, 0.55, 0.7],
        [W * 0.22, 0.95, 0.65, 0.5],
        [W * 0.2, 0.3, 0.5, 0.45],
        [-W * 0.28, 0.12, 0.45, 0.45],
      ];
      for (const [x, y, w, hh] of frames) {
        k.box('blackMetal', x, z0 + y, back + 0.03, w, hh, 0.05);
        k.box('photo', x, z0 + y + 0.06, back + 0.06, w - 0.12, hh - 0.12, 0.01);
      }
      break;
    }
    case 'crockery': {
      // Full-height fluted walnut: closed sides, a lit pooja niche in the middle with a brass diya and marigolds, a smoked-glass display above.
      const H = CEIL - 0.03;
      const sw = W / 3;
      for (const s of [-1, 1]) {
        const x = s * sw;
        k.box('walnut', x, 0, -0.03, sw, H, D - 0.06);
        k.box('fluted', x, 0.32, D / 2 - 0.03, sw - 0.04, H - 0.34, 0.05);
        k.box('brass', x - s * (sw / 2 - 0.2), 3.0, D / 2 + 0.01, 0.04, 1.6, 0.05);
      }
      k.box('walnutDark', 0, 0, D / 2 - 0.12, W, 0.3, 0.04);
      k.box('walnut', 0, 0, -0.03, sw, 2.85, D - 0.06);
      k.box('fluted', 0, 0.32, D / 2 - 0.03, sw - 0.04, 2.5, 0.05);
      k.box('oak', 0, 2.85, back + 0.12, sw, 2.7, 0.08);
      k.box('walnut', 0, 5.5, -0.03, sw, 0.12, D - 0.06);
      k.box('led', 0, 5.47, 0, sw - 0.2, 0.03, 0.08);
      k.disc('brass', 0, 2.88, 0.05, 0.42, 0.05, 'y', 24);
      k.cyl('brass', 0, 2.9, 0.05, 0.12, 0.07, 0.1, 14);
      k.ball('flame', 0, 3.07, 0.05, 0.03, 0.07, 0.03, 8);
      k.cyl('brass', -0.55, 2.9, -0.1, 0.12, 0.16, 0.45, 12);
      for (let i = 0; i <= 22; i++) {
        const t = i / 22;
        const x = -sw / 2 + 0.12 + t * (sw - 0.24);
        const y = 5.35 - Math.sin(t * Math.PI) * 0.55;
        k.ball('marigold', x, y, D / 2 - 0.15, 0.065, 0.065, 0.065, 8);
      }
      k.box('oak', 0, 5.62, back + 0.12, sw, H - 5.62 - 0.15, 0.08);
      for (const y of [6.55, 7.5]) k.box('walnut', 0, y, -0.03, sw - 0.04, 0.06, D - 0.2);
      for (const [y, n] of [
        [5.62, 3],
        [6.61, 4],
        [7.56, 3],
      ] as const)
        for (let i = 0; i < n; i++) k.disc('ceramic', -sw / 2 + (sw * (i + 0.5)) / n, y + 0.35, back + 0.35, 0.3, 0.04, 'z', 20);
      k.box('smokedGlass', 0, 5.62, D / 2 - 0.04, sw - 0.06, H - 5.62 - 0.18, 0.03);
      k.box('walnut', 0, H - 0.16, -0.03, sw, 0.16, D - 0.06);
      break;
    }
    case 'shoeCabinet': {
      k.box('walnut', 0, 0.5, 0, W, 2.6, D);
      k.box('fluted', 0, 0.55, D / 2 + 0.01, W - 0.1, 2.5, 0.03);
      for (let i = 1; i < Math.round(W / 1.3); i++) k.box('walnutDark', -W / 2 + (W * i) / Math.round(W / 1.3), 0.55, D / 2 + 0.03, 0.025, 2.5, 0.02);
      k.disc('brass', -W / 4, 3.15, 0, 0.3, 0.05, 'y');
      k.cyl('potWhite', W / 4, 3.1, 0, 0.18, 0.14, 0.4, 14);
      k.ball('leafLight', W / 4, 3.8, 0, 0.32, 0.36, 0.32, 8);
      break;
    }
    case 'panel': {
      k.box('walnut', 0, 0, back + 0.05, W, h || 3.3, 0.1);
      k.box('brass', 0, h || 3.3, back + 0.06, W, 0.04, 0.12);
      break;
    }
    case 'pendant': {
      // Smoked-glass pendant on a black cord.
      const pr = Math.min(W, D) / 2;
      k.cyl('blackMetal', 0, CEIL - 0.06, 0, 0.15, 0.15, 0.06, 16);
      k.cyl('blackMetal', 0, z0 + h * 0.9, 0, 0.012, 0.012, CEIL - (z0 + h * 0.9), 6);
      k.ball('smokedGlass', 0, z0 + h / 2, 0, pr, h / 2, pr, 20);
      k.ball('bulb', 0, z0 + h * 0.45, 0, 0.12, 0.14, 0.12, 10);
      break;
    }
    case 'dresser': {
      k.box('walnut', 0, z0, 0, W, h, D);
      k.box('walnutDark', 0, z0 + h / 2, D / 2 + 0.001, W - 0.1, 0.025, 0.02);
      k.box('stoneWhite', 0, z0 + h, 0, W + 0.02, 0.06, D + 0.02);
      k.box('brass', 0, z0 + h * 0.25, D / 2 + 0.02, 0.4, 0.04, 0.04);
      k.cyl('glass', -W / 4, z0 + h + 0.06, 0, 0.1, 0.12, 0.35, 12);
      k.disc('brass', W / 5, z0 + h + 0.08, 0, 0.25, 0.03, 'y');
      break;
    }
    case 'sconce': {
      k.disc('brass', 0, z0 + h / 2, back + 0.03, 0.12, 0.04, 'z', 12);
      k.box('brass', 0, z0 + h / 2, back + 0.2, 0.04, 0.04, 0.32);
      k.cyl('linenShade', 0, z0 + h * 0.2, back + 0.38, 0.17, 0.22, 0.42, 16);
      break;
    }
    case 'stool': {
      const sr = Math.min(r * 0.85, 0.6);
      k.cyl('cane', 0, 1.4, 0, sr, sr, 0.1, 24);
      k.cyl('walnut', 0, 1.33, 0, sr + 0.04, sr + 0.04, 0.07, 24);
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        k.box('walnut', Math.cos(a) * sr * 0.6, 0, Math.sin(a) * sr * 0.6, 0.09, 1.38, 0.09, -a, 0.1);
      }
      break;
    }
    case 'bench': {
      for (const [x, zz] of [
        [-W / 2 + 0.15, -D / 2 + 0.15],
        [W / 2 - 0.15, -D / 2 + 0.15],
        [-W / 2 + 0.15, D / 2 - 0.15],
        [W / 2 - 0.15, D / 2 - 0.15],
      ])
        k.box('walnut', x, 0, zz, 0.12, 1.4, 0.12);
      k.box('walnut', 0, 1.34, 0, W, 0.08, D);
      k.box('cane', 0, 1.42, 0, W - 0.25, 0.04, D - 0.2);
      k.box('mustard', W * 0.18, 1.46, 0, W * 0.38, 0.12, D + 0.06);
      for (const s of [-1, 1]) k.box('mustard', W * 0.18, 0.9, s * (D / 2 + 0.03), W * 0.38, 0.6, 0.03);
      break;
    }
    case 'desk': {
      k.box('walnut', 0, 2.38, 0, W, 0.12, D);
      if (st === 'b3') {
        // Wall-mounted desk: open shelves above with books, a globe and plants, a cork pin board.
        k.box('walnut', W / 2 - 0.8, 1.9, 0, 1.5, 0.48, D - 0.1);
        for (const y of [4.6, 5.75]) {
          k.box('walnut', 0, y, back + 0.45, W, 0.08, 0.9);
          books(k, -W / 4, y + 0.08, back + 0.45, 1.2);
        }
        k.disc('brass', W / 4, 4.69, back + 0.45, 0.2, 0.03, 'y');
        k.ball('globe', W / 4, 5.1, back + 0.45, 0.32, 0.32, 0.32, 16);
        k.cyl('potWhite', W / 3, 5.83, back + 0.45, 0.14, 0.11, 0.3, 12);
        k.ball('leafLight', W / 3, 6.35, back + 0.45, 0.24, 0.28, 0.24, 8);
        k.box('cork', -W / 5, 2.9, back + 0.03, Math.min(2.2, W * 0.45), 1.3, 0.04);
        for (let i = 0; i < 4; i++) k.box('paper', -W / 5 - 0.6 + i * 0.4, 3.2 + (i % 2) * 0.35, back + 0.055, 0.3, 0.4, 0.005);
        k.cyl('whiteAppliance', W / 2 - 0.6, 2.5, back + 0.4, 0.15, 0.2, 0.08, 14);
        k.cyl('whiteAppliance', W / 2 - 0.6, 2.58, back + 0.4, 0.03, 0.03, 1.0, 8);
        k.cyl('linenShade', W / 2 - 0.6, 3.5, back + 0.4, 0.25, 0.32, 0.4, 16);
      } else {
        for (const s of [-1, 1]) k.box('walnut', s * (W / 2 - 0.06), 0, 0, 0.12, 2.38, D);
        k.box('walnut', W / 2 - 0.85, 1.8, 0, 1.4, 0.55, D - 0.1);
        k.ball('glass', -W / 2 + 0.55, 2.75, back + 0.4, 0.22, 0.25, 0.22, 14);
        k.cyl('linenShade', -W / 2 + 0.55, 3.15, back + 0.4, 0.22, 0.3, 0.38, 16);
        books(k, 0.2, 2.5, back + 0.45, 1.0);
      }
      k.push(at(0, 0, D / 2 + 0.65, Math.PI));
      chair(k, 1.6, 1.6);
      k.pop();
      break;
    }
    case 'windowSeat': {
      k.box('oak', 0, 0, 0, W, 1.5, D);
      k.box('cushionWhite', 0, 1.5, 0.03, W - 0.12, 0.28, D - 0.1);
      k.box('mustard', -W / 2 + 0.8, 1.78, back + 0.3, 1.1, 1.0, 0.3, 0.2, -0.25);
      k.box('sage', W / 2 - 0.8, 1.78, back + 0.3, 1.1, 1.0, 0.3, -0.2, -0.25);
      break;
    }
    case 'tallCabinet':
    case 'appliance': {
      k.box('walnut', 0, 0, 0, W, 7.6, D);
      if (it.kind === 'appliance') {
        k.box('blackGlass', 0, 4.65, D / 2 + 0.005, W - 0.3, 1.0, 0.03);
        k.box('blackGlass', 0, 2.75, D / 2 + 0.005, W - 0.3, 1.6, 0.03);
        k.box('steel', 0, 4.15, D / 2 + 0.06, W - 0.6, 0.05, 0.06);
      } else {
        k.box('walnutDark', 0, 0.1, D / 2 + 0.005, 0.025, 7.4, 0.02);
        for (const s of [-1, 1]) k.box('brass', s * 0.12, 3.2, D / 2 + 0.02, 0.035, 1.4, 0.04);
      }
      break;
    }
    case 'uppers': {
      k.box('cabinetWhite', 0, z0, 0, W, h, D);
      const n = Math.max(1, Math.round(W / 1.5));
      for (let i = 1; i < n; i++) k.box('steelDark', -W / 2 + (W * i) / n, z0 + 0.05, D / 2 + 0.003, 0.02, h - 0.1, 0.01);
      for (let i = 0; i < n; i++) k.box('brass', -W / 2 + (W * (i + 0.5)) / n, z0 + 0.25, D / 2 + 0.02, 0.5, 0.035, 0.04);
      k.box('led', 0, z0 - 0.01, D / 2 - 0.15, W - 0.2, 0.02, 0.05);
      break;
    }
    case 'purifier': {
      k.box('whiteAppliance', 0, z0, back + D / 2, W, h, D);
      k.box('globe', 0, z0 + h * 0.55, D / 2 + 0.005, W * 0.6, h * 0.25, 0.01);
      break;
    }
    case 'rack': {
      // Ceiling pulley drying rack with a towel or two.
      for (let i = 0; i < 5; i++) k.disc('steel', 0, z0, -D / 2 + 0.2 + (i * (D - 0.4)) / 4, 0.03, W, 'x', 8);
      for (const s of [-1, 1]) {
        k.box('steelDark', s * (W / 2 - 0.15), z0 - 0.05, 0, 0.06, 0.12, D);
        k.cyl('paper', s * (W / 2 - 0.15), z0, 0, 0.01, 0.01, CEIL - z0, 4);
      }
      k.box('towel', -W / 5, z0 - 1.2, -D / 2 + 0.2 + (D - 0.4) / 4, 1.1, 1.2, 0.02);
      k.box('blue', W / 4, z0 - 0.9, -D / 2 + 0.2 + (3 * (D - 0.4)) / 4, 0.9, 0.9, 0.02);
      break;
    }
    case 'garden': {
      // Vertical garden on the balcony's end wall, with warm string lights above.
      k.box('walnut', 0, z0, back + 0.05, W, h, 0.08);
      const cols = Math.max(2, Math.round(W / 1.1));
      for (let row = 0; row < 3; row++)
        for (let c = 0; c < cols; c++) {
          const x = -W / 2 + (W * (c + 0.5)) / cols;
          const y = z0 + 0.4 + row * (h / 3);
          k.cyl('potWhite', x, y, back + 0.35, 0.24, 0.2, 0.42, 14);
          for (let i = 0; i < 5; i++) k.ball(i % 2 ? 'leaf' : 'leafLight', x + Math.cos(i * 1.3) * 0.18, y + 0.6 + (i % 2) * 0.12, back + 0.35 + Math.sin(i * 1.3) * 0.12, 0.13, 0.32, 0.05, 8, i, 0.6);
        }
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        k.ball('bulb', -W / 2 + t * W, z0 + h + 0.55 - Math.sin(t * Math.PI) * 0.4, back + 0.2, 0.045, 0.06, 0.045, 8);
      }
      break;
    }
    case 'lantern': {
      k.cyl('brass', 0, z0 + h, 0, 0.012, 0.012, CEIL - z0 - h, 6);
      k.cyl('brass', 0, z0 + h - 0.2, 0, 0.05, 0.3, 0.2, 16);
      k.cyl('glass', 0, z0 + 0.12, 0, 0.26, 0.26, h - 0.32, 16);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        k.box('brass', Math.cos(a) * 0.27, z0 + 0.1, Math.sin(a) * 0.27, 0.03, h - 0.3, 0.03);
      }
      k.cyl('brass', 0, z0, 0, 0.3, 0.26, 0.12, 16);
      k.ball('bulb', 0, z0 + h / 2, 0, 0.1, 0.13, 0.1, 10);
      break;
    }
  }
}

/** How much of b's footprint lies on a's. */
const shared = (a: Item, b: Item) =>
  (Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y))) / (b.w * b.d);
