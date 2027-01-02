import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { addEffect, addTail, Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { CameraControls, ContactShadows, Environment, Lightformer, Line } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bounds, boxesOf, contains, innerPoint, isRect, roomSize, windowSides, type LayoutRoom, type Pt, type Side, type UnitLayout } from '@re/shared';
import { Projector, type Anchor } from './Projector';
import { Person } from './icons';
import { buildRailings, buildShafts, buildShaftWalls, buildSolids, buildWalls, DOOR_HEIGHT, entryOf, furnish, furnishItems, toPlan, WALL_H, type Piece, type WallPiece } from './model';
import { join, meets, place, SHAPES, type Part } from './solid';

/**
 * S3 — the home as a roofless 3D model you can turn, built from its traced
 * layout. Hover a room to see its name and size; click to glide into it.
 *
 * A picture is drawn only when something in it changes, and the shadows only while the home itself
 * moves: whatever moves here asks for its next frame, and a home at rest costs nothing.
 */

export type ViewMove = { type: 'angle' } | { type: 'top' } | { type: 'turn'; by: number } | { type: 'room'; index: number | null };
export type ViewCommand = { n: number } & ViewMove;

export interface DollhouseProps {
  layout: UnitLayout;
  /** What lies beyond each side of the building (for the window views). */
  edges: Record<Side, string>;
  /** Index into rooms then outdoor spaces. */
  hovered: number | null;
  selected: number | null;
  onHover: (i: number | null) => void;
  onSelect: (i: number | null) => void;
  command: ViewCommand | null;
  /** Camera heading, radians (for the compass). */
  onHeading?: (rad: number) => void;
  compact?: boolean;
  /** Step inside a room (index into rooms) for the walk-through. */
  onWalk?: (i: number) => void;
  /** The figure is being dragged over the home: the floor spots call out. */
  seeking?: boolean;
  /** Filled with a lookup of the room (index into rooms) under a point on screen. */
  pickRef?: React.MutableRefObject<((x: number, y: number) => number | null) | null>;
}

// ---------------------------------------------------------------- drawing only on change

/** After a rest the clock goes on from now, or the first step of a move would jump over all of it. */
function Pause() {
  const clock = useThree((s) => s.clock);
  useEffect(() => {
    let rested = false;
    const tail = addTail(() => void (rested = true));
    const start = addEffect(() => {
      if (rested) clock.oldTime = performance.now() - 16;
      rested = false;
    });
    return () => (tail(), start());
  }, [clock]);
  return null;
}

/** When someone last did something here, for what may rest after a while. */
let touched = 0;
const touch = () => void (touched = performance.now());
/** Draws again when any of these change. */
function Redraw({ on }: { on: unknown[] }) {
  const invalidate = useThree((s) => s.invalidate);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => (touch(), invalidate()), on);
  return null;
}

// ---------------------------------------------------------------- walk-in spots

/** Where you'd stand in each room: the circle on its floor, in plan feet. */
const spotsOf = (layout: UnitLayout): Pt[] => layout.rooms.map((r) => innerPoint(r.outline));
const SPOT_R = 1.05;
const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const groundAt = (ray: THREE.Ray, out = new THREE.Vector3()) => ray.intersectPlane(GROUND, out);

const DISC = new THREE.CircleGeometry(SPOT_R, 40);
const RING = new THREE.RingGeometry(SPOT_R * 0.8, SPOT_R, 48);
const WHITE = new THREE.Color('#ffffff');
const BRASS = new THREE.Color('#f0cf96');

/**
 * A soft circle on the floor of each room, like the spot under the cursor in
 * a street-level map: quiet until you near it, then it lights up and grows.
 * Drawn over the furniture so it is never hidden.
 */
function Spot({ at, on, seeking }: { at: THREE.Vector3; on: boolean; seeking: boolean }) {
  const g = useRef<THREE.Group>(null);
  const k = useRef(0);
  const disc = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }), []);
  const ring = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false }), []);
  useFrame(({ clock, invalidate }, dt) => {
    k.current += ((on ? 1 : 0) - k.current) * Math.min(1, dt * 12);
    if (Math.abs((on ? 1 : 0) - k.current) < 0.002) k.current = on ? 1 : 0;
    else invalidate();
    if (seeking) invalidate();
    const t = k.current;
    const pulse = seeking && !on ? 1 + 0.07 * Math.sin(clock.elapsedTime * 5) : 1;
    g.current?.scale.setScalar((1 + 0.4 * t) * pulse);
    ring.color.lerpColors(WHITE, BRASS, t);
    disc.color.lerpColors(WHITE, BRASS, t);
    ring.opacity = (seeking ? 0.85 : 0.5) + 0.45 * t;
    disc.opacity = (seeking ? 0.16 : 0.08) + 0.22 * t;
  });
  return (
    <group ref={g} position={at} rotation-x={-Math.PI / 2}>
      <mesh geometry={DISC} material={disc} renderOrder={10} raycast={() => null} />
      <mesh geometry={RING} material={ring} renderOrder={11} raycast={() => null} />
    </group>
  );
}

/**
 * The front door: a brass leaf that swings smoothly open into the home once the walls are up,
 * with a soft pulse on the floor inside it, so the way in reads at a glance. The pulse rests when
 * nobody has touched the home for a while.
 */
const PULSE = 2400;
const REST = 20_000;
function EntryDoor({ a, b, inward, W, H, delay = 1.7, onOpen }: { a: Pt; b: Pt; inward: Pt; W: number; H: number; delay?: number; /** Open, and all of the home in its place. */ onOpen: () => void }) {
  const hinge = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const t = useRef(0);
  const opened = useRef(false);
  /** When the pulse began; 0 while it rests. */
  const began = useRef(0);
  const next = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(next.current), []);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#f0cf96', transparent: true, depthWrite: false, opacity: 0 }), []);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const d: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const OPEN = (100 * Math.PI) / 180;
  // Leaf direction for an opening angle: along the wall when shut, turned towards the inside.
  const aim = (th: number) => {
    const x = d[0] * Math.cos(th) + inward[0] * Math.sin(th);
    const z = d[1] * Math.cos(th) + inward[1] * Math.sin(th);
    return Math.atan2(-z, x);
  };
  useFrame(({ gl, invalidate }, dt) => {
    pulse(invalidate);
    if (opened.current) return;
    t.current += Math.min(dt, 1 / 30);
    const k = still ? 1 : Math.min(1, Math.max(0, (t.current - delay) / 1.6));
    // Ease in and out, with a touch of settle at the end.
    const e = k < 1 ? 0.5 - 0.5 * Math.cos(Math.PI * k) : 1;
    hinge.current?.rotation.set(0, aim(OPEN * e), 0);
    gl.shadowMap.needsUpdate = true;
    invalidate();
    opened.current = k === 1;
    if (opened.current) onOpen();
  });
  const pulse = (invalidate: () => void) => {
    const now = performance.now();
    if (!opened.current && t.current < delay + 0.8) return;
    if (!began.current && now - touched < REST) began.current = now;
    const at = now - began.current;
    const rest = !began.current || (at % PULSE < 100 && now - touched > REST);
    if (rest) began.current = 0;
    const p = (at % PULSE) / PULSE;
    ring.current?.scale.setScalar(0.6 + p * 1.2);
    ringMat.opacity = rest ? 0 : 0.8 * (1 - p);
    // Slow and soft: thirty pictures a second are plenty for it.
    clearTimeout(next.current);
    if (!rest) next.current = setTimeout(invalidate, 30);
  };
  const cx = (a[0] + b[0]) / 2 + inward[0] * 2 - W / 2;
  const cz = (a[1] + b[1]) / 2 + inward[1] * 2 - H / 2;
  return (
    <group>
      <group ref={hinge} position={[a[0] - W / 2, 0, a[1] - H / 2]} rotation={[0, aim(0), 0]}>
        <mesh geometry={SHAPES.box} material={ENTRY_MAT} position={[len / 2, 0, 0]} scale={[len - 0.1, DOOR_HEIGHT - 0.05, 0.2]} castShadow />
        <mesh geometry={SHAPES.box} material={KNOB_MAT} position={[len - 0.55, 3, 0.16]} scale={[0.12, 0.12, 0.12]} />
      </group>
      <mesh ref={ring} position={[cx, 0.07, cz]} rotation-x={-Math.PI / 2} material={ringMat} renderOrder={9} raycast={() => null}>
        <ringGeometry args={[1.4, 1.65, 48]} />
      </mesh>
    </group>
  );
}

/** Fills `pickRef` with a lookup of the room under a point on screen (for dropping the figure). */
function Picker({ layout, pickRef }: { layout: UnitLayout; pickRef: NonNullable<DollhouseProps['pickRef']> }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const v = new THREE.Vector3();
    pickRef.current = (x, y) => {
      const r = gl.domElement.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
      ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (!groundAt(ray.ray, v)) return null;
      const p = toPlan(layout, v.x, v.z);
      const i = layout.rooms.findIndex((room) => contains(room.outline, p));
      return i < 0 ? null : i;
    };
    return () => {
      pickRef.current = null;
    };
  }, [camera, gl, layout, pickRef]);
  return null;
}

// ---------------------------------------------------------------- textures

function canvasTexture(size: number, feet: number, paint: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / feet, 1 / feet);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let rnd = 7;
const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);

function planks(base: [number, number, number], rows: number, s: number, g: CanvasRenderingContext2D, seam: string) {
  const h = s / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rand() * s * 0.5;
    while (x < s) {
      const len = s * (0.35 + rand() * 0.45);
      const k = 0.9 + rand() * 0.16;
      g.fillStyle = `rgb(${base.map((v) => Math.min(255, Math.round(v * k))).join(',')})`;
      g.fillRect(x, r * h, len, h);
      // Grain.
      g.globalAlpha = 0.06;
      for (let i = 0; i < 5; i++) {
        g.fillStyle = rand() > 0.5 ? '#000' : '#fff';
        g.fillRect(x, r * h + rand() * h, len, 1 + rand() * 1.5);
      }
      g.globalAlpha = 1;
      g.fillStyle = seam;
      g.fillRect(x, r * h, 1.5, h);
      x += len;
    }
    g.fillStyle = seam;
    g.fillRect(0, r * h, s, 1.5);
  }
}

function tiles(base: string, n: number, s: number, g: CanvasRenderingContext2D, grout: string) {
  const w = s / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      g.fillStyle = base;
      g.fillRect(i * w, j * w, w, w);
      g.globalAlpha = 0.04 + rand() * 0.05;
      g.fillStyle = rand() > 0.5 ? '#000' : '#fff';
      g.fillRect(i * w, j * w, w, w);
      g.globalAlpha = 1;
    }
  g.fillStyle = grout;
  for (let i = 0; i <= n; i++) {
    g.fillRect(i * w - 1, 0, 2, s);
    g.fillRect(0, i * w - 1, s, 2);
  }
}

let floorMats: Record<string, THREE.MeshStandardMaterial> | null = null;
function floorMaterials() {
  if (floorMats) return floorMats;
  const wood = canvasTexture(512, 9, (g, s) => planks([201, 164, 122], 8, s, g, 'rgba(70,45,20,.35)'));
  const deck = canvasTexture(512, 7, (g, s) => planks([150, 118, 86], 10, s, g, 'rgba(30,18,8,.55)'));
  const stone = canvasTexture(512, 8, (g, s) => tiles('#e6dfd3', 4, s, g, 'rgba(120,100,75,.28)'));
  const tile = canvasTexture(512, 4, (g, s) => tiles('#d9dcda', 4, s, g, 'rgba(70,80,85,.28)'));
  const m = (map: THREE.Texture, roughness: number) => new THREE.MeshStandardMaterial({ map, roughness, metalness: 0 });
  floorMats = { wood: m(wood, 0.62), deck: m(deck, 0.8), stone: m(stone, 0.45), tile: m(tile, 0.35) };
  return floorMats;
}

const floorOf = (r: LayoutRoom) =>
  r.kind === 'outdoor' ? 'deck' : r.kind === 'bath' || r.kind === 'kitchen' ? 'tile' : r.kind === 'foyer' ? 'stone' : 'wood';

// ---------------------------------------------------------------- shapes

const glowing = new Map<string, THREE.Material>();
const GLASS_MAT = new THREE.MeshPhysicalMaterial({ color: '#cfe4ee', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false });
const STEEL = '#b9bfc4';
const STEEL_MAT = new THREE.MeshStandardMaterial({ color: STEEL, roughness: 0.35, metalness: 0.5 });
/** Every other colour: written into the shapes, so that all of them are one material. */
const PAINT_MAT = new THREE.MeshStandardMaterial({ roughness: 0.78, vertexColors: true });
function mat(color: string, glow = false): Pick<Part, 'material' | 'color'> {
  if (color === 'glass') return { material: GLASS_MAT };
  if (glow) {
    if (!glowing.has(color)) glowing.set(color, new THREE.MeshStandardMaterial({ color, roughness: color === STEEL ? 0.35 : 0.78, metalness: color === STEEL ? 0.5 : 0, emissive: color, emissiveIntensity: 0.6 }));
    return { material: glowing.get(color)! };
  }
  return color === STEEL ? { material: STEEL_MAT } : { material: PAINT_MAT, color };
}

const WALL_MAT = new THREE.MeshStandardMaterial({ color: '#f3eee6', roughness: 0.92 });
const CAP_MAT = new THREE.MeshStandardMaterial({ color: '#d6cab7', roughness: 0.9 });
const DOOR_MAT = new THREE.MeshStandardMaterial({ color: '#7a5a40', roughness: 0.6 });
/** The front door, in brass so it reads at a glance. */
const ENTRY_MAT = new THREE.MeshStandardMaterial({ color: '#d9a85f', roughness: 0.35, metalness: 0.55, emissive: '#b8823c', emissiveIntensity: 0.35 });
const KNOB_MAT = new THREE.MeshStandardMaterial({ color: '#5a4230', roughness: 0.78 });
const SLAB_MAT = new THREE.MeshStandardMaterial({ color: '#cbbfae', roughness: 0.95 });

function shapeOf(pts: [number, number][], W: number, H: number) {
  return new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x - W / 2, -(y - H / 2))));
}

// ---------------------------------------------------------------- parts

function wallParts(p: WallPiece): Part[] {
  const glass = p.finish === 'glass';
  const material = glass ? GLASS_MAT : p.finish === 'entry' ? ENTRY_MAT : p.finish === 'door' ? DOOR_MAT : WALL_MAT;
  const wall: Part = { shape: 'box', material, at: place(p.x, p.y0, p.z, -p.rot, p.len, p.y1 - p.y0, p.thick), casts: !glass, takes: true };
  return glass || p.y1 < WALL_H - 0.01 ? [wall] : [wall, { shape: 'box', material: CAP_MAT, at: place(p.x, p.y1, p.z, -p.rot, p.len, 0.04, p.thick + 0.01) }];
}

/** Furniture, from its own frame into the home's. */
function pieceParts({ x, z, rot, pieces }: { x: number; z: number; rot: number; pieces: Piece[] }): Part[] {
  const frame = place(x, 0, z, rot);
  return pieces.flatMap((p) => {
    // Tall pieces (wardrobes, fridges) are cut at the same height as the walls.
    const h = p.shape === 'box' ? Math.min(p.h, WALL_H - p.y) : p.h;
    return h <= 0 ? [] : [{ shape: p.shape, ...mat(p.color, p.glow), at: place(p.x, p.y, p.z, 0, p.w, h, p.d).premultiply(frame), casts: p.color !== 'glass' && h > 0.1, takes: true }];
  });
}

function Solids({ parts }: { parts: Part[] }) {
  const solids = useMemo(() => join(parts), [parts]);
  return solids.map((s, i) => <mesh key={i} geometry={s.geometry} material={s.material} castShadow={s.casts} receiveShadow={s.takes} raycast={() => null} />);
}

/** The camera's moves: arriving, preset views, and gliding to a room. */
function Rig({ layout, command, onHeading }: { layout: UnitLayout; command: ViewCommand | null; onHeading?: (r: number) => void }) {
  const ref = useRef<CameraControls>(null);
  const invalidate = useThree((s) => s.invalidate);
  const [W, H] = layout.size;
  const span = Math.max(W, H * 0.9);
  // Far enough back for the whole home to fit across, on a tall screen as on a wide one.
  const tall = useThree((s) => s.size.height);
  const aspect = useThree((s) => Math.round((s.size.width / Math.max(1, s.size.height)) * 20) / 20);
  const dist = span * Math.max(2.05, 2.6 / Math.max(aspect, 0.4));
  // On a tall screen there is height to spare: seen from higher up, the home fills more of it.
  const tilt = aspect < 1.1 ? 0.6 : 0.82;
  const arrived = useRef(false);
  const roomBox = (i: number) => {
    const all = [...layout.rooms, ...layout.outdoor];
    if (!all[i]) return null;
    const b = bounds(all[i].outline);
    return new THREE.Box3(new THREE.Vector3(b.x - W / 2, 0, b.y - H / 2), new THREE.Vector3(b.x + b.w - W / 2, WALL_H, b.y + b.h - H / 2));
  };

  // The view asked for last (turning it doesn't make it another one).
  const view = useRef<Exclude<ViewMove, { type: 'turn' }>>({ type: 'angle' });
  const go = (c: CameraControls, to: typeof view.current, afresh: boolean) => {
    if (to.type === 'top') {
      // Square to the screen, whichever way round it is nearest to, and all of it between the bars.
      const q = Math.round(c.azimuthAngle / (Math.PI / 2));
      const [w, h] = q % 2 ? [H, W] : [W, H];
      const cam = c.camera as THREE.PerspectiveCamera;
      const half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      // (In a low window, the buttons along the bottom take a good part of it.)
      const free = Math.min(0.72, 1 - 104 / tall);
      const far = Math.max(h / (2 * half * free), w / (2 * half * cam.aspect * 0.74)) + WALL_H;
      c.setTarget(0, 0, 0, true);
      c.setFocalOffset(0, Math.max(span * 0.06, (32 * 2 * half * far) / tall), 0, true);
      c.rotateTo((q * Math.PI) / 2, 0.0001, true);
      c.dollyTo(far, true);
      return;
    }
    const box = to.type === 'room' && to.index !== null ? roomBox(to.index) : null;
    if (box) {
      c.rotatePolarTo(0.78, true);
      c.fitToBox(box, true, { paddingTop: 2, paddingBottom: 2, paddingLeft: 2, paddingRight: 2 });
      return;
    }
    c.setTarget(0, 0, 0, true);
    c.setFocalOffset(0, span * 0.06, 0, true);
    if (to.type === 'angle' && afresh) c.rotateTo(Math.PI * 0.12, tilt, true);
    else c.rotatePolarTo(tilt, true);
    c.dollyTo(dist, true);
  };

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    // The window changed shape: the same view again, to fit it, from the side it is seen from now.
    if (arrived.current) return void (go(c, view.current, false), invalidate());
    // Arrive from straight above, as the floor plan was seen, then tilt into 3D.
    c.setLookAt(0, dist * 1.25, 0.01, 0, 0, 0, false);
    // Held a little high, clear of the controls along the bottom.
    c.setFocalOffset(0, span * 0.06, 0, false);
    const t = setTimeout(() => {
      arrived.current = true;
      c.rotateTo(Math.PI * 0.12, tilt, !still);
      c.dollyTo(dist, !still);
      invalidate();
    }, still ? 0 : 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dist, invalidate]);

  // A command already there when this home mounted belongs to the home before it.
  const stale = useRef(command?.n);
  useEffect(() => {
    const c = ref.current;
    if (!c || !command || command.n === stale.current) return;
    if (command.type === 'turn') return void c.rotate(command.by, 0, true);
    view.current = command;
    go(c, command, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.n]);

  return (
    <CameraControls
      ref={ref}
      makeDefault
      minDistance={12}
      maxDistance={Math.max(span * 3.2, dist * 1.3)}
      maxPolarAngle={1.32}
      smoothTime={0.55}
      draggingSmoothTime={0.12}
      mouseButtons={{ left: 1, middle: 0, right: 0, wheel: 16 }}
      // (By camera-controls 3's numbers: one finger turns it, two fingers pinch and turn.)
      touches={{ one: 64, two: 32768, three: 0 }}
      onChange={() => {
        touch();
        if (ref.current) onHeading?.(ref.current.azimuthAngle);
      }}
    />
  );
}

/** Walls rise and furniture settles in as the home arrives. */
const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function Rise({ children, delay, from: start = 0.02 }: { children: React.ReactNode; delay: number; from?: number }) {
  const g = useRef<THREE.Group>(null);
  const t = useRef(0);
  const from = still ? 1 : start;
  useFrame(({ gl, invalidate }, dt) => {
    if (!g.current || still || t.current > 2.5) return;
    gl.shadowMap.needsUpdate = true;
    invalidate();
    t.current += Math.min(dt, 1 / 30);
    const k = Math.min(1, Math.max(0, (t.current - delay) / 1.1));
    const e = 1 - Math.pow(1 - k, 3);
    g.current.scale.y = from + (1 - from) * e;
    g.current.visible = k > 0 || from > 0.01;
  });
  return (
    <group ref={g} scale={[1, from, 1]}>
      {children}
    </group>
  );
}

function Highlight({ room, W, H, strong }: { room: LayoutRoom; W: number; H: number; strong: boolean }) {
  const geo = useMemo(() => new THREE.ShapeGeometry(shapeOf(room.outline, W, H)), [room, W, H]);
  const pts = useMemo(() => [...room.outline, room.outline[0]].map(([x, y]) => new THREE.Vector3(x - W / 2, 0.12, y - H / 2)), [room, W, H]);
  return (
    <group>
      <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.09, 0]}>
        <meshBasicMaterial color="#f0cf96" transparent opacity={strong ? 0.3 : 0.2} depthWrite={false} />
      </mesh>
      <Line points={pts} color="#f0cf96" lineWidth={strong ? 3 : 2} />
    </group>
  );
}

/** Sides of the home with windows on its outer walls. */
function viewSides(layout: UnitLayout): Side[] {
  const [W, H] = layout.size;
  const s = new Set<Side>();
  layout.rooms.forEach((r) =>
    windowSides(layout, r).forEach((x) => {
      const b = bounds(r.outline);
      if ((x === 'top' && b.y < 0.1) || (x === 'bottom' && b.y + b.h > H - 0.1) || (x === 'left' && b.x < 0.1) || (x === 'right' && b.x + b.w > W - 0.1)) s.add(x);
    }),
  );
  return [...s];
}

function Home({
  layout,
  hovered,
  selected,
  onHover,
  onSelect,
  onWalk,
  spot,
  onSpot,
  onOpen,
  seeking = false,
}: Omit<DollhouseProps, 'command' | 'onHeading' | 'edges' | 'compact' | 'pickRef'> & { spot: number | null; onSpot: (i: number | null) => void; onOpen: () => void }) {
  const [W, H] = layout.size;
  const all = useMemo(() => [...layout.rooms, ...layout.outdoor], [layout]);
  const entry = useMemo(() => entryOf(layout), [layout]);
  const { ground, walls, furniture } = useMemo(() => {
    // Under each room (so the steps in the home's outline stay open) and each balcony.
    const slabs = all.flatMap((r, i) =>
      boxesOf(r.outline).map((b): Part => {
        const edge = i < layout.rooms.length ? 0.9 : 0;
        return { shape: 'box', material: SLAB_MAT, at: place(b.x + b.w / 2 - W / 2, -0.8, b.y + b.h / 2 - H / 2, 0, b.w + edge, 0.8, b.h + edge), casts: true, takes: true };
      }),
    );
    // The plan's own furniture where it draws it; otherwise each room is furnished on its own.
    const items = layout.furniture ? furnishItems(layout) : all.map((r) => furnish(r, layout, isRect(r.outline)));
    return {
      ground: [...slabs, ...buildShafts(layout).flatMap(pieceParts)],
      walls: [...buildWalls(layout), ...buildRailings(layout), ...buildSolids(layout), ...buildShaftWalls(layout)].flatMap(wallParts),
      furniture: items.flatMap((f) => (f ? pieceParts(f) : [])),
    };
  }, [all, layout, W, H]);
  const everything = useMemo(() => [...ground, ...walls, ...furniture], [ground, walls, furniture]);
  const floors = useMemo(() => {
    const kinds = new Map<string, THREE.BufferGeometry[]>();
    for (const r of all) kinds.set(floorOf(r), [...(kinds.get(floorOf(r)) ?? []), new THREE.ShapeGeometry(shapeOf(r.outline, W, H))]);
    return [...kinds].map(([kind, rooms]) => ({ kind, geometry: mergeGeometries(rooms) }));
  }, [all, W, H]);
  const mats = floorMaterials();
  const pick = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const p = toPlan(layout, e.point.x, e.point.z);
    const i = all.findIndex((r) => contains(r.outline, p));
    return i < 0 ? null : i;
  };
  // The walk-in spot under the pointer: tested on the floor, through any furniture.
  const spots = useMemo(() => spotsOf(layout), [layout]);
  const spotPos = useMemo(() => spots.map(([x, y]) => new THREE.Vector3(x - W / 2, 0.08, y - H / 2)), [spots, W, H]);
  const under = useMemo(() => new THREE.Vector3(), []);
  const spotAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    if (!onWalk || !groundAt(e.ray, under)) return null;
    const [x, y] = toPlan(layout, under.x, under.z);
    const i = spots.findIndex(([sx, sy]) => Math.hypot(sx - x, sy - y) <= SPOT_R * 1.3);
    return i < 0 ? null : i;
  };

  return (
    <group
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse') return;
        e.stopPropagation();
        const s = spotAt(e);
        onSpot(s);
        onHover(s ?? pick(e));
      }}
      onPointerLeave={() => (onHover(null), onSpot(null))}
      onClick={(e) => {
        if (e.delta > 6) return;
        e.stopPropagation();
        const s = spotAt(e);
        if (s !== null) return onWalk?.(s);
        const i = pick(e);
        onSelect(i === selected ? null : i);
      }}
    >
      {/* What the pointer meets: every shape by itself, though they are drawn together. */}
      <mesh
        visible={false}
        raycast={function (this: THREE.Mesh, ray, met) {
          const first = meets(everything, ray);
          if (first) met.push({ ...first, object: this });
        }}
      />
      {/* The slab under the home and its balconies, and the shafts. */}
      <Solids parts={ground} />
      {floors.map((f) => (
        <mesh key={f.kind} geometry={f.geometry} material={mats[f.kind]} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} receiveShadow />
      ))}
      <Rise delay={0.35}>
        <Solids parts={walls} />
      </Rise>
      {entry && <EntryDoor key={`${entry.a}`} a={entry.a} b={entry.b} inward={entry.inward} W={W} H={H} onOpen={onOpen} />}
      <Rise delay={0.85}>
        <Solids parts={furniture} />
      </Rise>
      {selected !== null && all[selected] && <Highlight room={all[selected]} W={W} H={H} strong />}
      {hovered !== null && hovered !== selected && all[hovered] && <Highlight room={all[hovered]} W={W} H={H} strong={false} />}
      {onWalk &&
        spotPos.map((at, i) => <Spot key={i} at={at} on={spot === i || (seeking && hovered === i)} seeking={seeking} />)}
    </group>
  );
}

/** The soft dark under the home: drawn once as it arrives, and once more when all is in place. */
const Under = memo(function Under({ span }: { span: number; settled: boolean }) {
  return <ContactShadows position={[0, -0.82, 0]} scale={span * 1.9} blur={2.6} opacity={0.55} far={12} resolution={512} frames={1} color="#000000" />;
});

export default function Dollhouse(props: DollhouseProps) {
  const { layout, command, onHeading, compact, edges, hovered, selected } = props;
  const [W, H] = layout.size;
  const span = Math.max(W, H);
  const [ready, setReady] = useState(false);
  const [settled, setSettled] = useState(false);
  /** Counts the times a phone took the graphics away while the page was in the back: what was drawn once is gone then. */
  const [life, setLife] = useState(0);
  const [spot, setSpot] = useState<number | null>(null);
  const all = useMemo(() => [...layout.rooms, ...layout.outdoor], [layout]);
  useEffect(() => {
    document.body.style.cursor = spot !== null ? 'pointer' : '';
    return () => {
      document.body.style.cursor = '';
    };
  }, [spot]);
  const stepIn = spot !== null && hovered === spot;
  const sides = useMemo(() => (compact ? [] : viewSides(layout)), [layout, compact]);
  // The room label follows the hovered room, else the picked one; it fades rather than unmounts.
  const shown = (hovered !== null ? all[hovered] : null) ?? (selected !== null ? all[selected] : null) ?? null;
  const lastRoom = useRef<LayoutRoom | null>(null);
  if (shown) lastRoom.current = shown;
  const room = lastRoom.current;
  const roomPos = useMemo(() => {
    const [x, y] = room ? innerPoint(room.outline) : [W / 2, H / 2];
    return new THREE.Vector3(x - W / 2, WALL_H + 1.2, y - H / 2);
  }, [room, W, H]);
  const sidePos = (s: Side) =>
    s === 'top'
      ? new THREE.Vector3(0, 0.5, -H / 2 - 11)
      : s === 'bottom'
        ? new THREE.Vector3(0, 0.5, H / 2 + 11)
        : s === 'left'
          ? new THREE.Vector3(-W / 2 - 12, 0.5, 0)
          : new THREE.Vector3(W / 2 + 12, 0.5, 0);
  const door = useMemo(() => entryOf(layout), [layout]);
  const anchors = useRef<Anchor[]>([]);
  const NORMAL: Record<Side, THREE.Vector3> = { top: new THREE.Vector3(0, 0, -1), bottom: new THREE.Vector3(0, 0, 1), left: new THREE.Vector3(-1, 0, 0), right: new THREE.Vector3(1, 0, 0) };
  const labels: { key: string; pos: THREE.Vector3; normal?: THREE.Vector3; body: React.ReactNode }[] = [
    ...sides.map((s) => ({
      key: s,
      pos: sidePos(s),
      normal: NORMAL[s],
      body: (
        <p className="text-center text-[14px] leading-5 font-medium whitespace-nowrap text-white/80">{edges[s]}</p>
      ),
    })),
    ...(door
      ? [
          {
            key: 'entry',
            pos: new THREE.Vector3(door.at[0] - door.inward[0] * 2.2 - W / 2, 1.2, door.at[1] - door.inward[1] * 2.2 - H / 2),
            body: (
              <div className="flex items-center gap-1.5 rounded-[8px] bg-brass-300 px-2 py-1 text-[13px] leading-4 font-medium whitespace-nowrap text-ink-950">
                <svg width="11" height="12" viewBox="0 0 11 12" fill="none" aria-hidden>
                  <rect x="1.5" y="1" width="8" height="10.5" rx="0.8" stroke="currentColor" strokeWidth="1.4" />
                  <circle cx="7" cy="6.5" r="0.9" fill="currentColor" />
                </svg>
                {!compact && 'Front door'}
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'room',
      pos: roomPos,
      body: (
        <div className="sheet sheet-still flex items-center rounded-[10px] px-3 py-1.5 text-[14px] leading-5 whitespace-nowrap transition-opacity duration-200" style={{ opacity: shown ? 1 : 0 }}>
          {stepIn || (props.seeking && shown) ? (
            <>
              <span className="mr-1.5 text-brass-300">
                <Person size={12} />
              </span>
              <span className="font-medium">Step into {room?.name.toLowerCase()}</span>
            </>
          ) : (
            <>
              <span className="font-medium">{room?.name}</span>
              <span className="ml-2 text-(--s-ink2) tabular-nums">{room ? roomSize(room) : ''}</span>
            </>
          )}
        </div>
      ),
    },
  ];
  anchors.current.length = labels.length;

  return (
    <div className="relative size-full">
      <Canvas
        key={life}
        frameloop="demand"
        shadows="soft"
        dpr={[1, 2]}
        camera={{ fov: 34, near: 1, far: 2000, position: [0, 120, 0.01] }}
        gl={{ antialias: true, alpha: true }}
        onCreated={({ gl }) => {
          gl.shadowMap.autoUpdate = false;
          gl.shadowMap.needsUpdate = true;
          gl.domElement.addEventListener('webglcontextrestored', () => setLife((n) => n + 1));
          setReady(true);
        }}
        style={{ opacity: ready ? 1 : 0, transition: 'opacity .6s ease' }}
        onPointerMissed={() => props.onSelect(null)}
      >
        <Pause />
        <Redraw on={[hovered, selected, spot, props.seeking, command, settled]} />
        <hemisphereLight args={['#fdf6ea', '#3b3f4a', 0.55]} />
        <directionalLight
          position={[-span * 0.7, span * 1.1, -span * 0.45]}
          intensity={2.2}
          color="#fff3e0"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.04}
          shadow-camera-left={-span * 0.8}
          shadow-camera-right={span * 0.8}
          shadow-camera-top={span * 0.8}
          shadow-camera-bottom={-span * 0.8}
          shadow-camera-near={1}
          shadow-camera-far={span * 4}
        />
        <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={1.6} color="#fff6ea" position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={[20, 20, 1]} />
          <Lightformer form="rect" intensity={0.8} color="#dbe6ff" position={[-12, 4, 0]} rotation-y={Math.PI / 2} scale={[20, 6, 1]} />
          <Lightformer form="rect" intensity={0.6} color="#ffe2c0" position={[12, 4, 0]} rotation-y={-Math.PI / 2} scale={[20, 6, 1]} />
        </Environment>
        <Home
          layout={layout}
          hovered={hovered}
          selected={selected}
          onHover={props.onHover}
          onSelect={props.onSelect}
          onWalk={props.onWalk}
          seeking={props.seeking}
          spot={spot}
          onSpot={setSpot}
          onOpen={() => setSettled(true)}
        />
        {props.pickRef && <Picker layout={layout} pickRef={props.pickRef} />}
        <Under span={span} settled={settled} />
        <Rig layout={layout} command={command} onHeading={onHeading} />
        <Projector anchors={anchors} />
      </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ opacity: ready ? 1 : 0 }}>
        {labels.map((l, i) => (
          <div
            key={l.key}
            ref={(el) => {
              anchors.current[i] = { el, pos: l.pos, normal: l.normal };
            }}
            className="absolute top-0 left-0"
            style={{ visibility: 'hidden' }}
          >
            <div className="-translate-x-1/2 -translate-y-1/2">{l.body}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
