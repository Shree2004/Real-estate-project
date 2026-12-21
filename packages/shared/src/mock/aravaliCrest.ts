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

/**
 * The render with its floors calibrated, in frame px (1122 square; see apps/web/scripts/bake_hero.py).
 * One face per block of each tower, fitted to that block's own floor slabs. The central block
 * comes first and numbers the floors; the side blocks follow it. Tower B is moved so it is
 * centred where Tower A stands; the page pans across to where it is in the render.
 */
const FRAME = { width: 1122, height: 1122, assets: '/assets/hero' };
const elevations: Record<string, TowerElevation> = {
  'tower-a': {
    ...FRAME,
    outline: [
      [249.5, 1122], [249.5, 208], [259.5, 207], [275.5, 196], [291.5, 193], [343.5, 195], [351.5, 185], [363.5, 161],
      [375.5, 153], [383.5, 142], [503, 170], [507.5, 251], [546.5, 259], [546.5, 1122],
    ],
    faces: [
      { wing: 0, facing: 'right', bays: 0, levels: [42, 0], quad: [[381, 219.1], [505.5, 219.1], [505.5, 912.1], [381, 912.1]] },
      { wing: 0, facing: 'right', bays: 0, levels: [44, 0], quad: [[249.5, 211.6], [286, 211.6], [286, 919.1], [249.5, 919.1]], follows: true },
      { wing: 0, facing: 'right', bays: 0, levels: [44, 0], quad: [[286, 218.8], [381, 218.8], [381, 916.8], [286, 916.8]], follows: true },
      { wing: 0, facing: 'right', bays: 0, levels: [44, 0], quad: [[505.5, 263], [546.5, 263], [546.5, 912.6], [505.5, 912.6]], follows: true },
    ],
  },
  'tower-b': {
    ...FRAME,
    outline: [
      [278.5, 1122], [278.5, 437], [304.5, 417], [316.5, 419], [352.5, 395], [360.5, 386], [364.5, 365], [388.5, 362],
      [480, 385], [484.5, 441], [517, 446], [517, 1122],
    ],
    faces: [
      { wing: 0, facing: 'right', bays: 0, levels: [32, 0], quad: [[375, 410.1], [482, 410.1], [482, 905.3], [375, 905.3]] },
      { wing: 0, facing: 'right', bays: 0, levels: [33, 0], quad: [[278.5, 424.4], [375, 424.4], [375, 908.1], [278.5, 908.1]], follows: true },
      { wing: 0, facing: 'right', bays: 0, levels: [34, 0], quad: [[482, 448.4], [517, 448.4], [517, 905.8], [482, 905.8]], follows: true },
    ],
  },
};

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
  return { id: t.id, name: t.name, elevation: elevations[t.id], floors };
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
