import type { TimeOfDay } from '@re/shared';
import { buildMesh, cardCorners, renderPose, viewProjection, type Estate, type Pose } from './scene';

/**
 * Draws the towers: the Blender render projected back onto the shapes it was made from, so the
 * camera can move round them for real. From the render's own viewpoint the picture is exactly
 * the render; away from it, piers slide over balconies and faces turn as they should.
 */

const VERT = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
uniform mat4 uView;
out vec3 vPos;
flat out vec3 vNormal;
void main() {
  vPos = aPos;
  vNormal = aNormal;
  gl_Position = uView * vec4(aPos, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec3 vPos;
flat in vec3 vNormal;
uniform vec4 uLens;    // the render's camera: focal, centre x, horizon y (frame px), eye height
uniform vec4 uCrop;    // the picture's place in the frame: x, y, w, h
uniform sampler2D uNow;
uniform sampler2D uNext;
uniform float uMix;
uniform sampler2D uDepth; // how far the render's camera saw, for each point of the picture
uniform vec2 uRange;      // turns that back into metres
uniform vec4 uFloor;      // highlighted floor: bottom, top, strength; how far the rest is dimmed
uniform vec3 uGlow;
uniform bool uCard;
uniform float uAlpha;
out vec4 outColor;

// Four samples a pixel, turned: the balcony rails stay fine lines without shimmering.
vec4 fine(sampler2D t, vec2 uv, vec2 dx, vec2 dy) {
  vec2 a = dx * 0.125 + dy * 0.375, b = dx * 0.375 - dy * 0.125;
  dx *= 0.5; dy *= 0.5;
  return 0.25 * (textureGrad(t, uv + a, dx, dy) + textureGrad(t, uv - a, dx, dy) + textureGrad(t, uv + b, dx, dy) + textureGrad(t, uv - b, dx, dy));
}

void main() {
  vec2 seen = vec2(uLens.y + uLens.x * vPos.x / vPos.y, uLens.z - uLens.x * (vPos.z - uLens.w) / vPos.y);
  vec2 uv = (seen - uCrop.xy) / uCrop.zw;
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec4 c = fine(uNow, uv, dx, dy);
  if (uMix > 0.0) c = mix(c, fine(uNext, uv, dx, dy), uMix);

  if (!uCard) {
    c.a = 1.0;
    // What the render never saw (behind a pier, the top of a slab): the soft shade around it.
    float d = texture(uDepth, vec2(uv.x, 1.0 - uv.y)).r * 2.0 - 1.0;
    float stored = uRange.y / (d - uRange.x);
    float hidden = smoothstep(0.45, 0.95, vPos.y - stored);
    vec3 toEye = normalize(vec3(0.0, 0.0, uLens.w) - vPos);
    hidden = max(hidden, smoothstep(0.015, -0.015, dot(vNormal, toEye)));
    if (hidden > 0.0) {
      vec3 soft = textureLod(uNow, uv, 5.0).rgb;
      if (uMix > 0.0) soft = mix(soft, textureLod(uNext, uv, 5.0).rgb, uMix);
      c.rgb = mix(c.rgb, soft * 0.62, hidden);
    }

    // The highlighted floor: lifted and edged in brass, on every face it runs round.
    float w = max(fwidth(vPos.z), 1e-4);
    float on = smoothstep(-w, w, vPos.z - uFloor.x) * smoothstep(-w, w, uFloor.y - vPos.z);
    c.rgb *= mix(1.0, mix(0.34, 1.0, on), uFloor.w);
    float lum = dot(c.rgb, vec3(0.3, 0.59, 0.11));
    // Dark glass lifts more than pale stone, which would only burn out.
    c.rgb = mix(c.rgb, c.rgb * mix(1.7, 1.02, smoothstep(0.05, 0.45, lum)) + uGlow * 0.06, on * uFloor.z);
    if (abs(vNormal.z) < 0.5) {
      float e = min(abs(vPos.z - uFloor.x), abs(vPos.z - uFloor.y));
      float line = 1.0 - smoothstep(w * 0.6, w * 1.7, e);
      float halo = exp(-e / 0.42) * 0.16;
      c.rgb = mix(c.rgb, uGlow * 0.95, (line * 0.9 + halo * (1.0 - line)) * uFloor.z);
    }
  } else {
    c.rgb *= mix(1.0, 0.34, uFloor.w);
  }
  c.rgb = mix(c.rgb * 12.92, 1.055 * pow(max(c.rgb, 0.0031308), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c.rgb));
  float a = c.a * uAlpha;
  outColor = vec4(c.rgb * a, a);
}`;

const DEPTH_FRAG = `#version 300 es
precision mediump float;
void main() {}`;

function program(gl: WebGL2RenderingContext, vert: string, frag: string) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'shader');
  return p;
}

interface Part {
  tower: string;
  /** Texture name without the time: "tower-a", "tower-a-roof". */
  name: string;
  card: boolean;
  /** Plants at the foot step aside as the camera flies in. */
  near: boolean;
  crop: [number, number, number, number];
  vao: WebGLVertexArrayObject;
  count: number;
  depth: WebGLTexture;
}

export interface Look {
  /** Tower and floor to light up: bottom and top (m), and how strongly (0–1). */
  tower: string;
  band: [number, number, number];
  /** How far everything else is dimmed, 0–1. */
  dim: number;
  /** The plants at the foot, 0–1. */
  garden: number;
}

export interface TowerGL {
  /** Put a picture in place; `small` ones are replaced by full-size ones later. */
  upload: (name: string, time: TimeOfDay, image: ImageBitmap | HTMLImageElement) => void;
  resize: (w: number, h: number, dpr: number) => void;
  draw: (pose: Pose, from: TimeOfDay, to: TimeOfDay, mix: number, look: Look) => void;
  /** Largest picture side this device takes. */
  maxSize: number;
  dispose: () => void;
}

export function createTowerGL(canvas: HTMLCanvasElement, estate: Estate): TowerGL | null {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const main = program(gl, VERT, FRAG);
  const depthOnly = program(gl, VERT, DEPTH_FRAG);
  const U = Object.fromEntries(
    ['uView', 'uLens', 'uCrop', 'uNow', 'uNext', 'uMix', 'uDepth', 'uRange', 'uFloor', 'uGlow', 'uCard', 'uAlpha'].map((n) => [n, gl.getUniformLocation(main, n)]),
  );
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const { focal, cx, horizon, eye } = estate.camera;

  const mesh = (data: Float32Array, index: Uint32Array) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return vao;
  };

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  const parts: Part[] = [];
  for (const [id, t] of Object.entries(estate.towers)) {
    const m = buildMesh(estate, t);
    const vao = mesh(m.data, m.index);
    // How far the render's camera saw, once, from its own viewpoint.
    const [x0, y0, x1, y1] = t.crop;
    const scale = Math.min(3, 4000 / (y1 - y0));
    const w = Math.round((x1 - x0) * scale);
    const h = Math.round((y1 - y0) * scale);
    const depth = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, depth);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    gl.drawBuffers([gl.NONE]);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depthOnly);
    gl.uniformMatrix4fv(gl.getUniformLocation(depthOnly, 'uView'), false, viewProjection(estate, renderPose(estate, t.crop, scale), w, h));
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, m.solid, gl.UNSIGNED_INT, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    parts.push({ tower: id, name: id, card: false, near: false, crop: t.crop, vao, count: m.index.length, depth });
  }
  // Plants after the buildings, so their soft edges blend over them.
  for (const [id, t] of Object.entries(estate.towers)) {
    for (const [card, c] of Object.entries(t.cards)) {
      const data = new Float32Array(cardCorners(estate, t, c).flatMap((p) => [...p, 0, -1, 0]));
      const depth = parts.find((p) => p.name === id)!.depth;
      parts.push({ tower: id, name: `${id}-${card}`, card: true, near: card === 'grove', crop: c.crop, vao: mesh(data, new Uint32Array([0, 1, 2, 0, 2, 3])), count: 6, depth });
    }
  }

  const textures = new Map<string, WebGLTexture>();
  const range = [(420 + 20) / (420 - 20), (-2 * 420 * 20) / (420 - 20)];
  let W = 1;
  let H = 1;
  const view = new Float32Array(16);

  return {
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    upload(name, time, image) {
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      const key = `${name}-${time}`;
      const old = textures.get(key);
      textures.set(key, tex);
      if (old) gl.deleteTexture(old);
    },
    resize(w, h, dpr) {
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      W = w;
      H = h;
    },
    draw(pose, from, to, mix, look) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(main);
      gl.uniformMatrix4fv(U.uView, false, viewProjection(estate, pose, W, H, view));
      gl.uniform4f(U.uLens, focal, cx, horizon, eye);
      gl.uniform2f(U.uRange, range[0], range[1]);
      gl.uniform3f(U.uGlow, 1, 0.78, 0.44);
      gl.uniform1i(U.uNow, 0);
      gl.uniform1i(U.uNext, 1);
      gl.uniform1i(U.uDepth, 2);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const p of parts) {
        const now = textures.get(`${p.name}-${from}`) ?? textures.get(`${p.name}-${to}`);
        const next = textures.get(`${p.name}-${to}`) ?? now;
        const alpha = p.near ? look.garden : 1;
        if (!now || !next || alpha <= 0) continue;
        const lit = p.tower === look.tower;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, now);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, next);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, p.depth);
        gl.uniform4f(U.uCrop, p.crop[0], p.crop[1], p.crop[2] - p.crop[0], p.crop[3] - p.crop[1]);
        gl.uniform1f(U.uMix, now === next ? 0 : mix);
        gl.uniform1i(U.uCard, p.card ? 1 : 0);
        gl.uniform1f(U.uAlpha, alpha);
        gl.uniform4f(U.uFloor, lit ? look.band[0] : -99, lit ? look.band[1] : -99, lit ? look.band[2] : 0, look.dim);
        if (p.card) {
          gl.enable(gl.BLEND);
          gl.depthMask(false);
        } else {
          gl.disable(gl.BLEND);
          gl.depthMask(true);
        }
        gl.bindVertexArray(p.vao);
        gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_INT, 0);
      }
      gl.depthMask(true);
      gl.bindVertexArray(null);
    },
    dispose() {
      // Freeing a tower's picture can hold up the graphics card for several frames, and this runs
      // just as the next page fades in. So: a little later, and one at a time.
      const left = [...textures.values(), ...parts.flatMap((p) => (p.card ? [] : [p.depth]))];
      textures.clear();
      const next = () => {
        const t = left.shift();
        if (t) {
          gl.deleteTexture(t);
          setTimeout(next, 120);
          return;
        }
        for (const p of parts) gl.deleteVertexArray(p.vao);
        gl.deleteProgram(main);
        gl.deleteProgram(depthOnly);
      };
      setTimeout(next, 1600);
    },
  };
}
