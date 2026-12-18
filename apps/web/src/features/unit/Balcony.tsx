import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { bounds, type Box, type Pt, type Side, type UnitLayout } from '@re/shared';
import { sidesOf, spacesOf, standAt } from './walk';

/**
 * A balcony you stand on, built in 3D round the camera until it has a photo
 * of its own: stone deck, glass balustrade with a steel rail, the home's wall
 * and sliding door behind you, the soffit above with its downlights. The
 * floor's own view (outlook.ts) fills everything beyond the rail.
 */

/** World units per foot (eye height is 5 ft). */
export const FT = 0.32;
const EYE = 5;
const CEIL = 10;
const RAIL = 3.5;

function tiles() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b8ada0';
  g.fillRect(0, 0, 512, 512);
  // Large stone tiles with soft variation and fine joints.
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 2; x++) {
      const k = 0.94 + ((x * 7 + y * 13) % 5) * 0.025;
      g.fillStyle = `rgb(${Math.round(186 * k)},${Math.round(175 * k)},${Math.round(162 * k)})`;
      g.fillRect(x * 256 + 2, y * 256 + 2, 252, 252);
    }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '60,50,40'},${Math.random() * 0.05})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 6, 2 + Math.random() * 6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

interface Spec {
  deck: Box;
  open: Side[];
  home: Side;
  door: { a: Pt; b: Pt } | null;
}

function specOf(layout: UnitLayout, index: number): Spec {
  const room = spacesOf(layout)[index];
  const B = bounds(room.outline);
  const [W, H] = layout.size;
  const near = 0.6;
  // The side of the balcony against the home.
  const home: Side =
    B.y + B.h <= near ? 'bottom' : B.y >= H - near ? 'top' : B.x + B.w <= near ? 'right' : B.x >= W - near ? 'left' : B.y + B.h / 2 < H / 2 ? 'bottom' : 'top';
  const door = layout.openings.find((o) => (o.kind === 'slider' || o.kind === 'door' || o.kind === 'open') && sidesOf(layout, o).includes(index)) ?? null;
  return { deck: B, home, open: (['top', 'right', 'bottom', 'left'] as Side[]).filter((s) => s !== home), door };
}

/** An edge of the deck as two points, in feet. */
function edgeOf(b: Box, s: Side): [Pt, Pt] {
  if (s === 'top') return [[b.x, b.y], [b.x + b.w, b.y]];
  if (s === 'bottom') return [[b.x, b.y + b.h], [b.x + b.w, b.y + b.h]];
  if (s === 'left') return [[b.x, b.y], [b.x, b.y + b.h]];
  return [[b.x + b.w, b.y], [b.x + b.w, b.y + b.h]];
}

export function Balcony({ layout, index, opacity, light }: { layout: UnitLayout; index: number; opacity: React.RefObject<number>; light: number }) {
  const spec = useMemo(() => specOf(layout, index), [layout, index]);
  const [px, py] = useMemo(() => standAt(spacesOf(layout)[index], layout), [layout, index]);
  const y0 = -EYE * FT;
  /** Plan feet to the camera's space. */
  const w = (x: number, y: number, h = 0) => new THREE.Vector3((x - px) * FT, y0 + h * FT, (y - py) * FT);

  const mats = useMemo(() => {
    const tex = tiles();
    tex.repeat.set(spec.deck.w / 4, spec.deck.h / 4);
    const m = {
      deck: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0 }),
      wall: new THREE.MeshStandardMaterial({ color: '#ebe5dc', roughness: 0.92 }),
      soffit: new THREE.MeshStandardMaterial({ color: '#f3f0ea', roughness: 0.95 }),
      fascia: new THREE.MeshStandardMaterial({ color: '#e6e1d8', roughness: 0.85 }),
      glass: new THREE.MeshStandardMaterial({ color: '#dde9ee', roughness: 0.35, metalness: 0.1 }),
      steel: new THREE.MeshStandardMaterial({ color: '#c8ccd2', roughness: 0.28, metalness: 0.85 }),
      frame: new THREE.MeshStandardMaterial({ color: '#2f3134', roughness: 0.45, metalness: 0.6 }),
      door: new THREE.MeshStandardMaterial({ color: '#1d2228', roughness: 0.08, metalness: 0.5 }),
      pot: new THREE.MeshStandardMaterial({ color: '#d8d1c6', roughness: 0.8 }),
      leaf: new THREE.MeshStandardMaterial({ color: '#4d7337', roughness: 0.9 }),
      lamp: new THREE.MeshBasicMaterial({ color: '#fff1d6' }),
    };
    // How see-through each is at full fade-in.
    const base = new Map<THREE.Material, number>([
      [m.glass, 0.5],
      [m.door, 0.88],
    ]);
    for (const x of Object.values(m)) {
      x.transparent = true;
      x.opacity = 0;
      x.side = THREE.DoubleSide;
      x.depthWrite = !base.has(x);
    }
    // The door sits flat on the wall: draw it just in front.
    for (const x of [m.door, m.frame]) {
      x.polygonOffset = true;
      x.polygonOffsetFactor = -2;
      x.polygonOffsetUnits = -2;
    }
    return { ...m, base };
  }, [spec]);

  const sun = useRef<THREE.DirectionalLight>(null);
  const sky = useRef<THREE.HemisphereLight>(null);
  const glow = useRef<THREE.PointLight>(null);

  useFrame(() => {
    const op = opacity.current ?? 0;
    for (const [k, m] of Object.entries(mats)) {
      if (k === 'base') continue;
      const mm = m as THREE.Material;
      mm.opacity = op * (mats.base.get(mm) ?? 1);
      mm.visible = op > 0.001;
    }
    // Daylight by the slider; downlights take over after dark.
    const t = light;
    const night = THREE.MathUtils.smoothstep(t, 2.2, 3);
    const dusk = THREE.MathUtils.smoothstep(t, 1.2, 2.2) * (1 - night);
    if (sun.current) {
      sun.current.intensity = (1 - night) * (1.5 - dusk * 0.6);
      sun.current.color.setRGB(1, 0.95 - dusk * 0.2, 0.88 - dusk * 0.35);
    }
    if (sky.current) sky.current.intensity = 1.05 - night * 0.85 - dusk * 0.2;
    if (glow.current) glow.current.intensity = night * 6;
    mats.lamp.color.setScalar(0.55 + night * 0.45);
  });

  const { deck: B, open, home, door } = spec;
  const ext = 1.2;
  const lamps = Math.max(1, Math.round(Math.max(B.w, B.h) / 6));
  const wallLen = home === 'top' || home === 'bottom' ? B.w + ext * 2 : B.h + ext * 2;
  const [ha, hb] = edgeOf(B, home);
  const hm = w((ha[0] + hb[0]) / 2, (ha[1] + hb[1]) / 2, CEIL / 2);
  const along = home === 'top' || home === 'bottom' ? 0 : Math.PI / 2;
  const doorLen = door ? Math.hypot(door.b[0] - door.a[0], door.b[1] - door.a[1]) : 0;
  const dm = door ? w((door.a[0] + door.b[0]) / 2, (door.a[1] + door.b[1]) / 2, 3.75) : null;

  return (
    <group>
      <hemisphereLight ref={sky} args={['#eef3ff', '#8a8072', 1]} />
      <directionalLight ref={sun} position={[6, 10, 4]} intensity={1.4} />
      <pointLight ref={glow} position={w(B.x + B.w / 2, B.y + B.h / 2, CEIL - 1.2)} color="#ffd9a0" distance={8} decay={1.4} intensity={0} />

      {/* Deck, and the slab edge under it. */}
      <mesh material={mats.deck} position={w(B.x + B.w / 2, B.y + B.h / 2)} rotation-x={-Math.PI / 2} renderOrder={4}>
        <planeGeometry args={[B.w * FT, B.h * FT]} />
      </mesh>
      {open.map((s) => {
        const [a, b] = edgeOf(B, s);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const m = w((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, -0.45);
        return (
          <mesh key={`f${s}`} material={mats.fascia} position={m} rotation-y={s === 'left' || s === 'right' ? Math.PI / 2 : 0} renderOrder={4}>
            <boxGeometry args={[len * FT, 0.9 * FT, 0.2 * FT]} />
          </mesh>
        );
      })}

      {/* Glass balustrade with a steel rail and base shoe. */}
      {open.map((s) => {
        const [a, b] = edgeOf(B, s);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const inset = 0.25;
        const nx = s === 'left' ? inset : s === 'right' ? -inset : 0;
        const ny = s === 'top' ? inset : s === 'bottom' ? -inset : 0;
        const cx = (a[0] + b[0]) / 2 + nx;
        const cy = (a[1] + b[1]) / 2 + ny;
        const rot = s === 'left' || s === 'right' ? Math.PI / 2 : 0;
        return (
          <group key={`r${s}`}>
            <mesh material={mats.glass} position={w(cx, cy, RAIL / 2)} rotation-y={rot} renderOrder={6}>
              <planeGeometry args={[len * FT, RAIL * FT]} />
            </mesh>
            <mesh material={mats.steel} position={w(cx, cy, RAIL + 0.05)} rotation-y={rot} rotation-z={Math.PI / 2} renderOrder={5}>
              <cylinderGeometry args={[0.07 * FT, 0.07 * FT, len * FT, 16]} />
            </mesh>
            <mesh material={mats.frame} position={w(cx, cy, 0.15)} rotation-y={rot} renderOrder={5}>
              <boxGeometry args={[len * FT, 0.3 * FT, 0.3 * FT]} />
            </mesh>
          </group>
        );
      })}

      {/* The home behind you: wall, sliding door, soffit with downlights. */}
      <mesh material={mats.wall} position={hm} rotation-y={along} renderOrder={4}>
        <planeGeometry args={[wallLen * FT, CEIL * FT]} />
      </mesh>
      {door && dm && (
        <group position={dm} rotation-y={Math.abs(door.a[1] - door.b[1]) < 0.5 ? 0 : Math.PI / 2}>
          <mesh material={mats.door} position={[0, 0, 0]} renderOrder={5}>
            <planeGeometry args={[doorLen * FT, 7.5 * FT]} />
          </mesh>
          {[-1, 0, 1].map((k) => (
            <mesh key={k} material={mats.frame} position={[(k * doorLen * FT) / 2, 0, 0.01]} renderOrder={5}>
              <boxGeometry args={[0.25 * FT, 7.5 * FT, 0.12 * FT]} />
            </mesh>
          ))}
          <mesh material={mats.frame} position={[0, 3.75 * FT, 0.01]} renderOrder={5}>
            <boxGeometry args={[doorLen * FT + 0.25 * FT, 0.25 * FT, 0.12 * FT]} />
          </mesh>
        </group>
      )}
      <mesh material={mats.soffit} position={w(B.x + B.w / 2, B.y + B.h / 2, CEIL)} rotation-x={Math.PI / 2} renderOrder={4}>
        <planeGeometry args={[(B.w + ext * 2) * FT, (B.h + ext * 2) * FT]} />
      </mesh>
      {Array.from({ length: lamps }, (_, i) => {
        const f = (i + 0.5) / lamps;
        const long = B.w >= B.h;
        const x = long ? B.x + B.w * f : B.x + B.w / 2;
        const y = long ? B.y + B.h / 2 : B.y + B.h * f;
        return (
          <mesh key={`l${i}`} material={mats.lamp} position={w(x, y, CEIL - 0.02)} rotation-x={Math.PI / 2} renderOrder={5}>
            <circleGeometry args={[0.28 * FT, 20]} />
          </mesh>
        );
      })}

      {/* Planters at the ends against the wall. */}
      {[ha, hb].map((p, i) => {
        const dx = home === 'left' ? 1.4 : home === 'right' ? -1.4 : i ? -1.4 : 1.4;
        const dy = home === 'top' ? 1.4 : home === 'bottom' ? -1.4 : i ? -1.4 : 1.4;
        const at = home === 'top' || home === 'bottom' ? ([p[0] + dx, p[1] + dy] as Pt) : ([p[0] + dx, p[1] + dy] as Pt);
        return (
          <group key={`p${i}`} position={w(at[0], at[1])}>
            <mesh material={mats.pot} position={[0, 0.8 * FT, 0]} renderOrder={5}>
              <cylinderGeometry args={[0.75 * FT, 0.6 * FT, 1.6 * FT, 24]} />
            </mesh>
            <mesh material={mats.leaf} position={[0, 2.5 * FT, 0]} scale={[1, 1.25, 1]} renderOrder={5}>
              <icosahedronGeometry args={[0.95 * FT, 2]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
