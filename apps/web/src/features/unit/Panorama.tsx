import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { Side, UnitLayout } from '@re/shared';
import { Projector, type Anchor } from './Projector';
import { angleDiff, exitsOf, panoFor, photoTurn, viewsOf, type Exit } from './walk';

/**
 * S4 — standing in a room: a 360° photo you drag to look around, with
 * arrows on the floor through the real doorways to the next rooms.
 */

export interface PanoramaProps {
  layout: UnitLayout;
  edges: Record<Side, string>;
  /** Index into layout.rooms. */
  room: number;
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
function load(url: string): Promise<THREE.Texture> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.anisotropy = 4;
      return t;
    });
    cache.set(url, p);
  }
  return p;
}
/** Resolves once a promise settles, or after ms, whichever is first. */
const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);

// ---------------------------------------------------------------- light

interface Grade {
  tint: [number, number, number];
  exposure: number;
  sat: number;
  lamps: number;
}
const GRADES: Grade[] = [
  { tint: [1.1, 0.97, 0.8], exposure: 0.96, sat: 0.92, lamps: 0 }, // morning: soft and warm
  { tint: [1, 1, 1], exposure: 1.0, sat: 1.0, lamps: 0 }, // day
  { tint: [1.32, 0.9, 0.62], exposure: 0.8, sat: 1.08, lamps: 0 }, // sunset: low orange sun
  { tint: [1.32, 0.9, 0.62], exposure: 0.8, sat: 1.08, lamps: 1 }, // night: lamps on, dark blue outside
];
function gradeAt(t: number): Grade {
  const i = Math.max(0, Math.min(2, Math.floor(t)));
  const k = Math.max(0, Math.min(1, t - i));
  const a = GRADES[i];
  const b = GRADES[i + 1];
  const m = (x: number, y: number) => x + (y - x) * k;
  return { tint: [m(a.tint[0], b.tint[0]), m(a.tint[1], b.tint[1]), m(a.tint[2], b.tint[2])], exposure: m(a.exposure, b.exposure), sat: m(a.sat, b.sat), lamps: m(a.lamps, b.lamps) };
}

function photoMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      opacity: { value: 1 },
      tint: { value: new THREE.Vector3(1, 1, 1) },
      exposure: { value: 1 },
      sat: { value: 1 },
      lamps: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float opacity;
      uniform vec3 tint;
      uniform float exposure;
      uniform float sat;
      uniform float lamps;
      varying vec2 vUv;
      void main() {
        vec3 o = texture2D(map, vUv).rgb;
        float l = dot(o, vec3(0.2126, 0.7152, 0.0722));
        vec3 c = mix(vec3(l), o, sat) * tint * exposure;
        // Night: the room lit warm by its lamps; windows and sky (bright, not warm) go deep blue.
        // Windows sit in a band from the horizon up to about 40° above it.
        float band = smoothstep(0.47, 0.52, vUv.y) * (1.0 - smoothstep(0.68, 0.76, vUv.y));
        float outside = band * smoothstep(0.6, 0.95, l) * (1.0 - smoothstep(0.02, 0.14, o.r - o.b));
        vec3 room = mix(vec3(l), o, 0.85) * vec3(1.0, 0.74, 0.48) * 0.62;
        vec3 sky = vec3(0.02, 0.04, 0.11) + o * vec3(0.03, 0.05, 0.12);
        c = mix(c, mix(room, sky, outside), lamps);
        gl_FragColor = vec4(c, opacity);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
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

function Scene(props: SceneProps) {
  const { layout, room, via, light, onGo, onHeading, onReady, setBusy, onShown, api, anchors, base } = props;
  const view = useRef<View>({ yaw: 0, pitch: -0.04, fov: base, vYaw: 0, vPitch: 0 });
  const tweens = useRef<Tween[]>([]);
  const front = useMemo(photoMaterial, []);
  const back = useMemo(photoMaterial, []);
  const frontMesh = useRef<THREE.Mesh>(null);
  const backMesh = useRef<THREE.Mesh>(null);
  const geo = useMemo(() => {
    const g = new THREE.SphereGeometry(100, 96, 48);
    g.scale(-1, 1, 1);
    return g;
  }, []);
  const [shown, setShownState] = useState(-1);
  const setShown = (i: number) => {
    setShownState(i);
    onShown(i);
  };
  const at = useRef(-1);

  // Each frame: the light, on both photos.
  useFrame(() => {
    const g = gradeAt(light);
    for (const m of [front, back]) {
      m.uniforms.tint.value.set(...g.tint);
      m.uniforms.exposure.value = g.exposure;
      m.uniforms.sat.value = g.sat;
      m.uniforms.lamps.value = g.lamps;
    }
  });

  // Every room's small photo, so a jump always has something to show.
  useEffect(() => {
    layout.rooms.forEach((r) => void load(panoFor(r).small));
  }, [layout]);

  // Arriving in a room.
  useEffect(() => {
    let live = true;
    const r = layout.rooms[room];
    if (!r) return;
    const p = panoFor(r);
    const { turn, facing } = photoTurn(layout, room);
    const first = at.current < 0;
    const walking = !first && via !== null;
    const now = () => performance.now();
    const v = view.current;
    tweens.current.length = 0;
    v.vYaw = v.vPitch = 0;

    const sharpen = (mat: THREE.ShaderMaterial) =>
      load(p.src).then((t) => {
        if (live && mat.userData.src === p.small) {
          mat.uniforms.map.value = t;
          mat.userData.src = p.src;
        }
      });

    (async () => {
      setBusy(true);
      setShown(-1);
      const sharp = load(p.src);
      const small = load(p.small);
      // Prefer the sharp photo if it comes quickly.
      const ready = await within(sharp, first ? 1200 : 500);
      const tex = ready ? await sharp : await small;
      if (!live) return;

      const settle = () => {
        if (!live) return;
        // The new photo becomes the front one.
        front.uniforms.map.value = back.uniforms.map.value;
        front.userData.src = back.userData.src;
        front.uniforms.opacity.value = 1;
        back.uniforms.opacity.value = 0;
        frontMesh.current?.rotation.set(0, turn, 0);
        at.current = room;
        setShown(room);
        setBusy(false);
        if (!ready) void sharpen(front);
        // Neighbours next, so the next step is sharp.
        exitsOf(layout, room).forEach((e) => layout.rooms[e.to] && void load(panoFor(layout.rooms[e.to]).src));
      };

      back.uniforms.map.value = tex;
      back.userData.src = ready ? p.src : p.small;
      backMesh.current?.rotation.set(0, turn, 0);

      if (first || still) {
        v.yaw = via ?? facing;
        v.pitch = -0.04;
        back.uniforms.opacity.value = 1;
        front.uniforms.opacity.value = 0;
        settle();
        onReady?.();
        return;
      }

      const t0 = now();
      if (walking) {
        // Turn to the doorway, step through it (zoom in while the next room fades up), then settle.
        const y0 = v.yaw;
        const dy = angleDiff(via!, y0);
        const p0 = v.pitch;
        const turnMs = Math.min(450, Math.abs(dy) * 320 + 120);
        tweens.current.push({ start: t0, dur: turnMs, step: (k) => ((v.yaw = y0 + dy * k), (v.pitch = p0 + (-0.08 - p0) * k)) });
        const f0 = v.fov;
        tweens.current.push({ start: t0 + turnMs, dur: 520, ease: (k) => k * k, step: (k) => (v.fov = f0 - f0 * 0.36 * k) });
        tweens.current.push({ start: t0 + turnMs + 180, dur: 420, step: (k) => ((back.uniforms.opacity.value = k), (front.uniforms.opacity.value = 1 - k * 0.6)) });
        tweens.current.push({
          start: t0 + turnMs + 600,
          dur: 620,
          ease: easeOut,
          step: (k) => ((v.fov = f0 * 0.64 + (base - f0 * 0.64) * k), (v.pitch = -0.08 + 0.04 * k)),
          done: settle,
        });
        // The photo zoomed in on arrival; swap fronts once it is fully shown.
        tweens.current.push({ start: t0 + turnMs + 610, dur: 1, step: () => {}, done: () => (front.uniforms.opacity.value = 0) });
      } else {
        // A jump (tabs, plan): dip, swap, rise.
        const f0 = v.fov;
        tweens.current.push({ start: t0, dur: 320, step: (k) => ((front.uniforms.opacity.value = 1 - k), (v.fov = f0 + 4 * k)) });
        tweens.current.push({
          start: t0 + 330,
          dur: 1,
          step: () => {},
          done: () => {
            v.yaw = facing;
            v.pitch = -0.04;
          },
        });
        tweens.current.push({ start: t0 + 340, dur: 520, ease: easeOut, step: (k) => ((back.uniforms.opacity.value = k), (v.fov = base + 6 * (1 - k))), done: settle });
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, layout]);

  const indoor = useMemo(() => (shown >= 0 ? exitsOf(layout, shown).filter((e) => e.to < layout.rooms.length) : []), [layout, shown]);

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
      <mesh ref={frontMesh} geometry={geo} material={front} renderOrder={0} raycast={() => null} />
      <mesh ref={backMesh} geometry={geo} material={back} renderOrder={1} raycast={() => null} />
      {indoor.map((e) => (
        <Arrow key={`${shown}-${e.to}`} exit={e} shown={shown === room} onGo={(x) => onGo(x.to, x.yaw)} />
      ))}
      <Look view={view} base={base} onHeading={onHeading} tweens={tweens} />
      <Projector anchors={anchors} />
    </>
  );
}

type Label = { key: string; pos: THREE.Vector3; body: (on: boolean) => React.ReactNode };

function Panorama(props: PanoramaProps) {
  const { layout, edges, onGo } = props;
  const [busy, setBusy] = useState(true);
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState(-1);
  const anchors = useRef<Anchor[]>([]);
  const api = useRef<{ lookAt: (yaw: number) => void }>({ lookAt: () => {} });
  const base = props.compact ? 84 : 72;
  const on = shown === props.room && !busy;

  const labels = useMemo(() => {
    if (shown < 0) return [];
    const exits = exitsOf(layout, shown);
    const views = viewsOf(layout, shown);
    const indoor = exits.filter((e) => e.to < layout.rooms.length);
    const outside = exits.filter((e) => e.to >= layout.rooms.length);
    const dir = (yaw: number, r: number, y: number) => new THREE.Vector3(Math.sin(yaw) * r, y, -Math.cos(yaw) * r);
    const out: Label[] = [];
    for (const e of indoor)
      out.push({
        key: `go-${shown}-${e.to}`,
        pos: dir(e.yaw, ARROW_R + 1.1, FLOOR_Y),
        body: (live) => (
          <button
            onClick={() => onGo(e.to, e.yaw)}
            className={`${live ? 'pointer-events-auto' : ''} rounded-full bg-black/45 px-3 py-1 text-[11.5px] font-semibold whitespace-nowrap text-white shadow-lg backdrop-blur-md transition-colors hover:bg-brass-300 hover:text-ink-950`}
          >
            {e.label}
          </button>
        ),
      });
    for (const e of outside) {
      const v = views.find((w) => Math.abs(angleDiff(w.yaw, e.yaw)) < 0.6);
      out.push({
        key: `out-${shown}-${e.to}`,
        pos: dir(e.yaw, 10, -0.6),
        body: (live) => (
          <button
            onClick={() => api.current.lookAt(e.yaw)}
            className={`${live ? 'pointer-events-auto' : ''} flex items-center gap-2 rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-left whitespace-nowrap text-white shadow-lg backdrop-blur-md transition-colors hover:border-brass-300/70`}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" className="text-brass-300">
              <path d="M3 9 9 3M4.5 3H9v4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="leading-tight">
              <span className="block text-[12px] font-semibold">{e.label}</span>
              {v && <span className="block text-[10px] text-white/65">Views of {edges[v.side]}</span>}
            </span>
          </button>
        ),
      });
    }
    for (const w of views) {
      if (outside.some((e) => Math.abs(angleDiff(w.yaw, e.yaw)) < 0.6)) continue;
      out.push({
        key: `view-${shown}-${w.side}`,
        pos: dir(w.yaw, 10, 0.9),
        body: () => (
          <div className="text-center whitespace-nowrap" style={{ textShadow: '0 1px 8px rgba(0,0,0,.6)' }}>
            <p className="text-[9px] font-semibold tracking-[0.24em] text-white/70 uppercase">Views of</p>
            <p className="text-[12px] font-semibold tracking-[0.16em] text-white uppercase">{edges[w.side]}</p>
          </div>
        ),
      });
    }
    return out;
  }, [layout, edges, shown, onGo]);
  anchors.current.length = labels.length;

  return (
    <div className="relative size-full select-none">
      <Canvas flat dpr={[1, 2]} camera={{ fov: base, near: 0.1, far: 300, position: [0, 0, 0] }} gl={{ antialias: true }} style={{ opacity: ready ? 1 : 0, transition: 'opacity .5s ease' }}>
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
