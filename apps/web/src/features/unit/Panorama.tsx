import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { Side, UnitLayout } from '@re/shared';
import { Balcony } from './Balcony';
import { eyeHeight, outlookFor, type ViewShot } from './outlook';
import { Projector, type Anchor } from './Projector';
import { angleDiff, blendAt, exitsOf, homeFacing, panoFor, photoTurn, photoYaw, spacesOf, STOPS, viewsOf, type Exit, type Pano, type Shot, type Stop } from './walk';

/**
 * S4 — standing in a room: a 360° photo you drag to look around, with
 * arrows on the floor through the real doorways to the next rooms.
 *
 * Three layers, back to front: the view for this floor (a 360° photo from
 * that height), the room's photo with its window glass cut out, and the
 * arrows. The time of day blends between real photos of the same spot where
 * there are some, and tones the nearest one where there aren't.
 */

export interface PanoramaProps {
  layout: UnitLayout;
  edges: Record<Side, string>;
  /** Index into rooms then balconies (see spacesOf). */
  room: number;
  /** The home's floor, for the view out of its windows. */
  floor: number;
  /** The bearing you walked in on, to keep facing the same way; null to face the room's best view. */
  via: number | null;
  /** 0 morning · 1 day · 2 sunset · 3 night. */
  light: number;
  onGo: (to: number, yaw: number) => void;
  onHeading?: (yaw: number) => void;
  onReady?: () => void;
  compact?: boolean;
}

const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- photos

const loader = new THREE.TextureLoader();
const cache = new Map<string, Promise<THREE.Texture>>();
const loaded = new Map<string, THREE.Texture>();
function load(url: string): Promise<THREE.Texture> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      // Mipmaps keep the far ground crisp when a view is pushed down to the floor's height.
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 8;
      loaded.set(url, t);
      return t;
    });
    cache.set(url, p);
  }
  return p;
}
/** The sharpest copy of a photo already here (asking for it if not), else null. */
function texOf(s: Shot): THREE.Texture | null {
  const sharp = loaded.get(s.src);
  if (sharp) return sharp;
  void load(s.small).then(() => load(s.src));
  return loaded.get(s.small) ?? null;
}
/** Resolves once a promise settles, or after ms, whichever is first. */
const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);

/** The window glass of a photo as a soft mask, white where you see out. */
const masks = new WeakMap<Pano, THREE.Texture>();
function maskOf(p: Pano): THREE.Texture | null {
  if (!p.windows?.length) return null;
  let t = masks.get(p);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 1024;
    const g = c.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, 2048, 1024);
    g.scale(2, 2);
    g.filter = 'blur(0.8px)';
    // Red: glass to cut, for the view behind. Green: outdoors kept from the photo.
    // Blue: a balcony railing, redrawn as metal bars over the view (the photo's own bars had its old scenery between them).
    g.globalCompositeOperation = 'lighter';
    for (const w of p.windows) {
      const v = Math.round((w.clear ?? 1) * 255);
      g.fillStyle = w.rail ? 'rgb(0,0,255)' : w.outside ? 'rgb(0,255,0)' : `rgb(${v},0,0)`;
      g.beginPath();
      w.pts.forEach(([x, y], i) => (i ? g.lineTo(x * 1024, y * 512) : g.moveTo(x * 1024, y * 512)));
      g.closePath();
      g.fill();
    }
    t = new THREE.CanvasTexture(c);
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    masks.set(p, t);
  }
  return t;
}

// ---------------------------------------------------------------- light

/** How to tone a photo to stand in for a time of day it wasn't shot at. */
interface Tone {
  tint: [number, number, number];
  exposure: number;
  sat: number;
  /** Lamps on: keeps what was brightest bright and warm. */
  lamps: number;
}
const AS_SHOT: Tone = { tint: [1, 1, 1], exposure: 1, sat: 1, lamps: 0 };
const ROOM_TONE: Record<Stop, Tone> = {
  morning: { tint: [1.08, 0.98, 0.86], exposure: 0.97, sat: 0.94, lamps: 0 },
  day: AS_SHOT,
  sunset: { tint: [1.22, 0.95, 0.74], exposure: 0.88, sat: 1.04, lamps: 0 },
  night: { tint: [1.28, 0.92, 0.66], exposure: 0.52, sat: 0.9, lamps: 1 },
};
const VIEW_TONE: Record<Stop, Tone> = {
  morning: { tint: [1.08, 0.98, 0.88], exposure: 0.96, sat: 0.9, lamps: 0 },
  day: AS_SHOT,
  sunset: { tint: [1.35, 0.9, 0.62], exposure: 0.8, sat: 1.1, lamps: 0 },
  night: { tint: [0.42, 0.56, 1.0], exposure: 0.17, sat: 0.45, lamps: 0 },
};
/** How much of the room the glass reflects, by time of day: more once it's dark outside. */
const REFLECT = [0.05, 0.03, 0.08, 0.2];
const lerpAt = (xs: number[], t: number) => {
  const i = Math.max(0, Math.min(xs.length - 2, Math.floor(t)));
  return xs[i] + (xs[i + 1] - xs[i]) * Math.max(0, Math.min(1, t - i));
};

function photoMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      mapA: { value: null },
      mapB: { value: null },
      k: { value: 0 },
      tintA: { value: new THREE.Vector3(1, 1, 1) },
      tintB: { value: new THREE.Vector3(1, 1, 1) },
      toneA: { value: new THREE.Vector3(1, 1, 0) },
      toneB: { value: new THREE.Vector3(1, 1, 0) },
      glass: { value: null },
      cut: { value: 0 },
      reflect: { value: 0.05 },
      tintO: { value: new THREE.Vector3(1, 1, 1) },
      toneO: { value: new THREE.Vector3(1, 1, 0) },
      lift: { value: 1 },
      flatA: { value: new THREE.Vector4(0, 0, 0, 0) },
      flatB: { value: new THREE.Vector4(0, 0, 0, 0) },
      opacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D mapA;
      uniform sampler2D mapB;
      uniform float k;
      uniform vec3 tintA;
      uniform vec3 tintB;
      uniform vec3 toneA; // exposure, saturation, lamps
      uniform vec3 toneB;
      uniform sampler2D glass;
      uniform float cut;
      uniform float reflect;
      uniform vec3 tintO; // tone for the outdoors kept in the photo
      uniform vec3 toneO;
      uniform float lift; // photo height ÷ eye height, below 1 to see from higher up
      uniform vec4 flatA; // an ordinary photo: view width (rad), height ÷ width, horizon up from its bottom, on
      uniform vec4 flatB;
      uniform float opacity;
      varying vec2 vUv;
      const float PI = 3.14159265;
      // Where a direction on the sphere lands on an ordinary photo, wrapped as a cylinder:
      // mirrored past its sides, and how far below its bottom (for the blur).
      vec3 onPhoto(vec2 e, vec4 f) {
        float lon = (e.x - 0.5) * 2.0 * PI;
        float lat = clamp((e.y - 0.5) * PI, -1.45, 1.45);
        float x = 0.5 + lon / f.x;
        x = 1.0 - abs(mod(x, 2.0) - 1.0);
        float y = f.z + tan(lat) / f.x / f.y;
        // Below its bottom, mirrored (more of the same ground) and blurred.
        float below = max(0.0, -y);
        return vec3(x, clamp(abs(y), 0.003, 0.997), below);
      }
      vec3 pick(sampler2D map, vec2 uv, vec4 f) {
        if (f.w < 0.5) return texture2D(map, uv).rgb;
        vec3 p = onPhoto(uv, f);
        vec3 c = texture2D(map, p.xy).rgb;
        if (p.z > 0.0) c = mix(c, texture2D(map, p.xy, 5.0).rgb, smoothstep(0.0, 0.08, p.z));
        return c;
      }
      vec3 graded(vec3 o, vec3 tint, vec3 tone) {
        float l = dot(o, vec3(0.2126, 0.7152, 0.0722));
        vec3 c = mix(vec3(l), o, tone.y) * tint * tone.x;
        // Lamps on: lamps and lit shades (the brightest of the photo) stay bright and warm.
        c += tone.z * smoothstep(0.72, 1.0, l) * o * vec3(1.0, 0.82, 0.58) * 0.55;
        return c;
      }
      void main() {
        // From higher up, a spot on the ground lies further below the horizon:
        // look down at angle d and see what the photo shows at the angle with the same ground distance.
        vec2 uv = vUv;
        if (uv.y < 0.5 && lift < 0.999) {
          float d = min((0.5 - uv.y) * 3.14159265, 1.565);
          uv.y = 0.5 - atan(tan(d) * lift) / 3.14159265;
        }
        vec3 rawA = pick(mapA, uv, flatA);
        vec3 rawB = pick(mapB, uv, flatB);
        vec3 a = graded(rawA, tintA, toneA);
        vec3 b = graded(rawB, tintB, toneB);
        vec3 c = mix(a, b, k);
        vec3 m = cut * texture2D(glass, vUv).rgb;
        // The flat's own balcony through the glass: toned as outdoors, not as the room.
        vec3 raw = mix(rawA, rawB, k);
        c = mix(c, graded(raw, tintO, vec3(toneO.xy, 0.0)), m.g);
        float g = m.r;
        float see = 1.0 - g * (1.0 - reflect);
        // A balcony railing: the view between dark metal bars, a handrail on top and a base rail below.
        float rail = m.b;
        if (rail > 0.004) {
          float px = vUv.x * 1024.0 / 7.5;
          float w = fwidth(px);
          float bar = 1.0 - smoothstep(0.075, 0.075 + w, abs(fract(px) - 0.5));
          float hand = 1.0 - smoothstep(0.2, 0.6, cut * texture2D(glass, vUv + vec2(0.0, 3.0 / 512.0)).b);
          float shoe = 1.0 - smoothstep(0.2, 0.6, cut * texture2D(glass, vUv - vec2(0.0, 1.6 / 512.0)).b);
          float metal = max(bar, max(hand, shoe));
          // A little light along the top of the handrail.
          vec3 steel = mix(vec3(0.05, 0.046, 0.042), vec3(0.2, 0.19, 0.18), hand * smoothstep(0.0, 1.0, fract(vUv.y * 512.0 / 3.0)));
          c = mix(c, graded(steel, tintA, toneA), rail * metal);
          see = mix(see, metal, rail);
        }
        gl_FragColor = vec4(c, opacity * see);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/** Points a material at the photos for this time of day. */
function aim(m: THREE.ShaderMaterial, shots: { day: Shot } & Partial<Record<Stop, Shot>>, t: number, tones: Record<Stop, Tone>) {
  const { from, to, k } = blendAt(shots, t);
  const a = texOf(from.shot) ?? texOf(shots.day);
  const b = texOf(to.shot) ?? a;
  if (!a) return false;
  const ta = from.own ? AS_SHOT : tones[STOPS[from.stop]];
  const tb = to.own ? AS_SHOT : tones[STOPS[to.stop]];
  const u = m.uniforms;
  u.mapA.value = a;
  u.mapB.value = b;
  u.k.value = k;
  u.tintA.value.set(...ta.tint);
  u.tintB.value.set(...tb.tint);
  u.toneA.value.set(ta.exposure, ta.sat, ta.lamps);
  u.toneB.value.set(tb.exposure, tb.sat, tb.lamps);
  // Outdoors seen in the photo: as shot if the photo is of this time, else toned like the view.
  const oa = from.own ? AS_SHOT : VIEW_TONE[STOPS[from.stop]];
  const ob = to.own ? AS_SHOT : VIEW_TONE[STOPS[to.stop]];
  const mix = (x: number, y: number) => x + (y - x) * k;
  u.tintO.value.set(mix(oa.tint[0], ob.tint[0]), mix(oa.tint[1], ob.tint[1]), mix(oa.tint[2], ob.tint[2]));
  u.toneO.value.set(mix(oa.exposure, ob.exposure), mix(oa.sat, ob.sat), 0);
  return true;
}

// ---------------------------------------------------------------- the view

interface View {
  yaw: number;
  pitch: number;
  fov: number;
  vYaw: number;
  vPitch: number;
}

type Tween = { start: number; dur: number; step: (k: number) => void; done?: () => void; ease?: (k: number) => number };
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);

/** Drag to look, wheel or pinch to zoom, arrow keys to turn. */
function Look({ view, base, onHeading, tweens }: { view: React.RefObject<View>; base: number; onHeading?: (y: number) => void; tweens: React.RefObject<Tween[]> }) {
  const { gl, camera, size } = useThree();
  const cam = camera as THREE.PerspectiveCamera;
  const last = useRef(NaN);

  useEffect(() => {
    const el = gl.domElement;
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let lastT = 0;
    el.style.cursor = 'grab';
    el.style.touchAction = 'none';
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      view.current.vYaw = view.current.vPitch = 0;
      el.style.cursor = 'grabbing';
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const v = view.current;
      if (pts.size === 2) {
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) v.fov = THREE.MathUtils.clamp(v.fov * (pinch / d), 35, 95);
        pinch = d;
        return;
      }
      const k = THREE.MathUtils.degToRad(v.fov) / el.clientHeight;
      const dx = (e.clientX - p.x) * k;
      const dy = (e.clientY - p.y) * k;
      v.yaw -= dx;
      v.pitch = THREE.MathUtils.clamp(v.pitch + dy, -1.3, 1.3);
      const now = performance.now();
      const dt = Math.max(8, now - lastT);
      lastT = now;
      v.vYaw = (-dx / dt) * 16;
      v.vPitch = (dy / dt) * 16;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      pinch = 0;
      if (!pts.size) el.style.cursor = 'grab';
      if (performance.now() - lastT > 80) view.current.vYaw = view.current.vPitch = 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      view.current.fov = THREE.MathUtils.clamp(view.current.fov + e.deltaY * 0.03, 35, 95);
    };
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowLeft') view.current.vYaw = -0.035;
      if (e.key === 'ArrowRight') view.current.vYaw = 0.035;
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
    };
  }, [gl, view]);

  useFrame(() => {
    const now = performance.now();
    const list = tweens.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const t = list[i];
      const k = Math.min(1, Math.max(0, (now - t.start) / t.dur));
      if (now < t.start) continue;
      t.step((t.ease ?? easeInOut)(k));
      if (k >= 1) {
        list.splice(i, 1);
        t.done?.();
      }
    }
    const v = view.current;
    if (Math.abs(v.vYaw) > 1e-5 || Math.abs(v.vPitch) > 1e-5) {
      v.yaw += v.vYaw;
      v.pitch = THREE.MathUtils.clamp(v.pitch + v.vPitch, -1.3, 1.3);
      v.vYaw *= 0.92;
      v.vPitch *= 0.92;
    }
    cam.rotation.set(v.pitch, -v.yaw, 0, 'YXZ');
    if (Math.abs(cam.fov - v.fov) > 0.01) {
      cam.fov = v.fov;
      cam.updateProjectionMatrix();
    }
    if (onHeading && !(Math.abs(angleDiff(v.yaw, last.current)) <= 0.004)) {
      last.current = v.yaw;
      onHeading(v.yaw);
    }
  });

  // Phones held upright see a narrow strip; open the view up a little.
  useEffect(() => {
    view.current.fov = base;
  }, [base, view, size.width]);
  return null;
}

// ---------------------------------------------------------------- arrows

const chevron = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0.62);
  s.lineTo(0.56, 0.02);
  s.lineTo(0.38, -0.14);
  s.lineTo(0, 0.26);
  s.lineTo(-0.38, -0.14);
  s.lineTo(-0.56, 0.02);
  s.closePath();
  return new THREE.ShapeGeometry(s);
})();
const ARROW_R = 3.6;
const FLOOR_Y = -1.6;

function Arrow({ exit, shown, onGo }: { exit: Exit; shown: boolean; onGo: (e: Exit) => void }) {
  const [hover, setHover] = useState(false);
  const g = useRef<THREE.Group>(null);
  const m = useRef<THREE.MeshBasicMaterial>(null);
  const s = useRef<THREE.MeshBasicMaterial>(null);
  const { gl } = useThree();
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-dt * 12);
    if (m.current && s.current) {
      m.current.opacity += ((shown ? (hover ? 1 : 0.86) : 0) - m.current.opacity) * k;
      s.current.opacity = m.current.opacity * 0.35;
    }
    if (g.current) g.current.scale.setScalar(g.current.scale.x + ((hover ? 0.9 : 0.74) - g.current.scale.x) * k);
  });
  const x = Math.sin(exit.yaw) * ARROW_R;
  const z = -Math.cos(exit.yaw) * ARROW_R;
  return (
    <group position={[x, FLOOR_Y, z]} rotation={[0, -exit.yaw, 0]}>
      <group ref={g} scale={0.74}>
        <mesh geometry={chevron} rotation={[-Math.PI / 2, 0, 0]} position={[0.05, -0.01, 0.07]} renderOrder={2}>
          <meshBasicMaterial ref={s} color="#000" transparent opacity={0.3} depthTest={false} depthWrite={false} />
        </mesh>
        <mesh
          geometry={chevron}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={3}
          onPointerOver={(e) => (e.stopPropagation(), setHover(true), (gl.domElement.style.cursor = 'pointer'))}
          onPointerOut={() => (setHover(false), (gl.domElement.style.cursor = 'grab'))}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            if (e.delta > 6 || !shown) return;
            e.stopPropagation();
            onGo(exit);
          }}
        >
          <meshBasicMaterial ref={m} color={hover ? '#f0cf96' : '#ffffff'} transparent opacity={0} depthTest={false} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------- scene

interface SceneProps extends PanoramaProps {
  base: number;
  setBusy: (b: boolean) => void;
  onShown: (i: number) => void;
  api: React.RefObject<{ lookAt: (yaw: number) => void }>;
  anchors: React.RefObject<Anchor[]>;
}

const ROOM_R = 100;
const VIEW_R = 160;

/** A place to stand: a photo, or a balcony built in 3D. */
type Place = { kind: 'photo'; pano: Pano; turn: number } | { kind: 'balcony'; index: number };

function Scene(props: SceneProps) {
  const { layout, room, via, light, floor, onGo, onHeading, onReady, setBusy, onShown, api, anchors, base } = props;
  const view = useRef<View>({ yaw: 0, pitch: -0.04, fov: base, vYaw: 0, vPitch: 0 });
  const tweens = useRef<Tween[]>([]);
  const spaces = useMemo(() => spacesOf(layout), [layout]);
  const outlook = outlookFor(floor);
  const facingHome = useMemo(() => homeFacing(layout), [layout]);

  // The floor's view, two layers so times shot from different spots can blend.
  const viewA = useMemo(photoMaterial, []);
  const viewB = useMemo(photoMaterial, []);
  const viewAMesh = useRef<THREE.Mesh>(null);
  const viewBMesh = useRef<THREE.Mesh>(null);
  // The room photos: the one you're in, and the one you're stepping into.
  const front = useMemo(photoMaterial, []);
  const back = useMemo(photoMaterial, []);
  const frontMesh = useRef<THREE.Mesh>(null);
  const backMesh = useRef<THREE.Mesh>(null);
  const place = useRef<{ front: Place | null; back: Place | null }>({ front: null, back: null });
  const balconyOp = useRef(0);
  const [balcony, setBalcony] = useState<number | null>(null);

  const roomGeo = useMemo(() => {
    const g = new THREE.SphereGeometry(ROOM_R, 96, 48);
    g.scale(-1, 1, 1);
    return g;
  }, []);
  const viewGeo = useMemo(() => {
    const g = new THREE.SphereGeometry(VIEW_R, 64, 32);
    g.scale(-1, 1, 1);
    return g;
  }, []);
  const [shown, setShownState] = useState(-1);
  const setShown = (i: number) => {
    setShownState(i);
    onShown(i);
  };
  const at = useRef(-1);

  const placeOf = (i: number): Place => {
    const r = spaces[i];
    const p = panoFor(r);
    if (p) return { kind: 'photo', pano: p, turn: photoTurn(layout, i).turn };
    return { kind: 'balcony', index: i };
  };

  // Each frame: the right photos for the time of day, on every layer.
  useFrame(() => {
    const t = light;
    const turnOf = (s: ViewShot) => (s.north !== undefined ? photoYaw(s.north) : photoYaw(s.aim ?? 0.5) - facingHome);
    const { from, to, k } = blendAt(outlook.shots, t);
    const toneOf = (own: boolean, stop: number) => (own ? AS_SHOT : VIEW_TONE[STOPS[stop]]);
    const ta = toneOf(from.own, from.stop);
    const tb = toneOf(to.own, to.stop);
    const texA = texOf(from.shot) ?? texOf(outlook.shots.day);
    const texB = texOf(to.shot) ?? texA;
    const put = (m: THREE.ShaderMaterial, a: THREE.Texture | null, b: THREE.Texture | null, x: Tone, y: Tone, kk: number, op: number) => {
      const u = m.uniforms;
      u.mapA.value = a;
      u.mapB.value = b;
      u.k.value = kk;
      u.tintA.value.set(...x.tint);
      u.tintB.value.set(...y.tint);
      u.toneA.value.set(x.exposure, x.sat, x.lamps);
      u.toneB.value.set(y.exposure, y.sat, y.lamps);
      u.opacity.value = a ? op : 0;
    };
    if (from.shot === to.shot) {
      // One photo either side: blend its tones on one layer.
      put(viewA, texA, texA, ta, tb, k, 1);
      put(viewB, null, null, tb, tb, 0, 0);
    } else {
      // Two photos (say, shot by day and at sunset): the second fades in over the first.
      put(viewA, texA, texA, ta, ta, 0, 1);
      put(viewB, texB, texB, tb, tb, 0, k);
    }
    const eye = eyeHeight(floor);
    viewA.uniforms.lift.value = Math.min(1, (from.shot.height ?? eye) / eye);
    viewB.uniforms.lift.value = Math.min(1, (to.shot.height ?? eye) / eye);
    const flatOf = (v: THREE.Vector4, s: ViewShot) =>
      s.flat ? v.set(THREE.MathUtils.degToRad(s.flat.fov), s.flat.aspect, 1 - s.flat.horizon, 1) : v.set(0, 0, 0, 0);
    flatOf(viewA.uniforms.flatA.value, from.shot);
    flatOf(viewA.uniforms.flatB.value, from.shot);
    flatOf(viewB.uniforms.flatA.value, to.shot);
    flatOf(viewB.uniforms.flatB.value, to.shot);
    viewAMesh.current?.rotation.set(0, turnOf(from.shot), 0);
    viewBMesh.current?.rotation.set(0, turnOf(to.shot), 0);

    const reflect = lerpAt(REFLECT, t);
    for (const [m, which] of [
      [front, 'front'],
      [back, 'back'],
    ] as const) {
      const pl = place.current[which];
      if (pl?.kind !== 'photo') continue;
      aim(m, pl.pano.shots, t, ROOM_TONE);
      const g = maskOf(pl.pano);
      m.uniforms.glass.value = g;
      m.uniforms.cut.value = g ? 1 : 0;
      m.uniforms.reflect.value = reflect;
    }
  });

  // Every room's small photo and this floor's view, so a jump always has something to show.
  useEffect(() => {
    spaces.forEach((r) => {
      const p = panoFor(r);
      if (p) void load(p.shots.day.small);
    });
    void load(outlook.shots.day.small).then(() => load(outlook.shots.day.src));
  }, [spaces, outlook]);

  // Arriving somewhere.
  useEffect(() => {
    let live = true;
    if (!spaces[room]) return;
    const next = placeOf(room);
    const { facing } = photoTurn(layout, room);
    const first = at.current < 0;
    const walking = !first && via !== null;
    const now = () => performance.now();
    const v = view.current;
    tweens.current.length = 0;
    v.vYaw = v.vPitch = 0;
    const cur = place.current.front;

    // Fade the place you're leaving, and the one you're arriving at.
    const fadeOut = (k: number) => {
      if (cur?.kind === 'balcony') balconyOp.current = 1 - k;
      else front.uniforms.opacity.value = 1 - k;
    };
    const fadeIn = (k: number) => {
      if (next.kind === 'balcony') balconyOp.current = Math.max(balconyOp.current, k);
      else back.uniforms.opacity.value = k;
    };

    (async () => {
      setBusy(true);
      setShown(-1);
      // Wait for this place's photo (the sharp one if it comes quickly) and the view.
      const viewReady = load(outlook.shots.day.small);
      if (next.kind === 'photo') {
        const day = next.pano.shots.day;
        const sharp = load(day.src);
        const ok = await within(sharp, first ? 1200 : 500);
        if (!ok) await load(day.small);
      }
      await within(viewReady, first ? 4000 : 800);
      if (!live) return;

      const settle = () => {
        if (!live) return;
        if (next.kind === 'photo') {
          // The new photo becomes the front one.
          place.current.front = next;
          front.uniforms.opacity.value = 1;
          back.uniforms.opacity.value = 0;
          frontMesh.current?.rotation.set(0, next.turn, 0);
          place.current.back = null;
          balconyOp.current = 0;
          setBalcony(null);
        } else {
          place.current.front = next;
          place.current.back = null;
          front.uniforms.opacity.value = 0;
          back.uniforms.opacity.value = 0;
          balconyOp.current = 1;
        }
        at.current = room;
        setShown(room);
        setBusy(false);
        // Neighbours next, so the next step is sharp.
        exitsOf(layout, room).forEach((e) => {
          const p = spaces[e.to] && panoFor(spaces[e.to]);
          if (p) void load(p.shots.day.src);
        });
      };

      if (next.kind === 'photo') {
        place.current.back = next;
        backMesh.current?.rotation.set(0, next.turn, 0);
      } else setBalcony(next.index);

      if (first || still) {
        v.yaw = via ?? facing;
        v.pitch = next.kind === 'balcony' ? -0.12 : -0.04;
        fadeOut(1);
        fadeIn(1);
        settle();
        onReady?.();
        return;
      }

      const t0 = now();
      const pitchTo = next.kind === 'balcony' ? -0.12 : -0.04;
      if (walking) {
        // Turn to the doorway, step through it (zoom in while the next place fades up), then settle.
        const y0 = v.yaw;
        const dy = angleDiff(via!, y0);
        const p0 = v.pitch;
        const turnMs = Math.min(450, Math.abs(dy) * 320 + 120);
        tweens.current.push({ start: t0, dur: turnMs, step: (k) => ((v.yaw = y0 + dy * k), (v.pitch = p0 + (-0.08 - p0) * k)) });
        const f0 = v.fov;
        tweens.current.push({ start: t0 + turnMs, dur: 520, ease: (k) => k * k, step: (k) => (v.fov = f0 - f0 * 0.36 * k) });
        tweens.current.push({ start: t0 + turnMs + 180, dur: 420, step: (k) => (fadeIn(k), fadeOut(k * 0.6)) });
        tweens.current.push({ start: t0 + turnMs + 610, dur: 1, step: () => fadeOut(1) });
        tweens.current.push({
          start: t0 + turnMs + 600,
          dur: 620,
          ease: easeOut,
          step: (k) => ((v.fov = f0 * 0.64 + (base - f0 * 0.64) * k), (v.pitch = -0.08 + (pitchTo + 0.08) * k)),
          done: settle,
        });
      } else {
        // A jump (tabs, plan): dip, swap, rise.
        const f0 = v.fov;
        tweens.current.push({ start: t0, dur: 320, step: (k) => (fadeOut(k), (v.fov = f0 + 4 * k)) });
        tweens.current.push({
          start: t0 + 330,
          dur: 1,
          step: () => {},
          done: () => {
            v.yaw = facing;
            v.pitch = pitchTo;
          },
        });
        tweens.current.push({ start: t0 + 340, dur: 520, ease: easeOut, step: (k) => (fadeIn(k), (v.fov = base + 6 * (1 - k))), done: settle });
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, layout]);

  const exits = useMemo(() => (shown >= 0 ? exitsOf(layout, shown) : []), [layout, shown]);

  api.current.lookAt = (yaw: number) => {
    const v = view.current;
    const y0 = v.yaw;
    const dy = angleDiff(yaw, y0);
    const p0 = v.pitch;
    const f0 = v.fov;
    v.vYaw = v.vPitch = 0;
    tweens.current.push({ start: performance.now(), dur: still ? 1 : 900, step: (k) => ((v.yaw = y0 + dy * k), (v.pitch = p0 + (-0.02 - p0) * k), (v.fov = f0 + (Math.min(base, 62) - f0) * k)) });
  };

  return (
    <>
      <mesh ref={viewAMesh} geometry={viewGeo} material={viewA} renderOrder={-3} raycast={() => null} />
      <mesh ref={viewBMesh} geometry={viewGeo} material={viewB} renderOrder={-2} raycast={() => null} />
      <mesh ref={frontMesh} geometry={roomGeo} material={front} renderOrder={0} raycast={() => null} />
      <mesh ref={backMesh} geometry={roomGeo} material={back} renderOrder={1} raycast={() => null} />
      {balcony !== null && <Balcony layout={layout} index={balcony} opacity={balconyOp} light={light} />}
      {exits.map((e) => (
        <Arrow key={`${shown}-${e.to}`} exit={e} shown={shown === room} onGo={(x) => onGo(x.to, x.yaw)} />
      ))}
      <Look view={view} base={base} onHeading={onHeading} tweens={tweens} />
      <Projector anchors={anchors} />
    </>
  );
}

type Label = { key: string; pos: THREE.Vector3; body: (on: boolean) => React.ReactNode };

function Panorama(props: PanoramaProps) {
  const { layout, onGo } = props;
  const outlook = outlookFor(props.floor);
  const [busy, setBusy] = useState(true);
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState(-1);
  const anchors = useRef<Anchor[]>([]);
  const api = useRef<{ lookAt: (yaw: number) => void }>({ lookAt: () => {} });
  const base = props.compact ? 84 : 72;
  const on = shown === props.room && !busy;

  const labels = useMemo(() => {
    if (shown < 0) return [];
    const spaces = spacesOf(layout);
    const exits = exitsOf(layout, shown);
    const outdoorHere = spaces[shown].kind === 'outdoor';
    const views = outdoorHere ? [] : viewsOf(layout, shown);
    const dir = (yaw: number, r: number, y: number) => new THREE.Vector3(Math.sin(yaw) * r, y, -Math.cos(yaw) * r);
    const out: Label[] = [];
    for (const e of exits) {
      const toOutside = spaces[e.to].kind === 'outdoor';
      const v = toOutside ? views.find((w) => Math.abs(angleDiff(w.yaw, e.yaw)) < 0.6) : undefined;
      out.push({
        key: `go-${shown}-${e.to}`,
        pos: dir(e.yaw, ARROW_R + 1.1, FLOOR_Y),
        body: (live) => (
          <button
            onClick={() => onGo(e.to, e.yaw)}
            className={`${live ? 'pointer-events-auto' : ''} rounded-full bg-black/45 px-3 py-1 text-center text-[11.5px] font-semibold whitespace-nowrap text-white shadow-lg backdrop-blur-md transition-colors hover:bg-brass-300 hover:text-ink-950`}
          >
            {e.label}
            {v && <span className="block text-[9.5px] font-medium opacity-70">Views of {outlook.name}</span>}
          </button>
        ),
      });
    }
    // Windows: what they look out on.
    for (const w of views) {
      if (exits.some((e) => spaces[e.to].kind === 'outdoor' && Math.abs(angleDiff(w.yaw, e.yaw)) < 0.6)) continue;
      out.push({
        key: `view-${shown}-${w.side}`,
        pos: dir(w.yaw, 10, 0.9),
        body: () => (
          <div className="text-center whitespace-nowrap" style={{ textShadow: '0 1px 8px rgba(0,0,0,.6)' }}>
            <p className="text-[9px] font-semibold tracking-[0.24em] text-white/70 uppercase">Views of</p>
            <p className="text-[12px] font-semibold tracking-[0.16em] text-white uppercase">{outlook.name}</p>
          </div>
        ),
      });
    }
    // Out on a balcony: what lies ahead.
    if (outdoorHere) {
      const yaw = photoTurn(layout, shown).facing;
      out.push({
        key: `ahead-${shown}`,
        pos: dir(yaw, 12, 1.4),
        body: () => (
          <div className="text-center whitespace-nowrap" style={{ textShadow: '0 1px 8px rgba(0,0,0,.6)' }}>
            <p className="text-[9px] font-semibold tracking-[0.24em] text-white/70 uppercase">Views of</p>
            <p className="text-[12px] font-semibold tracking-[0.16em] text-white uppercase">{outlook.name}</p>
          </div>
        ),
      });
    }
    return out;
  }, [layout, outlook, shown, onGo]);
  anchors.current.length = labels.length;

  return (
    <div className="relative size-full select-none">
      <Canvas flat dpr={[1, 2]} camera={{ fov: base, near: 0.05, far: 400, position: [0, 0, 0] }} gl={{ antialias: true }} style={{ opacity: ready ? 1 : 0, transition: 'opacity .5s ease' }}>
        <Scene
          {...props}
          base={base}
          setBusy={setBusy}
          onShown={setShown}
          api={api}
          anchors={anchors}
          onReady={() => {
            setReady(true);
            props.onReady?.();
          }}
        />
      </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300" style={{ opacity: on ? 1 : 0 }}>
        {labels.map((l, i) => (
          <div
            key={l.key}
            ref={(el) => {
              anchors.current[i] = { el, pos: l.pos };
            }}
            className="absolute top-0 left-0"
            style={{ visibility: 'hidden' }}
          >
            <div className="-translate-x-1/2 -translate-y-1/2">{l.body(on)}</div>
          </div>
        ))}
      </div>
      {!ready && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex items-center gap-3 text-[12px] text-white/60">
            <span className="size-4 animate-spin rounded-full border-2 border-white/20 border-t-brass-300" />
            Stepping inside…
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(Panorama);
