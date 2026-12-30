import { kingHeights, type Project } from '@re/shared';
import { alone, type Db } from './db';

export const PROJECT = kingHeights.id;

/** Moves the sample project of the code into an empty database: every tower, type and home. */
export async function seed(db: Db, p: Project = kingHeights) {
  const there = async (on: Db) => (await on.query('select 1 from projects where id = $1', [p.id])).length > 0;
  if (await there(db)) return;
  await db.tx(async (t) => {
    await alone(t);
    if (await there(t)) return;
    await t.query(
      `insert into projects (id, slug, name, tagline, city, wordmark, address, nearby, amenities, phone, whatsapp, rera_no, rera_authority, rera_url, demo)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13, $14, $15)`,
      [p.id, p.slug, p.name, p.tagline, p.city, p.branding.wordmark, p.location?.address ?? '', JSON.stringify(p.location?.nearby ?? []), JSON.stringify(p.amenities ?? []), p.contact.phone, p.contact.whatsapp, p.reraNo, p.reraAuthority ?? '', p.reraUrl ?? '', !!p.demo],
    );
    for (const [i, tower] of p.towers.entries()) await t.query('insert into towers (project_id, id, name, position) values ($1, $2, $3, $4)', [p.id, tower.id, tower.name, i]);
    for (const u of p.unitTypes) await t.query('insert into unit_types (project_id, id, name, beds, baths, carpet_area) values ($1, $2, $3, $4, $5, $6)', [p.id, u.id, u.name, u.beds, u.baths, u.carpetArea]);
    for (const u of p.units)
      await t.query('insert into units (project_id, id, tower_id, floor_number, slot_code, unit_type_id, status, price) values ($1, $2, $3, $4, $5, $6, $7, $8)', [p.id, u.id, u.towerId, u.floorNumber, u.slotCode, u.unitTypeId, u.status, u.price ?? 0]);
  });
}
