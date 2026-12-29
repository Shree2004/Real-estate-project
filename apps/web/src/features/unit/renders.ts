import * as THREE from 'three';
import type { UnpackAnswer, UnpackAsk } from './unpack.worker';

/**
 * The rooms' pictures, on the graphics card. A full picture is about 55 MB unpacked, and handing that over
 * in one go holds the page up for a tenth of a second or more. So a worker unpacks it into strips, and
 * they go up a few to a frame: at once for a room being walked into, in quiet moments for rooms next door.
 */

type Unpacked = Extract<UnpackAnswer, { strips: ImageBitmap[] }>;

interface Render {
  /** Someone is waiting for it (rather than fetched ahead of need). */
  urgent: boolean;
  dropped: boolean;
  ready: Promise<THREE.Texture>;
}

interface Upload extends Unpacked {
  of: Render;
  mips: boolean;
  tex: WebGLTexture | null;
  sent: number;
  done: (t: THREE.Texture) => void;
  fail: (e: Error) => void;
}

/** Set by the scene: the hand is on the picture, or the camera is moving, until this time. */
export const moving = { until: 0 };

/** Emptied pictures kept to be filled again: making room for a new one costs a frame or two. */
const SPARE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches ? 0 : 2;
/** How long an upload may hold up a frame, in ms: for a picture being waited for, and for one that isn't. */
const RUSH = 8;
const CALM = 2.5;

// ---------------------------------------------------------------- unpacking

let worker: Worker | null = null;
let asked = 0;
const asks = new Map<number, { ok: (u: Unpacked) => void; no: (e: Error) => void }>();

function unpack(url: string, max: number): Promise<Unpacked> {
  if (!worker) {
    worker = new Worker(new URL('./unpack.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<UnpackAnswer>) => {
      const a = asks.get(data.id);
      asks.delete(data.id);
      if ('error' in data) a?.no(new Error(data.error));
      else a?.ok(data);
    };
    worker.onerror = () => {
      for (const a of asks.values()) a.no(new Error('The picture could not be unpacked'));
      asks.clear();
      worker = null;
    };
  }
  const id = ++asked;
  return new Promise((ok, no) => {
    asks.set(id, { ok, no });
    worker!.postMessage({ id, url: new URL(url, location.href).href, max } satisfies UnpackAsk);
  });
}

// ---------------------------------------------------------------- one shelf of pictures per canvas

class Renders {
  private all = new Map<string, Render>();
  private queue: Upload[] = [];
  private running = false;
  private spare: { tex: WebGLTexture; size: string }[] = [];
  private sizes = new WeakMap<WebGLTexture, string>();

  constructor(private gl: THREE.WebGLRenderer) {}

  /**
   * A picture as a texture, drawn exactly as rendered (the shaders pass its colours straight out).
   * Transparent parts (the view through clear glass) are premultiplied, so they blend cleanly.
   */
  load(url: string, mips: boolean, ahead: boolean): Promise<THREE.Texture> {
    const known = this.all.get(url);
    if (known) {
      if (!ahead) known.urgent = true;
      return known.ready;
    }
    const r: Render = { urgent: !ahead, dropped: false, ready: null! };
    r.ready = unpack(url, this.gl.capabilities.maxTextureSize).then(
      (u) =>
        new Promise<THREE.Texture>((done, fail) => {
          this.queue.push({ ...u, of: r, mips, tex: null, sent: 0, done, fail });
          this.run();
        }),
    );
    this.all.set(url, r);
    r.ready.catch(() => this.all.get(url) === r && this.all.delete(url));
    return r.ready;
  }

  /** Lets go of pictures no longer near (each is up to 75 MB on the graphics card). */
  keepOnly(urls: Set<string>) {
    for (const [url, r] of this.all)
      if (!urls.has(url)) {
        this.all.delete(url);
        r.dropped = true;
        void r.ready.then((t) => this.free((t as THREE.ExternalTexture).sourceTexture as WebGLTexture, t)).catch(() => {});
      }
  }

  private free(tex: WebGLTexture | null, t?: THREE.Texture) {
    t?.dispose();
    if (!tex) return;
    const size = this.sizes.get(tex)!;
    // (Small ones are quick to make.)
    if (size.endsWith('mips')) this.spare.push({ tex, size });
    else this.gl.getContext().deleteTexture(tex);
    while (this.spare.length > SPARE) this.gl.getContext().deleteTexture(this.spare.shift()!.tex);
  }

  /** Room on the graphics card for a picture: one let go of, if there is one that size. */
  private room(u: Upload): WebGLTexture {
    const gl = this.gl.getContext() as WebGL2RenderingContext;
    const size = `${u.width}x${u.height}${u.mips ? ' mips' : ''}`;
    const i = this.spare.findIndex((s) => s.size === size);
    const tex = i < 0 ? gl.createTexture() : this.spare.splice(i, 1)[0].tex;
    this.gl.state.bindTexture(gl.TEXTURE_2D, tex as never);
    if (i >= 0) return tex;
    this.sizes.set(tex, size);
    const set = (k: number, v: number) => gl.texParameteri(gl.TEXTURE_2D, k, v);
    set(gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    set(gl.TEXTURE_MIN_FILTER, u.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    set(gl.TEXTURE_WRAP_S, u.mips ? gl.CLAMP_TO_EDGE : gl.REPEAT);
    set(gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, this.gl.capabilities.getMaxAnisotropy());
    gl.texStorage2D(gl.TEXTURE_2D, u.mips ? Math.floor(Math.log2(Math.max(u.width, u.height))) + 1 : 1, gl.RGBA8, u.width, u.height);
    return tex;
  }

  private run() {
    if (this.running) return;
    this.running = true;
    const step = () => {
      this.frame();
      if (this.queue.length) requestAnimationFrame(step);
      else this.running = false;
    };
    requestAnimationFrame(step);
  }

  /** One frame's worth: the picture being waited for first, else whichever came first. */
  private frame() {
    this.queue = this.queue.filter((u) => {
      // Fetched ahead, and no longer near.
      const off = u.of.dropped && !u.of.urgent;
      if (off) {
        for (const s of u.strips) s.close();
        this.free(u.tex);
        u.fail(new Error('No longer needed'));
      }
      return !off;
    });
    const u = this.queue.find((q) => q.of.urgent) ?? this.queue[0];
    if (!u) return;
    if (!u.of.urgent && performance.now() < moving.until) return;

    const gl = this.gl.getContext() as WebGL2RenderingContext;
    const start = performance.now();
    if (u.tex) this.gl.state.bindTexture(gl.TEXTURE_2D, u.tex as never);
    else u.tex = this.room(u);

    const budget = u.of.urgent ? RUSH : CALM;
    while (u.strips.length && performance.now() - start < budget) {
      const s = u.strips.shift()!;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, u.sent, gl.RGBA, gl.UNSIGNED_BYTE, s);
      u.sent += s.height;
      s.close();
    }
    if (u.strips.length) return;

    if (u.mips) gl.generateMipmap(gl.TEXTURE_2D);
    this.queue.splice(this.queue.indexOf(u), 1);
    u.done(new THREE.ExternalTexture(u.tex));
  }
}

/** By canvas: a texture belongs to the one it was made for, and goes when it goes. */
const shelves = new WeakMap<THREE.WebGLRenderer, Renders>();
function shelf(gl: THREE.WebGLRenderer) {
  let s = shelves.get(gl);
  if (!s) shelves.set(gl, (s = new Renders(gl)));
  return s;
}

export const loadRender = (url: string, gl: THREE.WebGLRenderer, mips = true, ahead = false) => shelf(gl).load(url, mips, ahead);
export const keepOnly = (urls: Set<string>, gl: THREE.WebGLRenderer) => shelf(gl).keepOnly(urls);
