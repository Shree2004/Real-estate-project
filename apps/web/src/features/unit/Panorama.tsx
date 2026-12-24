import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useVisit } from '../../store/visit';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Pt, UnitLayout } from '@re/shared';
import { Projector, type Anchor } from './Projector';
import { buildHome3D, distanceMap, EYE, GLSL_SKY, planWalk, showLeaves, type Home3D, type Walk } from './stroll';
import { angleDiff, bearing, exitsOf, sightOf, type Exit, type RoomShot } from './walk';

/**
 * S4 — standing in a room. Each room is a photoreal render from just inside its door, made
 * offline from the plan (tools/render), reaching 320° round: all but the doorway at your back.
 * Drag to look round within it. A doorway walks you on to the next room: you turn to it and
 * walk through, the home in true depth around you (stroll.ts), and arrive on the next room's
 * render. Clear windows look out on the view from this home's floor.
 */

export interface PanoramaProps {
  /** The home as placed on its floor (mirrored as it stands). */
  layout: UnitLayout;
  /** Its home type's plan as drawn, and how this home mirrors it: the 3D home is built from these. */
  drawn: UnitLayout;
  mirror: [boolean, boolean];
  shots: RoomShot[];
  /** What the windows look out on (a full panorama). */
  outside: string;
  /** Index into the rooms. */
  room: number;
  /** The bearing of the doorway walked through; null for a jump (room tabs, the plan). */
  via: number | null;
  /** Go straight there (picked on the plan) rather than walking through the home. */
  direct?: boolean;
  onGo: (to: number, yaw: number) => void;
  onHeading?: (yaw: number) => void;
  /** Where you are while walking between rooms (null once you arrive). */
  onSpot?: (at: Pt | null) => void;
  onReady?: () => void;
  compact?: boolean;
}

const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How many of the next rooms' renders wait on the GPU: phones have little to spare, and a hall can have eight rooms off it. */
const AHEAD = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches ? 3 : Infinity;
const rad = THREE.MathUtils.degToRad;
const clamp = THREE.MathUtils.clamp;
const FOV_MIN = rad(30);
const FOV_MAX = rad(88);
/** Kept clear of the render's edges. */
const EDGE = rad(1.5);
/** A touch below level: a little more floor and furniture, a little less ceiling. */
const PITCH0 = -0.05;
/** Doorway markers float about waist height (eye height is 5 ft). */
const MARK_Y = -1.7;

// ---------------------------------------------------------------- the renders

const loader = new THREE.TextureLoader();
const cache = new Map<string, Promise<THREE.Texture>>();

/**
 * A render as a texture, drawn exactly as rendered (the shaders pass its colours straight out).
 * Transparent parts (the view through clear glass) are premultiplied, so they blend cleanly.
 */
function loadRender(url: string, gl: THREE.WebGLRenderer, mips = true): Promise<THREE.Texture> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((t) => {
      t.colorSpace = THREE.NoColorSpace;
      t.premultiplyAlpha = true;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      t.generateMipmaps = mips;
      t.anisotropy = gl.capabilities.getMaxAnisotropy();
      t.wrapS = mips ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      // Upload now, so a walk never waits on it.
      gl.initTexture(t);
      return t;
    });
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return p;
}

/** Let go of renders no longer near (each is ~40 MB on the GPU). */
function keepOnly(urls: Set<string>, keep: string) {
  for (const [url, p] of cache)
    if (!urls.has(url) && url !== keep) {
      cache.delete(url);
      void p.then((t) => t.dispose()).catch(() => {});
    }
}

// ---------------------------------------------------------------- the view

interface Cam {
  yaw: number;
  pitch: number;
  /** Vertical field of view, radians. */
  fov: number;
}

interface Layer {
  room: number;
  shot: RoomShot | null;
  tex: THREE.Texture | null;
  /** The room's small all-round render: it carries on past the main one's edges. */
  fill: THREE.Texture | null;
  cam: Cam;
}

const hfovOf = (fov: number, aspect: number) => 2 * Math.atan(Math.tan(fov / 2) * aspect);

/** Keeps a view inside its render, clear of the edges. */
function fit(cam: Cam, shot: RoomShot, aspect: number) {
  const maxV = 2 * (shot.lat - EDGE);
  const maxH = shot.span - 2 * EDGE;
  const maxVofH = maxH < Math.PI - 0.05 ? 2 * Math.atan(Math.tan(maxH / 2) / aspect) : Infinity;
  cam.fov = clamp(cam.fov, Math.min(FOV_MIN, maxV), Math.min(FOV_MAX, maxV, maxVofH));
  const lim = Math.max(0, shot.span / 2 - EDGE - hfovOf(cam.fov, aspect) / 2);
  cam.yaw = shot.yaw + clamp(angleDiff(cam.yaw, shot.yaw), -lim, lim);
  const up = Math.max(0, shot.lat - EDGE - cam.fov / 2);
  cam.pitch = clamp(cam.pitch, -up, up);
}

const vertex = /* glsl */ `
  varying vec2 vNdc;
  void main() {
    vNdc = position.xy;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/**
 * Two renders, each seen through its own camera (yaw, pitch, fov), the second dissolving in
 * over the first. A render covers longitudes centre ± span/2 and latitudes ± lat; past that
 * (the corners of the screen, turned or tilted to the limit) its all-round companion carries
 * on. Where they are transparent (clear glass), the view from this floor shows through.
 */
const fragment = /* glsl */ `
  varying vec2 vNdc;
  uniform float aspect;
  uniform sampler2D texA;
  uniform sampler2D texB;
  uniform sampler2D fillA;
  uniform sampler2D fillB;
  uniform vec3 camA;
  uniform vec3 camB;
  uniform vec4 imgA;
  uniform vec4 imgB;
  uniform float mixB;
  const float PI = 3.14159265;
  ${GLSL_SKY}

  vec3 ray(vec3 cam) {
    float t = tan(cam.z * 0.5);
    vec3 d = normalize(vec3(vNdc.x * t * aspect, vNdc.y * t, -1.0));
    float cp = cos(cam.y), sp = sin(cam.y);
    d = vec3(d.x, d.y * cp - d.z * sp, d.y * sp + d.z * cp);
    float cy = cos(cam.x), sy = sin(cam.x);
    return vec3(d.x * cy - d.z * sy, d.y, d.x * sy + d.z * cy);
  }

  vec3 see(sampler2D tex, sampler2D fill, vec3 cam, vec4 img) {
    vec3 d = ray(cam);
    float b = atan(d.x, -d.z);
    float e = asin(clamp(d.y, -1.0, 1.0));
    float lon = mod(b - img.x + PI, 2.0 * PI) - PI;
    float u = 0.5 + lon / img.y;
    float v = 0.5 + e / (2.0 * img.z);
    float uf = 0.5 + lon / (2.0 * PI);
    if (img.w > 0.5) {
      u = 1.0 - u;
      uf = 1.0 - uf;
    }
    float k = smoothstep(0.0, 0.005, u) * smoothstep(0.0, 0.005, 1.0 - u) * smoothstep(0.0, 0.015, v) * smoothstep(0.0, 0.015, 1.0 - v);
    vec4 c = mix(texture2D(fill, vec2(uf, 0.5 + e / PI)), texture2D(tex, clamp(vec2(u, v), 0.0, 1.0)), k);
    return c.rgb + skyAt(d) * (1.0 - c.a);
  }

  void main() {
    vec3 c = see(texA, fillA, camA, imgA);
    if (mixB > 0.001) c = mix(c, see(texB, fillB, camB, imgB), mixB);
    gl_FragColor = vec4(c, 1.0);
  }`;

const domeVertex = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vPos = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const domeFragment = /* glsl */ `
  varying vec3 vPos;
  ${GLSL_SKY}
  void main() {
    gl_FragColor = vec4(skyAt(normalize(vPos - cameraPosition)), 1.0);
  }`;

type Tween = { start: number; dur: number; step: (k: number) => void; done?: () => void };
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);
const easeIn = (k: number) => k * k * k;
const smooth = (k: number, a: number, b: number) => THREE.MathUtils.smoothstep(k, a, b);

interface Walking {
  plan: Walk;
  start: number;
  main: Map<number, THREE.Texture>;
  fill: Map<number, THREE.Texture>;
  from: Cam;
  done: () => void;
  spotAt: number;
}

// ---------------------------------------------------------------- scene

interface SceneProps extends PanoramaProps {
  base: number;
  setShown: (i: number) => void;
  setFailed: (b: boolean) => void;
  anchors: React.RefObject<Anchor[]>;
}

function Scene({ layout, drawn, mirror, shots, outside, room, via, direct, onHeading, onSpot, onReady, base, setShown, setFailed, anchors }: SceneProps) {
  const { gl, camera, scene, size } = useThree();
  const cam = camera as THREE.PerspectiveCamera;
  const aspect = size.width / Math.max(1, size.height);
  const aspectRef = useRef(aspect);
  aspectRef.current = aspect;

  const A = useRef<Layer>({ room: -1, shot: null, tex: null, fill: null, cam: { yaw: 0, pitch: PITCH0, fov: base } });
  const B = useRef<Layer>({ room: -1, shot: null, tex: null, fill: null, cam: { yaw: 0, pitch: PITCH0, fov: base } });
  const mixB = useRef(0);
  const spin = useRef({ yaw: 0, pitch: 0 });
  const tweens = useRef<Tween[]>([]);
  const walking = useRef<Walking | null>(null);
  const lastHeading = useRef(NaN);
  const quad = useRef<THREE.Mesh>(null);
  const blank = useMemo(() => {
    const t = new THREE.DataTexture(new Uint8Array([11, 17, 32, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        uniforms: {
          aspect: { value: 1 },
          texA: { value: null },
          texB: { value: null },
          fillA: { value: null },
          fillB: { value: null },
          camA: { value: new THREE.Vector3() },
          camB: { value: new THREE.Vector3() },
          imgA: { value: new THREE.Vector4(0, Math.PI, 1, 0) },
          imgB: { value: new THREE.Vector4(0, Math.PI, 1, 0) },
          mixB: { value: 0 },
          sky: { value: null },
          skyOn: { value: 0 },
        },
        depthTest: false,
        depthWrite: false,
      }),
    [],
  );

  // ---- the 3D home for walking, and the sky round it
  const dome = useMemo(() => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(300, 48, 24),
      new THREE.ShaderMaterial({ vertexShader: domeVertex, fragmentShader: domeFragment, side: THREE.BackSide, depthWrite: false, uniforms: { sky: { value: null }, skyOn: { value: 0 } } }),
    );
    m.renderOrder = -2;
    m.frustumCulled = false;
    m.visible = false;
    return m;
  }, []);
  const home = useRef<Home3D | null>(null);
  const maps = useRef(new Map<number, THREE.WebGLCubeRenderTarget>());
  const sky = useRef<THREE.Texture | null>(null);
  const mx = mirror[0];
  const my = mirror[1];

  const skyUniforms = () => [material.uniforms, (dome.material as THREE.ShaderMaterial).uniforms, home.current?.material.uniforms].filter(Boolean) as Record<string, THREE.IUniform>[];
  const ensureHome = () => {
    if (!home.current) {
      home.current = buildHome3D(drawn, mx, my);
      home.current.shown.visible = false;
      scene.add(home.current.shown);
      for (const u of skyUniforms()) {
        u.sky.value = sky.current;
        u.skyOn.value = sky.current ? 1 : 0;
      }
    }
    return home.current;
  };
  const mapOf = (r: number) => {
    let m = maps.current.get(r);
    if (!m) {
      m = distanceMap(gl, ensureHome(), r, shots[r].at);
      maps.current.set(r, m);
    }
    return m;
  };

  useEffect(() => {
    scene.add(dome);
    return () => {
      scene.remove(dome);
      dome.geometry.dispose();
      (dome.material as THREE.Material).dispose();
      if (home.current) {
        scene.remove(home.current.shown);
        home.current.dispose();
        home.current = null;
      }
      for (const m of maps.current.values()) m.dispose();
      maps.current.clear();
    };
  }, [scene, dome]);

  // The view from this floor.
  const skyReady = useMemo(
    () =>
      loadRender(outside, gl, false)
        .then((t) => {
          sky.current = t;
          for (const u of skyUniforms()) {
            u.sky.value = t;
            u.skyOn.value = 1;
          }
        })
        .catch(() => {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [outside, gl],
  );

  // ---- drag to look, wheel or pinch to zoom, arrow keys to turn
  useEffect(() => {
    const el = gl.domElement;
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let lastT = 0;
    el.style.cursor = 'grab';
    el.style.touchAction = 'none';
    const busy = () => tweens.current.length > 0 || !!walking.current;
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      spin.current.yaw = spin.current.pitch = 0;
      el.style.cursor = 'grabbing';
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p || busy()) return;
      const c = A.current.cam;
      if (pts.size === 2) {
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) c.fov *= pinch / d;
        pinch = d;
        return;
      }
      const k = c.fov / el.clientHeight;
      const dx = (e.clientX - p.x) * k;
      const dy = (e.clientY - p.y) * k;
      c.yaw -= dx;
      c.pitch += dy;
      const now = performance.now();
      const dt = Math.max(8, now - lastT);
      lastT = now;
      spin.current.yaw = (-dx / dt) * 16;
      spin.current.pitch = (dy / dt) * 16;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      pinch = 0;
      if (!pts.size) el.style.cursor = 'grab';
      if (performance.now() - lastT > 80) spin.current.yaw = spin.current.pitch = 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!busy()) A.current.cam.fov *= Math.exp(e.deltaY * 0.0012);
    };
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || busy() || useVisit.getState().open) return;
      if (e.key === 'ArrowLeft') spin.current.yaw = -0.03;
      if (e.key === 'ArrowRight') spin.current.yaw = 0.03;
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
  }, [gl]);

  /** Ends a walk where it was going: standing on that room's render. */
  const arriveFromWalk = () => {
    const w = walking.current;
    if (!w) return;
    walking.current = null;
    const to = w.plan.rooms[w.plan.rooms.length - 1];
    const a = A.current;
    a.room = to;
    a.shot = shots[to];
    a.tex = w.main.get(to) ?? null;
    a.fill = w.fill.get(to) ?? null;
    a.cam = { yaw: w.plan.endYaw, pitch: PITCH0, fov: base };
    fit(a.cam, a.shot, aspectRef.current);
    mixB.current = 0;
    if (home.current) home.current.shown.visible = false;
    dome.visible = false;
    if (quad.current) quad.current.visible = true;
    cam.position.set(0, 0, 0);
    onSpot?.(null);
    w.done();
  };

  // ---- arriving in a room
  useEffect(() => {
    const next = shots[room];
    if (!next) return;
    let dead = false;
    const a = A.current;
    // A walk cut short by another: arrive where it was going, and set off again from there.
    arriveFromWalk();
    if (B.current.shot && mixB.current > 0) {
      if (mixB.current > 0.5) Object.assign(a, B.current, { cam: { ...B.current.cam } });
      mixB.current = 0;
    }
    B.current.shot = null;
    tweens.current.length = 0;
    spin.current.yaw = spin.current.pitch = 0;
    setShown(-1);
    setFailed(false);
    const settle = () => {
      setShown(room);
      const near = new Set([next.url, next.fill]);
      const exits = exitsOf(layout, room, next.at).sort((p, q) => p.dist - q.dist);
      exits.forEach((e, i) => {
        const s = shots[e.to];
        if (!s) return;
        near.add(s.fill);
        void loadRender(s.fill, gl, false).catch(() => {});
        if (i < AHEAD) {
          near.add(s.url);
          void loadRender(s.url, gl).catch(() => {});
        } else {
          // Just downloaded, ready to load in a moment.
          new Image().src = s.url;
        }
      });
      keepOnly(near, outside);
      for (const [r, m] of maps.current)
        if (r !== room) {
          m.dispose();
          maps.current.delete(r);
        }
      // Have the 3D home ready for the first walk.
      if (!still) setTimeout(() => !dead && ensureHome(), 400);
    };
    const arrive = (c: Cam) => fit(c, next, aspectRef.current);
    const first = !a.shot;
    const pending = Promise.all([loadRender(next.url, gl), loadRender(next.fill, gl, false).catch(() => null)]);

    if (first || still || a.room === room) {
      Promise.all([pending, skyReady])
        .then(([[t, f]]) => {
          if (dead) return;
          a.room = room;
          a.shot = next;
          a.tex = t;
          a.fill = f;
          a.cam = { yaw: next.look, pitch: PITCH0, fov: base };
          arrive(a.cam);
          mixB.current = 0;
          settle();
          onReady?.();
        })
        .catch(() => !dead && setFailed(true));
      return () => {
        dead = true;
      };
    }

    // Walk there, through the doorways, in the 3D home (unless picked on the plan: then straight there).
    const from = a.room;
    const plan = direct ? null : planWalk(layout, shots, from, room, a.cam.yaw, hfovOf(base, aspectRef.current));
    if (plan) {
      const loads = plan.rooms.map((r) =>
        Promise.all([loadRender(shots[r].url, gl), loadRender(shots[r].fill, gl, false).catch(() => blank)]).then(([m, f]) => [r, m, f] as const),
      );
      Promise.all(loads)
        .then((got) => {
          if (dead) return;
          const h = ensureHome();
          for (const r of plan.rooms) mapOf(r);
          showLeaves(h, plan.rooms);
          h.shown.visible = true;
          dome.visible = true;
          if (quad.current) quad.current.visible = false;
          walking.current = {
            plan,
            start: performance.now(),
            main: new Map(got.map(([r, m]) => [r, m])),
            fill: new Map(got.map(([r, , f]) => [r, f])),
            from: { ...a.cam },
            done: settle,
            spotAt: 0,
          };
        })
        .catch(() => !dead && setFailed(true));
      return () => {
        dead = true;
      };
    }

    // Straight there, no way through, or no 3D: turn towards the doorway if there is one, then dissolve across.
    const src = a.shot!;
    const lean = via !== null && Math.abs(angleDiff(via, src.yaw)) < src.span / 2 - EDGE;
    const now = performance.now();
    let turned = now;
    if (lean) {
      const c = a.cam;
      const y0 = c.yaw;
      const p0 = c.pitch;
      const target = { ...c, yaw: via! };
      fit(target, src, aspectRef.current);
      const dy = angleDiff(target.yaw, y0);
      const dur = Math.min(520, 160 + Math.abs(dy) * 320);
      turned = now + dur;
      tweens.current.push({
        start: now,
        dur,
        step: (k) => {
          c.yaw = y0 + dy * easeInOut(k);
          c.pitch = p0 + (PITCH0 - p0) * easeInOut(k);
        },
      });
    }
    pending
      .then(([t, f]) => {
        if (dead) return;
        const b = B.current;
        const f0 = a.cam.fov;
        const fb = base * (lean ? 0.74 : 0.9);
        b.room = room;
        b.shot = next;
        b.tex = t;
        b.fill = f;
        b.cam = { yaw: next.look, pitch: PITCH0, fov: fb };
        arrive(b.cam);
        const fb0 = b.cam.fov;
        const dur = lean ? 1150 : 700;
        tweens.current.push({
          start: Math.max(performance.now(), turned),
          dur,
          step: (k) => {
            if (lean) a.cam.fov = f0 * (1 - 0.36 * easeIn(Math.min(1, k / 0.8)));
            b.cam.fov = fb0 + (base - fb0) * easeOut(smooth(k, lean ? 0.3 : 0, 1));
            mixB.current = lean ? smooth(k, 0.28, 0.78) : easeInOut(k);
          },
          done: () => {
            Object.assign(a, b, { cam: { ...b.cam, fov: base } });
            arrive(a.cam);
            b.shot = null;
            mixB.current = 0;
            settle();
          },
        });
      })
      .catch(() => !dead && setFailed(true));
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, shots]);

  // Phones held upright see a narrow strip; the base view follows the screen.
  useEffect(() => {
    const a = A.current;
    if (a.shot && !tweens.current.length && !walking.current) {
      a.cam.fov = base;
      fit(a.cam, a.shot, aspect);
    }
  }, [base, aspect]);

  const heading = (yaw: number) => {
    if (onHeading && !(Math.abs(angleDiff(yaw, lastHeading.current)) <= 0.004)) {
      lastHeading.current = yaw;
      onHeading(yaw);
    }
  };

  useFrame(() => {
    const now = performance.now();

    // ---- walking between rooms
    const w = walking.current;
    if (w) {
      const t = now - w.start;
      const p = w.plan.pose(t);
      const u = home.current!.material.uniforms;
      const put = (r: number, tex: string, fill: string, dep: string, capK: string, img: string) => {
        const s = shots[r];
        u[tex].value = w.main.get(r) ?? blank;
        const f = w.fill.get(r);
        u[fill].value = f ?? blank;
        u.fills.value.setComponent(fill === 'fillA' ? 0 : 1, f && f !== blank ? 1 : 0);
        u[dep].value = maps.current.get(r)?.texture ?? null;
        u[capK].value.set(s.at[0], EYE, s.at[1]);
        u[img].value.set(s.yaw, s.span, s.lat, s.flip ? 1 : 0);
      };
      put(w.plan.rooms[p.leg], 'texA', 'fillA', 'depA', 'capA', 'imgA');
      put(w.plan.rooms[p.leg + 1], 'texB', 'fillB', 'depB', 'capB', 'imgB');
      u.mixB.value = p.mix;
      const pitch = w.from.pitch + (PITCH0 - w.from.pitch) * smooth(p.k, 0, 0.3);
      const fov = w.from.fov + (base - w.from.fov) * smooth(p.k, 0, 0.45);
      cam.position.set(p.x, p.y, p.z);
      cam.rotation.set(pitch, -p.yaw, p.roll, 'YXZ');
      cam.fov = THREE.MathUtils.radToDeg(fov);
      cam.updateProjectionMatrix();
      dome.position.copy(cam.position);
      heading(p.yaw);
      if (onSpot && now - w.spotAt > 40) {
        w.spotAt = now;
        onSpot([p.x, p.z]);
      }
      if (t >= w.plan.ms) arriveFromWalk();
      return;
    }

    // ---- standing in a room
    const list = tweens.current;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (now < t.start) continue;
      const k = Math.min(1, (now - t.start) / t.dur);
      t.step(k);
      if (k >= 1) {
        list.splice(i--, 1);
        t.done?.();
      }
    }
    const a = A.current;
    const b = B.current;
    const s = spin.current;
    if (Math.abs(s.yaw) > 1e-5 || Math.abs(s.pitch) > 1e-5) {
      a.cam.yaw += s.yaw;
      a.cam.pitch += s.pitch;
      s.yaw *= 0.92;
      s.pitch *= 0.92;
    }
    if (a.shot) fit(a.cam, a.shot, aspect);

    const u = material.uniforms;
    u.aspect.value = aspect;
    u.texA.value = a.tex ?? blank;
    u.texB.value = b.tex ?? blank;
    u.fillA.value = a.fill ?? blank;
    u.fillB.value = b.fill ?? blank;
    const put = (v: THREE.Vector3, wv: THREE.Vector4, l: Layer) => {
      v.set(l.cam.yaw, l.cam.pitch, l.cam.fov);
      if (l.shot) wv.set(l.shot.yaw, l.shot.span, l.shot.lat, l.shot.flip ? 1 : 0);
    };
    put(u.camA.value, u.imgA.value, a);
    put(u.camB.value, u.imgB.value, b);
    u.mixB.value = b.shot ? mixB.current : 0;

    // The scene camera follows the room you're in, for the doorway markers.
    cam.rotation.set(a.cam.pitch, -a.cam.yaw, 0, 'YXZ');
    const deg = THREE.MathUtils.radToDeg(a.cam.fov);
    if (Math.abs(cam.fov - deg) > 0.01) {
      cam.fov = deg;
      cam.updateProjectionMatrix();
    }
    heading(a.cam.yaw);
  });

  return (
    <>
      <mesh ref={quad} frustumCulled={false} material={material} renderOrder={-1} raycast={() => null}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <Projector anchors={anchors} />
    </>
  );
}

// ---------------------------------------------------------------- doorway markers

function Mark({ exit, onGo, live }: { exit: Exit; onGo: (e: Exit) => void; live: boolean }) {
  return (
    <button onClick={() => onGo(exit)} className={`${live ? 'pointer-events-auto' : ''} group flex flex-col items-center gap-1.5 outline-none`} aria-label={`Walk to the ${exit.label}`}>
      <span className="relative grid size-11 place-items-center">
        <span className="absolute inset-0 animate-[mark_2.4s_ease-out_infinite] rounded-full motion-reduce:animate-none border border-white/60" />
        <span className="grid size-11 place-items-center rounded-full border border-white/55 bg-black/30 text-white shadow-[0_6px_24px_rgba(0,0,0,.35)] backdrop-blur-md transition-all duration-200 group-hover:scale-110 group-hover:border-brass-300 group-hover:bg-brass-300 group-hover:text-ink-950 group-focus-visible:scale-110 group-focus-visible:bg-brass-300 group-focus-visible:text-ink-950">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
            <path d="M3 10.5 8 5.5l5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </span>
      <span className="rounded-full bg-black/55 px-2.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap text-white shadow-lg backdrop-blur-md transition-colors group-hover:bg-brass-300 group-hover:text-ink-950">
        {exit.label}
      </span>
    </button>
  );
}

function Panorama(props: PanoramaProps) {
  const { layout, shots, onGo } = props;
  const [shown, setShown] = useState(-1);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const anchors = useRef<Anchor[]>([]);
  const base = rad(props.compact ? 74 : 64);
  const on = shown === props.room;

  // Doorways in sight are marked where they stand; the rest (the way you came in, and any
  // round a corner) wait at the side.
  const { ahead, aside } = useMemo(() => {
    const shot = shots[shown];
    const room = layout.rooms[shown];
    if (!shot || !room) return { ahead: [], aside: [] };
    const ahead: { e: Exit; p: Pt }[] = [];
    const aside: Exit[] = [];
    for (const e of exitsOf(layout, shown, shot.at)) {
      const p = sightOf(room, shot.at, e);
      if (p && Math.abs(angleDiff(bearing(shot.at, p), shot.yaw)) < shot.span / 2 - rad(8)) ahead.push({ e, p });
      else aside.push(e);
    }
    aside.sort((a, b) => Number(b.to === shot.from) - Number(a.to === shot.from));
    return { ahead, aside };
  }, [layout, shots, shown]);
  anchors.current.length = ahead.length;
  const shot = shots[shown];
  const here = shot?.at;
  const go = (e: Exit, p: Pt = e.at) => here && onGo(e.to, bearing(here, p));

  return (
    <div className="relative size-full select-none">
      <Canvas dpr={[1, 2]} camera={{ fov: 64, near: 0.03, far: 400, position: [0, 0, 0] }} gl={{ antialias: false }} style={{ opacity: ready ? 1 : 0, transition: 'opacity .6s ease' }}>
        <Scene
          {...props}
          base={base}
          setShown={setShown}
          setFailed={setFailed}
          anchors={anchors}
          onReady={() => {
            setReady(true);
            props.onReady?.();
          }}
        />
      </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-500" style={{ opacity: on ? 1 : 0 }}>
        {here &&
          ahead.map(({ e, p }, i) => (
            <div
              key={`${shown}-${e.to}`}
              ref={(el) => {
                anchors.current[i] = { el, pos: new THREE.Vector3(p[0] - here[0], MARK_Y, p[1] - here[1]) };
              }}
              className="absolute top-0 left-0"
              style={{ visibility: 'hidden' }}
            >
              <div className="-translate-x-1/2 -translate-y-1/2">
                <Mark exit={e} onGo={(x) => go(x, p)} live={on} />
              </div>
            </div>
          ))}
        {aside.length > 0 && (
          <div className="absolute top-1/2 left-4 flex -translate-y-1/2 flex-col items-start gap-2 md:left-5">
            {aside.map((e) => {
              const back = e.to === shot?.from;
              return (
                <button
                  key={e.to}
                  onClick={() => go(e)}
                  className={`${on ? 'pointer-events-auto' : ''} glass flex h-9 items-center gap-2 rounded-full pr-3.5 pl-2.5 text-[12px] font-semibold text-white transition-colors hover:text-brass-300`}
                >
                  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
                    {back ? (
                      <path d="M5.5 3 2 6.5 5.5 10M2.5 6.5h6a3.5 3.5 0 0 1 0 7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    ) : (
                      <path d="M2.5 7h8.5M7.5 3.5 11 7l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    )}
                  </svg>
                  {back ? `Back to ${e.label.toLowerCase()}` : e.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {!ready && !failed && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex items-center gap-3 text-[12px] text-white/60">
            <span className="size-4 animate-spin rounded-full border-2 border-white/20 border-t-brass-300" />
            Stepping inside…
          </div>
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 grid place-items-center">
          <p className="glass rounded-xl px-4 py-3 text-[12.5px] text-white/80">This room's view couldn't be loaded. Try another room.</p>
        </div>
      )}
    </div>
  );
}

export default memo(Panorama);
