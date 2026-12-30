import * as THREE from 'three';
import { contains, type Pt, type UnitLayout } from '@re/shared';
import { buildHomeParts } from './interior/build';
import type { MatKey } from './interior/materials';
import { angleDiff, bearing, doorViews, exitsOf, PASSAGE, type RoomShot } from './walk';

/**
 * Walking from room to room. The home is built in 3D (the same build the renders were made
 * from) and each room's render is laid back onto it from the spot it was taken, so moving
 * between those spots shows the rooms in true depth: you turn, walk through the doorway with a
 * gentle step, and arrive exactly on the next room's render. Each surface takes its colour from
 * whichever render sees it (a distance map from each spot says which do); the small all-round
 * render taken with each room covers what the main one doesn't reach.
 */

export const EYE = 5;
/** Distances in the visibility maps are stored as a fraction of this many feet. */
const FAR = 100;

// ---------------------------------------------------------------- the home in 3D

/** A plain colour for each finish, for the odd spot neither render sees (as shown on screen). */
const TONE: Partial<Record<MatKey, string>> = {
  paint: '#e9e2d6',
  ceiling: '#efebe4',
  skirt: '#c4c1bb',
  floor: '#d8d4cc',
  antiSkid: '#c4bdb1',
  walnut: '#5e4330',
  walnutDark: '#3f2c20',
  fluted: '#5a3f2c',
  oak: '#b58f66',
  cane: '#c9a870',
  linen: '#d8c9b0',
  curtain: '#e0d4be',
  bedding: '#ece7de',
  upholstery: '#d4c4a8',
  jute: '#b89a6c',
  rugVintage: '#94573f',
  rugNavy: '#2c3550',
  stoneWhite: '#ebe7e0',
  quartz: '#e2d8c6',
  stoneBeige: '#d6caB5',
  bandTile: '#e0d9cc',
  screen: '#111214',
  blackGlass: '#141517',
  leaf: '#3d6232',
  leafLight: '#55803a',
  terracotta: '#a75d3a',
};

const SKIP = new Set<MatKey>(['ao', 'aoEdge', 'glass']);
/** The renders have real potted plants (tools/render/scene.py: PLANTS) in place of these. */
const PLANTS = /^item:\d+:(plantTall|plant|planter)$/;

export interface Home3D {
  /** The home as seen while walking, with the renders laid onto it. */
  shown: THREE.Group;
  /** The same home for measuring distances from a spot. */
  probe: THREE.Scene;
  material: THREE.ShaderMaterial;
  /** Door leaves that stand open, by opening: each room's render has its own swung out of shot. */
  leaves: Map<number, THREE.Mesh[]>;
  leavesOf: (room: number) => number[];
  dispose: () => void;
}

function merged(parts: { key: MatKey; geo: THREE.BufferGeometry }[]) {
  let n = 0;
  let m = 0;
  for (const { geo } of parts) {
    n += geo.attributes.position.count;
    m += geo.index ? geo.index.count : geo.attributes.position.count;
  }
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const tone = new Float32Array(n * 3);
  const idx = new Uint32Array(m);
  // Screen values, as the renders are: straight from the hex, no colour management.
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  let v = 0;
  let k = 0;
  for (const { key, geo } of parts) {
    const p = geo.attributes.position;
    const q = geo.attributes.normal;
    const c = rgb(TONE[key] ?? '#cfc7ba');
    for (let i = 0; i < p.count; i++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], (v + i) * 3);
      if (q) nrm.set([q.getX(i), q.getY(i), q.getZ(i)], (v + i) * 3);
      tone.set(c, (v + i) * 3);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) idx[k++] = v + geo.index.getX(i);
    else for (let i = 0; i < p.count; i++) idx[k++] = v + i;
    v += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('tone', new THREE.BufferAttribute(tone, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

const GLSL_SKY = /* glsl */ `
  uniform sampler2D sky;
  uniform float skyOn;
  /** What the windows look out on, by direction (a full panorama, north in the middle). */
  vec3 skyAt(vec3 d) {
    float b = atan(d.x, -d.z);
    float e = asin(clamp(d.y, -1.0, 1.0));
    if (skyOn < 0.5) return mix(vec3(0.80, 0.85, 0.90), vec3(0.50, 0.64, 0.86), clamp(e * 1.6, 0.0, 1.0));
    return texture2D(sky, vec2(fract(0.5 + b / 6.2831853), 0.5 + e / 3.14159265)).rgb;
  }`;
export { GLSL_SKY };

const shownVertex = /* glsl */ `
  attribute vec3 tone;
  varying vec3 vPos;
  varying vec3 vTone;
  varying vec3 vNrm;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vPos = w.xyz;
    vTone = tone;
    vNrm = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

/**
 * Each surface coloured from the two renders either side of the step being walked: from both
 * where both see it (blended by how far along you are), from the one that does where only one
 * does. A render covers its span and ± lat; past that, its all-round companion fills in.
 */
const shownFragment = /* glsl */ `
  varying vec3 vPos;
  varying vec3 vTone;
  varying vec3 vNrm;
  uniform sampler2D texA;
  uniform sampler2D texB;
  uniform sampler2D fillA;
  uniform sampler2D fillB;
  uniform samplerCube depA;
  uniform samplerCube depB;
  uniform vec3 capA;
  uniform vec3 capB;
  uniform vec4 imgA;
  uniform vec4 imgB;
  uniform float mixB;
  uniform vec2 fills;
  const float PI = 3.14159265;
  ${GLSL_SKY}

  vec4 shot(sampler2D tex, sampler2D fill, float hasFill, samplerCube dep, vec3 cap, vec4 img, out float seen) {
    vec3 d = vPos - cap;
    float r = max(length(d), 1e-4);
    vec3 n = d / r;
    // Seen from the spot? Four looks a hair apart, so the edge between renders is soft.
    vec3 t1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 t2 = cross(n, t1);
    float lim = r - 0.25 - 0.04 * r;
    seen = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i == 0 ? 1.0 : i == 1 ? -1.0 : 0.0, i == 2 ? 1.0 : i == 3 ? -1.0 : 0.0) * 0.0022;
      vec4 s = textureCube(dep, n + t1 * o.x + t2 * o.y);
      seen += step(lim, (s.r + s.g / 255.0) * ${FAR.toFixed(1)}) * 0.25;
    }
    float b = atan(n.x, -n.z);
    float e = asin(clamp(n.y, -1.0, 1.0));
    float lon = mod(b - img.x + PI, 2.0 * PI) - PI;
    float u = 0.5 + lon / img.y;
    float v = 0.5 + e / (2.0 * img.z);
    if (u > 0.003 && u < 0.997 && v > 0.006 && v < 0.994) {
      if (img.w > 0.5) u = 1.0 - u;
      return texture2D(tex, vec2(u, v));
    }
    if (hasFill < 0.5) {
      seen = 0.0;
      return vec4(0.0);
    }
    float uf = 0.5 + lon / (2.0 * PI);
    if (img.w > 0.5) uf = 1.0 - uf;
    return texture2D(fill, vec2(uf, 0.5 + e / PI));
  }

  void main() {
    float sa;
    float sb;
    vec4 a = shot(texA, fillA, fills.x, depA, capA, imgA, sa);
    vec4 b = shot(texB, fillB, fills.y, depB, capB, imgB, sb);
    // Both see it: blend by how far along you are; one does: that one; neither: a plain colour,
    // as warm and as bright as the renders' own walls and floors.
    float wa = sa * (1.0 - mixB * sb);
    float wb = sb * (1.0 - (1.0 - mixB) * sa);
    float wf = (1.0 - sa) * (1.0 - sb);
    vec4 f = vec4(vTone * vec3(0.76, 0.69, 0.62) * (1.0 + 0.3 * abs(vNrm.y)), 1.0);
    vec4 c = (a * wa + b * wb + f * wf) / max(wa + wb + wf, 1e-4);
    gl_FragColor = vec4(c.rgb + skyAt(normalize(vPos - cameraPosition)) * (1.0 - c.a), 1.0);
  }`;

const probeVertex = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vPos = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

/** Distance from the spot, in two bytes (any GPU can draw to these). */
const probeFragment = /* glsl */ `
  varying vec3 vPos;
  uniform vec3 cap;
  void main() {
    float x = clamp(length(vPos - cap) / ${FAR.toFixed(1)}, 0.0, 1.0) * 255.0;
    gl_FragColor = vec4(floor(x) / 255.0, fract(x), 0.0, 1.0);
  }`;

export function shownMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: shownVertex,
    fragmentShader: shownFragment,
    side: THREE.DoubleSide,
    uniforms: {
      texA: { value: null },
      texB: { value: null },
      fillA: { value: null },
      fillB: { value: null },
      depA: { value: null },
      depB: { value: null },
      capA: { value: new THREE.Vector3() },
      capB: { value: new THREE.Vector3() },
      imgA: { value: new THREE.Vector4(0, Math.PI, 1, 0) },
      imgB: { value: new THREE.Vector4(0, Math.PI, 1, 0) },
      mixB: { value: 0 },
      /** Whether each room has its all-round render; without it, only the main render counts. */
      fills: { value: new THREE.Vector2(0, 0) },
      sky: { value: null },
      skyOn: { value: 0 },
    },
  });
}

/**
 * The home type as drawn, placed as this home is (mirrored across x and/or y), in feet with
 * x east, y up and z south, as the plan.
 */
export function buildHome3D(drawn: UnitLayout, mx: boolean, my: boolean): Home3D {
  const { parts, leafIn } = buildHomeParts(drawn);
  const material = shownMaterial();
  const probeMat = new THREE.ShaderMaterial({ vertexShader: probeVertex, fragmentShader: probeFragment, side: THREE.DoubleSide, uniforms: { cap: { value: new THREE.Vector3() } } });
  const place = <T extends THREE.Object3D>(g: T): T => {
    g.position.set(mx ? drawn.size[0] : 0, 0, my ? drawn.size[1] : 0);
    g.scale.set(mx ? -1 : 1, 1, my ? -1 : 1);
    return g;
  };
  const shown = place(new THREE.Group());
  const probeGroup = place(new THREE.Group());
  const probe = new THREE.Scene();
  probe.add(probeGroup);
  const body: typeof parts = [];
  const byLeaf = new Map<number, typeof parts>();
  for (const p of parts) {
    if (SKIP.has(p.key) || PLANTS.test(p.tag)) continue;
    const m = /^opening:(\d+):leaf$/.exec(p.tag);
    if (m) byLeaf.set(Number(m[1]), [...(byLeaf.get(Number(m[1])) ?? []), p]);
    else body.push(p);
  }
  const geos: THREE.BufferGeometry[] = [];
  const add = (list: typeof parts) => {
    const g = merged(list);
    geos.push(g);
    const a = new THREE.Mesh(g, material);
    const b = new THREE.Mesh(g, probeMat);
    a.frustumCulled = b.frustumCulled = false;
    shown.add(a);
    probeGroup.add(b);
    return [a, b];
  };
  add(body);
  const leaves = new Map<number, THREE.Mesh[]>();
  for (const [o, list] of byLeaf) leaves.set(o, add(list));
  const views = doorViews(drawn);
  const leavesOf = (room: number) => [drawn.openings.indexOf(views[room]?.via), ...Object.entries(leafIn).filter(([, s]) => s === room).map(([o]) => Number(o))].filter((o) => o >= 0);
  shown.updateMatrixWorld(true);
  probe.updateMatrixWorld(true);
  return {
    shown,
    probe,
    material,
    leaves,
    leavesOf,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      material.dispose();
      probeMat.dispose();
    },
  };
}

/** Shows every leaf but those swung out of shot for these rooms. */
export function showLeaves(home: Home3D, rooms: number[]) {
  const out = new Set(rooms.flatMap(home.leavesOf));
  for (const [o, meshes] of home.leaves) for (const m of meshes) m.visible = !out.has(o);
}

/** How far it is from a room's spot to the nearest surface, every way round. */
export function distanceMap(gl: THREE.WebGLRenderer, home: Home3D, room: number, at: Pt): THREE.WebGLCubeRenderTarget {
  const rt = new THREE.WebGLCubeRenderTarget(512, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
  const cam = new THREE.CubeCamera(0.05, FAR * 2, rt);
  cam.position.set(at[0], EYE, at[1]);
  cam.updateMatrixWorld(true);
  const mat = (home.probe.children[0].children[0] as THREE.Mesh).material as THREE.ShaderMaterial;
  mat.uniforms.cap.value.set(at[0], EYE, at[1]);
  showLeaves(home, [room]);
  const clear = gl.getClearColor(new THREE.Color());
  const alpha = gl.getClearAlpha();
  gl.setClearColor(0xffffff, 1);
  cam.update(gl, home.probe);
  gl.setClearColor(clear, alpha);
  return rt;
}

// ---------------------------------------------------------------- the walk

/** Rooms from one to another, through doorways (fewest steps). */
export function routeOf(layout: UnitLayout, shots: RoomShot[], from: number, to: number): number[] | null {
  const prev = new Map<number, number>([[from, -1]]);
  const queue = [from];
  while (queue.length) {
    const r = queue.shift()!;
    if (r === to) break;
    for (const e of exitsOf(layout, r, shots[r].at))
      if (!prev.has(e.to)) {
        prev.set(e.to, r);
        queue.push(e.to);
      }
  }
  if (!prev.has(to)) return null;
  const out = [to];
  while (out[0] !== from) out.unshift(prev.get(out[0])!);
  return out;
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  roll: number;
  /** 0 → 1 through the turn and the walk. */
  k: number;
  /** The step of the route being walked (between rooms[leg] and rooms[leg + 1]) and how far the next render has come in. */
  leg: number;
  mix: number;
}

export interface Walk {
  rooms: number[];
  ms: number;
  /** Where you face on arriving. */
  endYaw: number;
  pose: (t: number) => Pose;
}

const lerpAngle = (a: number, b: number, k: number) => a + angleDiff(b, a) * k;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The walk from one room's spot to another's: through each doorway square on (a step either
 * side of it), smoothly curved, at an easy pace with a slight bob, settling facing into the
 * room.
 */
export function planWalk(layout: UnitLayout, shots: RoomShot[], from: number, to: number, yaw0: number, hfov: number): Walk | null {
  const rooms = routeOf(layout, shots, from, to);
  if (!rooms || rooms.length < 2) return null;
  const pts: Pt[] = [shots[from].at];
  const caps = [0];
  for (let i = 0; i + 1 < rooms.length; i++) {
    const r = rooms[i];
    const q = rooms[i + 1];
    const e = exitsOf(layout, r, shots[r].at).find((x) => x.to === q);
    if (!e) return null;
    const [a, b] = e.ends;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let n: Pt = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    if (!contains(layout.rooms[q].outline, [e.at[0] + n[0] * 0.6, e.at[1] + n[1] * 0.6])) n = [-n[0], -n[1]];
    const prev = pts[pts.length - 1];
    const next = shots[q].at;
    const k1 = Math.min(1.3, 0.45 * Math.hypot(prev[0] - e.at[0], prev[1] - e.at[1]));
    const k2 = Math.min(1.3, 0.45 * Math.hypot(next[0] - e.at[0], next[1] - e.at[1]));
    pts.push([e.at[0] - n[0] * k1, e.at[1] - n[1] * k1], e.at, [e.at[0] + n[0] * k2, e.at[1] + n[1] * k2], next);
    caps.push(pts.length - 1);
  }
  const curve = new THREE.CatmullRomCurve3(
    pts.map(([x, y]) => new THREE.Vector3(x, 0, y)),
    false,
    'centripetal',
  );
  // Arc length along the curve, to walk it at an even pace.
  const N = 48 * pts.length;
  const ts: number[] = [];
  const ss: number[] = [];
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  let s = 0;
  curve.getPoint(0, w);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    curve.getPoint(t, v);
    s += v.distanceTo(w);
    w.copy(v);
    ts.push(t);
    ss.push(s);
  }
  const length = s;
  const capS = caps.map((ci) => ss[Math.round((ci / (pts.length - 1)) * N)]);
  capS[capS.length - 1] = length;
  const at = (d: number, out: THREE.Vector3) => {
    const x = Math.min(length, Math.max(0, d));
    let lo = 0;
    let hi = N;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (ss[m] < x) lo = m;
      else hi = m;
    }
    const f = ss[hi] > ss[lo] ? (x - ss[lo]) / (ss[hi] - ss[lo]) : 0;
    return curve.getPoint(ts[lo] + (ts[hi] - ts[lo]) * f, out);
  };
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  // Where you look as you walk: a few steps ahead, averaged, so the view turns gently
  // through doorways instead of following every bend underfoot.
  const heading = (d: number) => {
    const a = Math.min(d, length - 0.05);
    at(Math.max(0, a - 0.3), p0);
    let sx = 0;
    let sz = 0;
    for (const ahead of [1.5, 3, 4.5]) {
      at(Math.min(length, a + ahead), p1);
      const L = Math.hypot(p1.x - p0.x, p1.z - p0.z) || 1;
      sx += (p1.x - p0.x) / L;
      sz += (p1.z - p0.z) / L;
    }
    return bearing([0, 0], [sx, sz]);
  };

  const B = shots[to];
  const t0 = heading(0);
  const tEnd = heading(length);
  const lim = B.span / 2 - hfov / 2 - 0.12;
  const inB = (y: number) => Math.abs(angleDiff(y, B.yaw)) < lim;
  // Into a hall you keep facing the way you walk, or turn on down it if that is up against a
  // wall; into a room you finish turned towards its best view, by no more than a glance aside.
  const hall = PASSAGE.test(layout.rooms[to].name);
  const aside = angleDiff(B.look, tEnd);
  const walled = !!B.open && B.open(tEnd) < B.open(B.yaw) * 0.85;
  // (Back at the front door you turn round to the home: the door itself would fill the view.)
  const home = B.from < 0;
  const ahead = home || !inB(tEnd) ? B.look : hall ? (walled ? B.yaw : tEnd) : tEnd + Math.max(-1, Math.min(1, aside));
  // A doorway within about 100° of where you look: turn to it, then walk. One right behind
  // you: step back through it still facing the same way, if the next room's render reaches
  // that way and that is a fair view of it; otherwise turn as you walk.
  const single = rooms.length === 2;
  const mode: 'walk' | 'back' | 'glide' = Math.abs(angleDiff(t0, yaw0)) <= 1.75 || !single ? 'walk' : !hall && inB(yaw0) && Math.abs(angleDiff(yaw0, B.look)) < 1.2 ? 'back' : 'glide';
  const endYaw = mode === 'back' ? yaw0 : ahead;
  const turn = mode === 'walk' ? angleDiff(t0, yaw0) : 0;
  const spin = mode === 'glide' ? angleDiff(endYaw, yaw0) : 0;
  const turnMs = Math.abs(turn) > 0.1 ? Math.min(800, 240 + Math.abs(turn) * 300) : 0;
  const walkMs = Math.min(4200, Math.max(1150, 520 + length * 125)) + (mode === 'glide' ? Math.abs(spin) * 160 : 0);
  const ms = turnMs + walkMs;

  // An easy pace: speed builds over the first fifth and eases off over the last third.
  const M = 120;
  const speed = (k: number) => sstep(0, 0.2, k) * sstep(1, 0.68, k);
  const cum = [0];
  for (let i = 1; i <= M; i++) cum.push(cum[i - 1] + speed((i - 0.5) / M));
  const progress = (k: number) => {
    const x = Math.min(M, Math.max(0, k * M));
    const i = Math.floor(x);
    return (i >= M ? cum[M] : cum[i] + (cum[i + 1] - cum[i]) * (x - i)) / cum[M];
  };
  const STRIDE = 2.3;
  const pos = new THREE.Vector3();

  const pose = (t: number): Pose => {
    const k = Math.min(1, Math.max(0, t / ms));
    const tw = Math.max(0, t - turnMs) / walkMs;
    const kw = Math.min(1, tw);
    const d = progress(kw) * length;
    at(d, pos);
    const pace = speed(kw);
    const phase = d / STRIDE;
    let yaw: number;
    if (t < turnMs) yaw = yaw0 + turn * easeInOut(t / turnMs);
    else if (mode === 'back') yaw = yaw0;
    else if (mode === 'glide') yaw = yaw0 + spin * sstep(0.05, 0.85, kw);
    else yaw = lerpAngle(heading(d), endYaw, sstep(home ? 0.35 : 0.62, 1, kw));
    // Which step of the route: between the spots either side of where you are.
    let leg = 0;
    while (leg < capS.length - 2 && d > capS[leg + 1]) leg++;
    const f = (d - capS[leg]) / Math.max(1e-3, capS[leg + 1] - capS[leg]);
    // Just a hint of each step: the eye dips about a quarter of an inch, no sway or tilt.
    return {
      x: pos.x,
      y: EYE - (0.5 - 0.5 * Math.cos(2 * Math.PI * phase)) * 0.022 * pace,
      z: pos.z,
      yaw,
      roll: 0,
      k,
      leg,
      mix: sstep(0.22, 0.78, f),
    };
  };
  return { rooms, ms, endYaw, pose };
}
