import * as THREE from 'three';

/**
 * The sample flat's finishes, drawn on canvases so nothing is downloaded: light grey glossy
 * 600×1200 vitrified tiles, anti-skid tiles for wet areas, walnut veneer (plain and fluted),
 * cane weave, linen, jute, zellige, stone-look and terracotta-band tiles. Texture coordinates
 * are in feet everywhere, so each texture says how many feet it covers.
 */

/** Small seeded random, so the textures come out the same every time. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, seed = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, rng(seed));
  return c;
}

/** A colour texture covering `fw` × `fh` feet. */
function tex(c: HTMLCanvasElement, fw: number, fh: number, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / fw, 1 / fh);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const hex = (h: string, k = 1) => {
  const c = new THREE.Color(h);
  return `rgb(${Math.round(c.r * 255 * k)},${Math.round(c.g * 255 * k)},${Math.round(c.b * 255 * k)})`;
};

// ---------------------------------------------------------------- textures

/** One 2′ × 4′ glossy vitrified tile with soft veining (laid 4′ along x, 2′ along z). */
const floorTile = () =>
  canvas(
    1024,
    512,
    (g, r) => {
      g.fillStyle = '#d2d2cf';
      g.fillRect(0, 0, 1024, 512);
      for (let i = 0; i < 26; i++) {
        g.strokeStyle = `rgba(${r() < 0.5 ? '255,255,255' : '150,150,148'},${0.05 + r() * 0.08})`;
        g.lineWidth = 1 + r() * 4;
        g.beginPath();
        let x = r() * 1024;
        let y = r() * 512;
        g.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
          x += (r() - 0.3) * 220;
          y += (r() - 0.5) * 120;
          g.lineTo(x, y);
        }
        g.stroke();
      }
      g.fillStyle = '#b9b9b5';
      g.fillRect(0, 0, 1024, 2);
      g.fillRect(0, 0, 2, 512);
    },
    7,
  );

const antiSkid = () =>
  canvas(
    512,
    512,
    (g, r) => {
      g.fillStyle = '#bfc0bd';
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '80,80,80'},${r() * 0.12})`;
        g.fillRect(r() * 512, r() * 512, 1.5, 1.5);
      }
      g.fillStyle = '#a6a7a3';
      g.fillRect(0, 0, 512, 3);
      g.fillRect(0, 0, 3, 512);
    },
    3,
  );

/** Walnut veneer, grain running up the piece. */
const walnut = (base = '#5a3b26') =>
  canvas(
    512,
    1024,
    (g, r) => {
      g.fillStyle = base;
      g.fillRect(0, 0, 512, 1024);
      for (let i = 0; i < 160; i++) {
        const x0 = r() * 512;
        const dark = r() < 0.6;
        g.strokeStyle = dark ? `rgba(30,18,10,${0.08 + r() * 0.22})` : `rgba(160,110,70,${0.06 + r() * 0.14})`;
        g.lineWidth = 0.6 + r() * 3;
        g.beginPath();
        g.moveTo(x0, 0);
        const amp = 4 + r() * 14;
        const f = 0.004 + r() * 0.01;
        const ph = r() * 6;
        for (let y = 0; y <= 1024; y += 16) g.lineTo(x0 + Math.sin(y * f + ph) * amp, y);
        g.stroke();
      }
    },
    11,
  );

/** Fluted walnut: vertical reeds, eight to the foot. Returns colour and bump. */
function fluted() {
  const draw = (bump: boolean) => (g: CanvasRenderingContext2D) => {
    const w = 256;
    if (!bump) g.drawImage(walnut('#5e3e28'), 0, 0, 256, 512);
    for (let i = 0; i < 8; i++) {
      const x = (i * w) / 8;
      const grad = g.createLinearGradient(x, 0, x + w / 8, 0);
      if (bump) {
        grad.addColorStop(0, '#202020');
        grad.addColorStop(0.5, '#ffffff');
        grad.addColorStop(1, '#202020');
      } else {
        grad.addColorStop(0, 'rgba(20,10,4,.55)');
        grad.addColorStop(0.35, 'rgba(255,220,180,.08)');
        grad.addColorStop(0.65, 'rgba(255,220,180,.04)');
        grad.addColorStop(1, 'rgba(20,10,4,.55)');
      }
      g.fillStyle = grad;
      g.fillRect(x, 0, w / 8, 512);
    }
  };
  return {
    map: tex(canvas(256, 512, draw(false)), 1, 2),
    bump: tex(canvas(256, 512, draw(true)), 1, 2, false),
  };
}

/** Pierre Jeanneret style cane: an open octagonal weave. */
const cane = () =>
  canvas(256, 256, (g) => {
    g.fillStyle = '#c69d62';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(120,80,40,.55)';
    g.lineWidth = 3;
    for (let i = -256; i < 512; i += 32) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 256, 256);
      g.stroke();
      g.beginPath();
      g.moveTo(i + 256, 0);
      g.lineTo(i, 256);
      g.stroke();
    }
    g.fillStyle = 'rgba(60,40,22,.75)';
    for (let y = 16; y < 256; y += 32) for (let x = 16; x < 256; x += 32) g.fillRect(x - 5, y - 5, 10, 10);
  });

/** Fine woven noise to lay under a fabric colour. */
const weave = () =>
  canvas(
    256,
    256,
    (g, r) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 2) {
        g.fillStyle = `rgba(0,0,0,${0.02 + r() * 0.04})`;
        g.fillRect(0, y, 256, 1);
      }
      for (let x = 0; x < 256; x += 2) {
        g.fillStyle = `rgba(0,0,0,${0.02 + r() * 0.03})`;
        g.fillRect(x, 0, 1, 256);
      }
    },
    5,
  );

const jute = () =>
  canvas(256, 256, (g) => {
    g.fillStyle = '#b39a6b';
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16)
      for (let x = 0; x < 256; x += 16) {
        g.fillStyle = (x + y) % 32 ? 'rgba(90,70,40,.22)' : 'rgba(255,240,210,.14)';
        g.beginPath();
        g.ellipse(x + 8, y + 8, 7, 4, ((x / 16) % 2 ? 1 : -1) * 0.6, 0, Math.PI * 2);
        g.fill();
      }
  });

const stripes = (cols: string[], band: number) =>
  canvas(256, 256, (g) => {
    const n = Math.round(256 / band);
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[i % cols.length];
      g.fillRect(0, i * band, 256, band);
    }
    g.globalCompositeOperation = 'multiply';
    g.drawImage(weave(), 0, 0);
  });

/** A faded vintage pattern for bedroom 2's rug. */
const vintage = () =>
  canvas(
    512,
    512,
    (g, r) => {
      g.fillStyle = '#a2786a';
      g.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 512; y += 128)
        for (let x = 0; x < 512; x += 128) {
          g.fillStyle = 'rgba(48,62,98,.55)';
          g.beginPath();
          g.moveTo(x + 64, y + 8);
          g.lineTo(x + 120, y + 64);
          g.lineTo(x + 64, y + 120);
          g.lineTo(x + 8, y + 64);
          g.closePath();
          g.fill();
          g.fillStyle = 'rgba(232,210,170,.6)';
          g.beginPath();
          g.arc(x + 64, y + 64, 18, 0, Math.PI * 2);
          g.fill();
        }
      for (let i = 0; i < 3000; i++) {
        g.fillStyle = `rgba(240,225,200,${r() * 0.12})`;
        g.fillRect(r() * 512, r() * 512, 3, 3);
      }
    },
    9,
  );

/** Handmade zellige: small square tiles, each a slightly different shade. */
const zellige = (base: string) =>
  canvas(
    512,
    512,
    (g, r) => {
      g.fillStyle = '#f2efe8';
      g.fillRect(0, 0, 512, 512);
      const n = 6;
      const s = 512 / n;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          g.fillStyle = hex(base, 0.86 + r() * 0.24);
          g.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
          g.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.1})`;
          g.fillRect(x * s + 6, y * s + 6, s * 0.4, s * 0.3);
        }
    },
    13,
  );

const stoneTile = (base: string, seed: number) =>
  canvas(
    512,
    1024,
    (g, r) => {
      g.fillStyle = base;
      g.fillRect(0, 0, 512, 1024);
      for (let i = 0; i < 5000; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '120,100,80'},${r() * 0.06})`;
        g.fillRect(r() * 512, r() * 1024, 2 + r() * 5, 2 + r() * 5);
      }
      g.fillStyle = 'rgba(150,135,115,.6)';
      g.fillRect(0, 0, 512, 2);
      g.fillRect(0, 0, 2, 1024);
    },
    seed,
  );

/** The common toilet's walls: off-white tiles, a terracotta patterned band at mid height (covers 2′ × 9.5′). */
const bandTile = () =>
  canvas(256, 1216, (g) => {
    g.fillStyle = '#ece6dc';
    g.fillRect(0, 0, 256, 1216);
    g.fillStyle = 'rgba(160,150,135,.5)';
    for (let y = 0; y < 1216; y += 128) g.fillRect(0, y, 256, 2);
    g.fillRect(0, 0, 2, 1216);
    g.fillRect(128, 0, 2, 1216);
    // v runs up from the floor: the band sits 3.5′–4.5′ up, i.e. near the canvas bottom half.
    const top = 1216 - 4.5 * 128;
    g.fillStyle = '#b5603c';
    g.fillRect(0, top, 256, 128);
    g.fillStyle = '#ead7bf';
    for (let x = 0; x < 256; x += 64) {
      g.beginPath();
      g.moveTo(x + 32, top + 14);
      g.lineTo(x + 58, top + 64);
      g.lineTo(x + 32, top + 114);
      g.lineTo(x + 6, top + 64);
      g.closePath();
      g.fill();
      g.fillStyle = '#7d3a22';
      g.beginPath();
      g.arc(x + 32, top + 64, 10, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ead7bf';
    }
  });

const books = () =>
  canvas(
    512,
    256,
    (g, r) => {
      const cols = ['#7b2f2a', '#2f4a6b', '#c9b48a', '#3f5a43', '#d8cfc0', '#8a5a2b', '#1f2a36', '#b07a4f'];
      let x = 0;
      while (x < 512) {
        const w = 14 + r() * 26;
        g.fillStyle = cols[Math.floor(r() * cols.length)];
        const h = 180 + r() * 76;
        g.fillRect(x, 256 - h, w - 2, h);
        g.fillStyle = 'rgba(255,255,255,.25)';
        g.fillRect(x + 3, 256 - h + 20, w - 8, 3);
        x += w;
      }
    },
    21,
  );

/** Carved-wood artwork: a jali of lotus and lattice cut into walnut. */
const carved = () =>
  canvas(512, 512, (g) => {
    g.fillStyle = '#6a4630';
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(30,16,8,.7)';
    g.lineWidth = 6;
    for (let y = 0; y < 512; y += 128)
      for (let x = 0; x < 512; x += 128) {
        g.beginPath();
        g.arc(x + 64, y + 64, 44, 0, Math.PI * 2);
        g.stroke();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          g.beginPath();
          g.ellipse(x + 64 + Math.cos(a) * 24, y + 64 + Math.sin(a) * 24, 20, 8, a, 0, Math.PI * 2);
          g.stroke();
        }
      }
    g.strokeStyle = 'rgba(200,150,100,.25)';
    g.lineWidth = 2;
    for (let y = 0; y < 512; y += 128)
      for (let x = 0; x < 512; x += 128) {
        g.beginPath();
        g.arc(x + 62, y + 62, 44, 0, Math.PI * 2);
        g.stroke();
      }
  });

/** Family photos: warm sunlit scenes. */
const photo = () =>
  canvas(256, 256, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#e9c79a');
    grad.addColorStop(0.55, '#d79a6a');
    grad.addColorStop(0.56, '#6e7d55');
    grad.addColorStop(1, '#3e4a33');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(255,240,210,.8)';
    g.beginPath();
    g.arc(170, 90, 26, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(40,30,25,.75)';
    g.fillRect(70, 110, 22, 60);
    g.fillRect(100, 120, 18, 50);
  });

const patchwork = () =>
  canvas(256, 256, (g) => {
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        g.fillStyle = (x + y) % 2 ? '#2e3d61' : '#f1ece2';
        g.fillRect(x * 64, y * 64, 64, 64);
        g.strokeStyle = (x + y) % 2 ? 'rgba(241,236,226,.5)' : 'rgba(46,61,97,.5)';
        g.lineWidth = 3;
        g.strokeRect(x * 64 + 12, y * 64 + 12, 40, 40);
      }
  });

const cork = () =>
  canvas(
    256,
    256,
    (g, r) => {
      g.fillStyle = '#b8895a';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 3000; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '90,60,30' : '230,200,160'},${r() * 0.25})`;
        g.fillRect(r() * 256, r() * 256, 2, 2);
      }
    },
    17,
  );

/** Soft dark blob for contact shadows under furniture. */
const blob = () =>
  canvas(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,.42)');
    grad.addColorStop(0.6, 'rgba(0,0,0,.2)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
/** Darkening into a corner, for where walls meet the floor and ceiling. */
const edge = () =>
  canvas(8, 128, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, 'rgba(0,0,0,.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 8, 128);
  });

// ---------------------------------------------------------------- materials

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, ...o });
const glow = (color: string) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

function make() {
  const fl = fluted();
  const weaveT = () => tex(weave(), 1.5, 1.5);
  const fabric = (color: string, rough = 0.95) => std({ color, map: weaveT(), roughness: rough });
  const m = {
    paint: std({ color: '#f0ebe2', roughness: 0.93 }),
    ceiling: std({ color: '#f7f5f0', roughness: 0.96 }),
    skirt: std({ color: '#c4c4c0', roughness: 0.3 }),
    floor: std({
      map: tex(floorTile(), 4, 2),
      roughness: 0.14,
      metalness: 0.02,
      envMapIntensity: 1.1,
    }),
    antiSkid: std({ map: tex(antiSkid(), 2, 2), roughness: 0.78 }),
    walnut: std({ map: tex(walnut(), 2, 4), roughness: 0.48 }),
    walnutDark: std({ map: tex(walnut('#3e281a'), 2, 4), roughness: 0.55 }),
    fluted: std({
      map: fl.map,
      bumpMap: fl.bump,
      bumpScale: 1.6,
      roughness: 0.5,
    }),
    oak: std({ map: tex(walnut('#c9a676'), 2, 4), roughness: 0.55 }),
    cane: std({ map: tex(cane(), 0.6, 0.6), roughness: 0.75 }),
    linen: fabric('#dccdb4'),
    linenShade: std({
      color: '#f1e6d2',
      roughness: 0.9,
      emissive: '#ffcf8a',
      emissiveIntensity: 0.25,
    }),
    curtain: std({
      color: '#e1d3bb',
      map: weaveT(),
      roughness: 1,
      side: THREE.DoubleSide,
    }),
    blind: fabric('#a9a7a0'),
    bedding: fabric('#f3efe7'),
    upholstery: fabric('#d6c6aa'),
    olive: fabric('#6c7142'),
    indigo: fabric('#2e3c5f'),
    sage: fabric('#98a689'),
    mustard: fabric('#c49231'),
    rust: fabric('#a24f2c'),
    blue: fabric('#3c5888'),
    patchwork: std({ map: tex(patchwork(), 2, 2), roughness: 0.95 }),
    cushionWhite: fabric('#f1ede5'),
    jute: std({ map: tex(jute(), 1.5, 1.5), roughness: 1 }),
    rugVintage: std({ map: tex(vintage(), 4, 4), roughness: 1 }),
    rugNavy: std({
      map: tex(stripes(['#1e2a4a', '#e9e2d4', '#1e2a4a', '#2f3f66'], 32), 3, 3),
      roughness: 1,
    }),
    sageRib: std({
      color: '#93a385',
      bumpMap: fl.bump,
      bumpScale: 1,
      roughness: 0.6,
    }),
    brass: std({ color: '#c39a58', metalness: 1, roughness: 0.32 }),
    blackMetal: std({ color: '#1c1c1c', metalness: 0.5, roughness: 0.42 }),
    aluminium: std({ color: '#b7b9bb', metalness: 0.75, roughness: 0.35 }),
    steel: std({ color: '#c8cbce', metalness: 0.9, roughness: 0.28 }),
    steelDark: std({ color: '#8c9094', metalness: 0.9, roughness: 0.35 }),
    glass: std({
      color: '#dbe7ec',
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    }),
    frosted: std({
      color: '#f2f4f4',
      roughness: 0.5,
      transparent: true,
      opacity: 0.82,
    }),
    smokedGlass: std({
      color: '#3a332d',
      roughness: 0.08,
      metalness: 0.2,
      transparent: true,
      opacity: 0.72,
    }),
    mirror: std({
      color: '#e8ecee',
      metalness: 1,
      roughness: 0.03,
      envMapIntensity: 1.4,
    }),
    stoneWhite: std({ color: '#f1eee8', roughness: 0.32 }),
    quartz: std({ color: '#e6dbc8', roughness: 0.28 }),
    zelligeGreen: std({ map: tex(zellige('#4f7a5b'), 2, 2), roughness: 0.16 }),
    zelligeWhite: std({ map: tex(zellige('#f4f1ea'), 2, 2), roughness: 0.16 }),
    stoneBeige: std({
      map: tex(stoneTile('#ddd1bd', 4), 2, 4),
      roughness: 0.35,
    }),
    bandTile: std({ map: tex(bandTile(), 2, 9.5), roughness: 0.3 }),
    screen: std({ color: '#0d0e10', roughness: 0.12, metalness: 0.4 }),
    blackGlass: std({ color: '#121314', roughness: 0.1, metalness: 0.4 }),
    whiteAppliance: std({ color: '#f3f3f1', roughness: 0.45 }),
    ceramic: std({ color: '#fbfbf9', roughness: 0.12 }),
    cabinetWhite: std({ color: '#ddd3c2', roughness: 0.55 }),
    leaf: std({ color: '#3d6a33', roughness: 0.75, side: THREE.DoubleSide }),
    leafLight: std({
      color: '#5c8a3c',
      roughness: 0.75,
      side: THREE.DoubleSide,
    }),
    stem: std({ color: '#5a6e3a', roughness: 0.8 }),
    terracotta: std({ color: '#b2633e', roughness: 0.85 }),
    potWhite: std({ color: '#ebe6dd', roughness: 0.7 }),
    soil: std({ color: '#3a2c22', roughness: 1 }),
    books: std({ map: tex(books(), 2, 1), roughness: 0.8 }),
    carved: std({
      map: tex(carved(), 1.5, 1.5),
      bumpMap: tex(carved(), 1.5, 1.5, false),
      bumpScale: 2,
      roughness: 0.6,
    }),
    photo: std({ map: tex(photo(), 0.8, 0.8), roughness: 0.4 }),
    cork: std({ map: tex(cork(), 1, 1), roughness: 1 }),
    paper: std({ color: '#f6f3ec', roughness: 0.9 }),
    marigold: std({ color: '#ec8a16', roughness: 0.8 }),
    globe: std({ color: '#3f6d98', roughness: 0.5 }),
    towel: fabric('#efe9dd'),
    lamp: glow('#fff1d8'),
    bulb: glow('#ffd59a'),
    flame: glow('#ffb347'),
    led: glow('#ffdcae'),
    display: glow('#6fd6b0'),
    ao: new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(blob()),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    aoEdge: new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(edge()),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  };
  return m;
}

export type MatKey = keyof ReturnType<typeof make>;
let made: ReturnType<typeof make> | null = null;
/** Every material, made once. */
export const materials = () => (made ??= make());
/** Materials that light up after dark. */
export const GLOWS: MatKey[] = ['lamp', 'bulb', 'flame', 'led'];
/** Materials whose own texture coordinates must be kept (not set to feet). */
export const OWN_UV: MatKey[] = ['ao', 'aoEdge'];
