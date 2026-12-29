import type { AreaData, Camera, Way } from './area';
import { EYE, NEAR } from './area';

/**
 * Draws the area on the graphics card: every road is a run of flat ribbons with round ends, woods
 * and water are filled shapes. Lines never add up where they overlap (the brighter one shows), so
 * joints leave no blots, and all of it can be drawn afresh each frame while the view turns.
 */
const COMMON = `#version 300 es
precision highp float;
uniform vec4 cam;    // x, y, cos and sin of the turn
uniform vec4 lens;   // distance of the eye, cos and sin of the tilt, pixels to a metre
uniform vec2 size;   // of the picture, in page pixels
uniform vec4 ink;
vec3 put(vec2 p) {
  vec2 d = vec2(p.x - cam.x, cam.y - p.y);
  float right = d.x * cam.z - d.y * cam.w, ahead = d.x * cam.w + d.y * cam.z;
  return vec3(vec2(right, ahead * lens.y) * lens.w * lens.x, lens.x + ahead * lens.z);
}
float haze(float t) { t /= .42; return t < .25 ? mix(1., .8, t / .25) : max(0., mix(.8, 0., (t - .25) / .75)); }
vec3 ground(float t) { return mix(mix(vec3(.102, .137, .22), vec3(.047, .067, .11), t), vec3(.09, .122, .196), haze(t)); }
`;

const LINE_V = `${COMMON}
uniform float wide, upto;
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 seg;
layout(location = 2) in float run;
out vec2 at; flat out vec2 A, B; out float gone;
void main() {
  vec3 a = put(seg.xy), b = put(seg.zw);
  float len = distance(seg.xy, seg.zw), near = lens.x * ${NEAR.toFixed(3)};
  float part = clamp((upto - run) / max(len, .001), 0., 1.);
  b = mix(a, b, part);
  gl_Position = vec4(2., 2., 2., 1.);
  if (upto < run || (a.z < near && b.z < near)) return;
  if (a.z < near) a = mix(a, b, (near - a.z) / (b.z - a.z));
  if (b.z < near) b = mix(b, a, (near - b.z) / (a.z - b.z));
  A = a.xy / a.z; B = b.xy / b.z;
  vec2 dir = distance(A, B) < .001 ? vec2(1., 0.) : normalize(B - A);
  float r = wide + 1.;
  at = mix(A, B, corner.y) + vec2(-dir.y, dir.x) * corner.x * r + dir * (corner.y * 2. - 1.) * r;
  gone = run + len * part * corner.y;
  gl_Position = vec4(at / (size * .5), 0., 1.);
}`;
const LINE_F = `${COMMON}
uniform float wide, sharp, dash;
in vec2 at; flat in vec2 A, B; in float gone;
out vec4 o;
void main() {
  vec2 ab = B - A, p = at - A;
  float d = length(p - ab * clamp(dot(p, ab) / max(dot(ab, ab), 1e-6), 0., 1.));
  float on = clamp((wide - d) * sharp + .5, 0., 1.);
  if (dash > 0.) on *= step(fract(gone / dash), .5);
  float t = .5 - at.y / size.y;
  o = vec4(mix(ground(t), ink.rgb, ink.a * on * (1. - haze(t))), 1.);
}`;
const FILL_V = `${COMMON}
uniform float flat_;
layout(location = 0) in vec2 p;
out float t;
void main() {
  if (flat_ > .5) { gl_Position = vec4(p, 0., 1.); t = .5 - p.y * .5; return; }
  vec3 q = put(p);
  gl_Position = vec4(q.xy / (size * .5), q.z - lens.x * ${(NEAR * 2).toFixed(3)}, q.z);
}`;
const FILL_F = `${COMMON}
in float t;
out vec4 o;
void main() { o = vec4(mix(ground(t), ink.rgb, ink.a * (1. - haze(t))), 1.); }`;

export type Ink = [number, number, number, number];
/** Lines to draw: where they start in their buffer, and how many pieces they have. */
interface Run {
  buffer: WebGLBuffer;
  from: number;
  count: number;
}

export interface AreaGL {
  /** False until it can draw. */
  ready(): boolean;
  size(w: number, h: number, dpr: number): void;
  /** The ground, and the view everything after it is drawn from. */
  begin(c: Camera): void;
  /** Roads of a class (0–4), the metro lines (5, dashed) or the coast (6). */
  roads(kind: number, wide: number, ink: Ink): void;
  /** The way to a place, as far as `upto` metres. */
  way(w: Way, upto: number, wide: number, ink: Ink): void;
  dots(xy: Float32Array, count: number, wide: number, ink: Ink): void;
  dispose(): void;
}

/** Null where the browser has no WebGL 2. */
export function areaGL(canvas: HTMLCanvasElement, data: AreaData): AreaGL | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, stencil: true, depth: false });
  if (!gl) return null;
  const program = (v: string, f: string) => {
    const p = gl.createProgram()!;
    for (const [kind, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    const seen = new Map<string, WebGLUniformLocation | null>();
    return { p, u: (n: string) => (seen.has(n) ? seen.get(n)! : (seen.set(n, gl.getUniformLocation(p, n)), seen.get(n)!)) };
  };
  // The programs are made ready off to the side; asking about them before that would hold up the page.
  const aside = gl.getExtension('KHR_parallel_shader_compile');
  let made = false;
  const line = program(LINE_V, LINE_F);
  const fill = program(FILL_V, FILL_F);
  const put = (a: Float32Array | Uint32Array, target: number = gl.ARRAY_BUFFER) => {
    const b = gl.createBuffer()!;
    gl.bindBuffer(target, b);
    gl.bufferData(target, a, gl.STATIC_DRAW);
    return b;
  };

  // Lines as pieces: start x, y, end x, y, and how far along the line the piece starts.
  const pieces = (lists: number[][][]) => {
    const all: number[] = [];
    const runs = lists.map((list) => {
      const from = all.length / 5;
      for (const l of list) {
        let run = 0;
        for (let i = 2; i < l.length; i += 2) {
          all.push(l[i - 2], l[i - 1], l[i], l[i + 1], run);
          run += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]);
        }
      }
      return { from, count: all.length / 5 - from };
    });
    const buffer = put(new Float32Array(all));
    return runs.map((r): Run => ({ ...r, buffer }));
  };
  const kinds = pieces([...data.roads, data.metro, data.shore]);
  const ways = new Map<Way, Run>();
  const corners = put(new Float32Array([-1, 0, 1, 0, -1, 1, 1, 1]));
  const lines = gl.createVertexArray();
  gl.bindVertexArray(lines);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  for (const i of [1, 2]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribDivisor(i, 1);
  }
  const spots = gl.createBuffer()!;

  // Shapes as fans: a point covered an even number of times is outside, which the stencil counts.
  const shape = (list: number[][]) => {
    const [xy, fan]: [number[], number[]] = [[], []];
    for (const l of list) {
      const from = xy.length / 2;
      for (const n of l) xy.push(n);
      for (let i = 1; i + 1 < l.length / 2; i++) fan.push(from, from + i, from + i + 1);
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    put(new Float32Array(xy));
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    put(new Uint32Array(fan), gl.ELEMENT_ARRAY_BUFFER);
    return { vao, count: fan.length };
  };
  const wood = shape(data.wood);
  const water = shape(data.water);
  const page = gl.createVertexArray();
  gl.bindVertexArray(page);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.enableVertexAttribArray(0);
  put(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  let [w, h, dpr] = [1, 1, 1];
  const aim = (c: Camera) => {
    for (const { p, u } of [line, fill]) {
      gl.useProgram(p);
      gl.uniform4f(u('cam'), c.x, c.y, Math.cos(c.turn), Math.sin(c.turn));
      gl.uniform4f(u('lens'), (EYE * h) / c.k, Math.cos(c.tilt), Math.sin(c.tilt), c.k);
      gl.uniform2f(u('size'), w, h);
    }
  };
  const paint = (ink: Ink) => {
    gl.uniform1f(fill.u('flat_'), 1);
    gl.uniform4fv(fill.u('ink'), ink);
    gl.bindVertexArray(page);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const strokes = (r: Run, wide: number, ink: Ink, upto = 1e9, dash = 0) => {
    if (!r.count) return;
    gl.useProgram(line.p);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.uniform1f(line.u('wide'), wide / 2);
    gl.uniform1f(line.u('sharp'), dpr);
    gl.uniform1f(line.u('upto'), upto);
    gl.uniform1f(line.u('dash'), dash);
    gl.uniform4fv(line.u('ink'), ink);
    gl.bindVertexArray(lines);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.buffer);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, r.from * 20);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, r.from * 20 + 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, r.count);
  };
  let k = 1;
  return {
    ready: () => {
      if (made) return true;
      if (aside && ![line, fill].every(({ p }) => gl.getProgramParameter(p, aside.COMPLETION_STATUS_KHR))) return false;
      for (const { p } of [line, fill]) if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || 'The map could not be drawn');
      return (made = true);
    },
    size: (nw, nh, nd) => {
      [w, h, dpr] = [nw, nh, nd];
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    begin: (c) => {
      k = c.k;
      aim(c);
      gl.useProgram(fill.p);
      gl.disable(gl.BLEND);
      gl.disable(gl.STENCIL_TEST);
      paint([0, 0, 0, 0]);
      gl.enable(gl.STENCIL_TEST);
      for (const [s, ink] of [[wood, [0.33, 0.57, 0.41, 0.26]], [water, [0.25, 0.47, 0.67, 0.42]]] as [typeof wood, Ink][]) {
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0, 1);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
        gl.uniform1f(fill.u('flat_'), 0);
        gl.bindVertexArray(s.vao);
        gl.drawElements(gl.TRIANGLES, s.count, gl.UNSIGNED_INT, 0);
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.EQUAL, 1, 1);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        paint(ink);
      }
      gl.disable(gl.STENCIL_TEST);
    },
    roads: (kind, wide, ink) => strokes(kinds[kind], wide, ink, 1e9, kind === 5 ? 10 / k : 0),
    way: (path, upto, wide, ink) => {
      let r = ways.get(path);
      if (!r) ways.set(path, (r = pieces([[path.pts.flat()]])[0]));
      strokes(r, wide, ink, upto);
    },
    dots: (xy, count, wide, ink) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, spots);
      gl.bufferData(gl.ARRAY_BUFFER, xy, gl.DYNAMIC_DRAW);
      strokes({ buffer: spots, from: 0, count }, wide, ink);
    },
    // (The context itself goes with the canvas; losing it by hand would break a second mount on the same one.)
    dispose: () => {
      for (const b of [corners, spots, kinds[0].buffer, ...[...ways.values()].map((r) => r.buffer)]) gl.deleteBuffer(b);
      gl.deleteProgram(line.p);
      gl.deleteProgram(fill.p);
    },
  };
}
