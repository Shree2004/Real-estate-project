import { LAYOUT_2BHK, LAYOUT_3BHK, PLATE_LAYOUT, SLOT_02 } from './layouts';
import type { Floor, FloorPlate, FloorSlot, Project, TowerElevation, Unit, UnitStatus } from '../types';

/**
 * Demo project used until the backend exists (Step 6).
 * Fictional: name, RERA number and availability are sample data.
 */

// Small deterministic PRNG so availability is stable between reloads.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Two towers from the developer's render. Tower A has 42 floors, Tower B 32, every one the
 * typical floor from the builder's plan: two 3 BHKs over the core and a 2 BHK below it.
 * The crowns above the top floors are sky lounges, not homes.
 */
// Site plan in tower widths. B stands beside A, as far from the first camera as A is,
// so the first view shows both towers exactly as in the render.
const TOWERS: { id: string; name: string; floors: number; seed: number; unitPrefix: string }[] = [
  { id: 'tower-a', name: 'Tower A', floors: 42, seed: 7, unitPrefix: '' },
  { id: 'tower-b', name: 'Tower B', floors: 32, seed: 19, unitPrefix: 'B' },
];

/** Both towers stand in one scene, built in 3D by tools/render/tower.py. */
const elevation: TowerElevation = { assets: '/assets/hero' };

// Carpet areas as the builder's plan states them.
const unitTypes = [
  { id: 'ut-3bhk', name: '3 BHK', beds: 3, baths: 3, carpetArea: 1098, layout: LAYOUT_3BHK },
  { id: 'ut-2bhk', name: '2 BHK', beds: 2, baths: 2, carpetArea: 812, layout: LAYOUT_2BHK },
];

// Every floor is the typical floor: 01 and 03 (3 BHK) either side of the core, 02 (2 BHK) below the lift lobby.
const typicalSlots: FloorSlot[] = [
  { code: '01', wing: 0, unitTypeId: 'ut-3bhk', side: 'Ridge side', facing: 'West', place: { x: 0, y: 0 } },
  { code: '02', wing: 0, unitTypeId: 'ut-2bhk', side: 'Garden side', facing: 'South', place: { x: SLOT_02[0], y: SLOT_02[1] } },
  { code: '03', wing: 0, unitTypeId: 'ut-3bhk', side: 'City side', facing: 'East', place: { x: LAYOUT_3BHK.size[0] + 30, y: 0, mirrorX: true } },
];

const floorPlates: FloorPlate[] = [{ id: 'fp-typical', name: 'Typical floor', slots: typicalSlots, layout: PLATE_LAYOUT }];
const units: Unit[] = [];

function buildTower(t: (typeof TOWERS)[number]) {
  const rand = mulberry32(t.seed);
  const floors: Floor[] = [];
  for (let n = 1; n <= t.floors; n++) {
    const plate = floorPlates[0];
    floors.push({ number: n, floorPlateId: plate.id });
    for (const slot of plate.slots) {
      const type = unitTypes.find((u) => u.id === slot.unitTypeId)!;
      // Higher floors sell faster in this sample data.
      const r = rand();
      const soldChance = 0.22 + n * 0.012;
      const status: UnitStatus = r < soldChance ? 'sold' : r < soldChance + 0.08 ? 'hold' : 'available';
      const ratePerSqft = 11800 + n * 140; // floor-rise
      units.push({
        id: `${t.unitPrefix}${n}${slot.code}`,
        towerId: t.id,
        floorNumber: n,
        slotCode: slot.code,
        unitTypeId: type.id,
        status,
        price: Math.round((type.carpetArea * ratePerSqft) / 10000) * 10000,
      });
    }
  }
  return { id: t.id, name: t.name, elevation, floors };
}
const towers = TOWERS.map(buildTower);

export const aravaliCrest: Project = {
  id: 'proj-aravali-crest',
  slug: 'aravali-crest',
  name: 'Aravali Crest',
  tagline: 'Residences above the ridge',
  city: 'Gurugram',
  reraNo: 'DEMO-RERA-0000 (placeholder)',
  reraAuthority: 'Haryana Real Estate Regulatory Authority, Gurugram',
  reraUrl: 'https://haryanarera.gov.in',
  demo: true,
  contact: { phone: '+91 00000 00000', whatsapp: '+91 00000 00000' },
  // Sample: a fictional site on the Golf Course Extension, with typical drive times.
  location: {
    address: 'Sector 65, Golf Course Extension Road, Gurugram',
    nearby: [
      { name: 'Golf Course Extension Road', kind: 'Road', minutes: 2 },
      { name: 'Sector 55–56 Rapid Metro', kind: 'Metro', minutes: 10 },
      { name: 'Cyber City', kind: 'Offices', minutes: 22 },
      { name: 'Artemis Hospital', kind: 'Hospital', minutes: 12 },
      { name: 'Pathways School', kind: 'School', minutes: 15 },
      { name: 'Ambience Mall', kind: 'Shopping', minutes: 25 },
      { name: 'IGI Airport T3', kind: 'Airport', minutes: 40 },
    ],
  },
  amenities: [
    { group: 'Clubhouse', items: ['Banquet hall', 'Indoor games', 'Library and co-working', 'Café'] },
    { group: 'Wellness', items: ['Temperature-controlled pool', 'Gym', 'Yoga deck', 'Spa'] },
    { group: 'Outdoors', items: ['Central park', 'Jogging track', 'Kids’ play area', 'Tennis court'] },
    { group: 'Everyday', items: ['24×7 security', 'Power backup', 'EV charging', 'Visitor parking'] },
  ],
  branding: { wordmark: 'Realtors Group', monogram: 'RG', accent: '#c4a374' },
  towers,
  // Camera stops: looking at Tower A, then turned a little to the right to Tower B.
  views: [
    { id: 'tower-a', towerId: 'tower-a' },
    { id: 'tower-b', towerId: 'tower-b' },
  ],
  floorPlates,
  unitTypes,
  units,
};
