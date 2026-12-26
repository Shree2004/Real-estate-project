/**
 * Writes each home type's 3D build out for Blender: every room shell, opening and piece of
 * furniture as its own part (geometry in metres, Blender axes: x east, y north, z up), with
 * the rooms, openings, furniture, ceiling lights and the doorway view of each room.
 *
 *   npx jiti tools/render/export-home.ts
 *
 * Output: tools/render/cache/<type>.json, read by tools/render/scene.py.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liftOf, type Pt, type UnitLayout } from '../../packages/shared/src/layout';
import { LAYOUT_2BHK, LAYOUT_3BHK } from '../../packages/shared/src/mock/layouts';
import { buildHomeParts, CEIL, styleOf } from '../../apps/web/src/features/unit/interior/build';
import { doorViews, roomSlugs } from '../../apps/web/src/features/unit/walk';

const FT = 0.3048;
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'cache');
mkdirSync(out, { recursive: true });

/** Plan feet (x right, y down) to Blender metres (x east, y north). */
const P = ([x, y]: Pt) => [r(x * FT), r(-y * FT)];
const r = (v: number) => Math.round(v * 10000) / 10000;
/** Plan bearing (0 north, clockwise) to Blender's turn about z (counter-clockwise from north). */
const turn = (b: number) => r(-b);

function write(name: string, l: UnitLayout) {
  const { parts, fans, lights, leafIn } = buildHomeParts(l);
  const slugs = roomSlugs(l);
  const views = doorViews(l);
  const data = {
    name,
    ceiling: r(CEIL * FT),
    rooms: l.rooms.map((room, i) => ({
      name: room.name,
      slug: slugs[i],
      style: styleOf(room),
      outline: room.outline.map(P),
      lights: (lights[i] ?? []).map(P),
      view: { at: P(views[i].at), turn: turn(views[i].yaw), span: r(views[i].span), lat: r(views[i].lat), from: views[i].from, via: l.openings.indexOf(views[i].via) },
      // Door leaves standing open in this room, swung right back for its shot (as a
      // photographer would), so its doorways show through to the next rooms.
      leaves: [...new Set([l.openings.indexOf(views[i].via), ...Object.entries(leafIn).filter(([, s]) => s === i).map(([o]) => Number(o))])],
    })),
    outdoor: l.outdoor.map((room) => ({ name: room.name, outline: room.outline.map(P) })),
    openings: l.openings.map((o) => ({ kind: o.kind, a: P(o.a), b: P(o.b) })),
    items: (l.furniture ?? []).map((it, i) => {
      const [z, h] = liftOf(it);
      return { i, kind: it.kind, centre: P([it.x + it.w / 2, it.y + it.d / 2]), size: [r(it.w * FT), r(it.d * FT)], back: it.back, z: r(z * FT), h: r(h * FT) };
    }),
    fans: fans.map((f) => ({ at: P([f.x, f.z]), wood: f.wood })),
    parts: parts
      .filter((p) => p.key !== 'ao' && p.key !== 'aoEdge')
      .map((p) => {
        const g = p.geo.index ? p.geo : p.geo;
        const pos = g.attributes.position;
        const uv = g.attributes.uv;
        const v: number[] = [];
        const t: number[] = [];
        for (let i = 0; i < pos.count; i++) {
          v.push(r(pos.getX(i) * FT), r(-pos.getZ(i) * FT), r(pos.getY(i) * FT));
          t.push(uv ? r(uv.getX(i)) : 0, uv ? r(uv.getY(i)) : 0);
        }
        const idx = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
        return { tag: p.tag, mat: p.key, v, uv: t, f: idx };
      }),
  };
  const file = join(out, `${name}.json`);
  writeFileSync(file, JSON.stringify(data));
  console.log(`${file}: ${data.parts.length} parts, ${data.rooms.length} rooms`);
  for (const room of data.rooms) console.log(`  ${room.slug.padEnd(16)} from ${String(room.view.from).padStart(2)}  span ${Math.round((room.view.span * 180) / Math.PI)}°`);
}

write('3bhk', LAYOUT_3BHK);
write('2bhk', LAYOUT_2BHK);
