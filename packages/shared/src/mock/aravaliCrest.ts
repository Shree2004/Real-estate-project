import { LAYOUT_2BHK, LAYOUT_3BHK, LAYOUT_4BHK, LAYOUT_PENTHOUSE, PLATE_LAYOUT } from './layouts';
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
 * Two towers on the same calibrated photo. Tower A has 22 floors, Tower B 16; in each
 * the top two floors are penthouse floors (1 home per wing), the rest typical (4 homes).
 */
// Site plan in tower widths: the two towers stand side by side, B just a little behind A.
const TOWERS: { id: string; name: string; floors: number; seed: number; unitPrefix: string; site: [number, number] }[] = [
  { id: 'tower-a', name: 'Tower A', floors: 22, seed: 7, unitPrefix: '', site: [-0.2, 0.55] },
  { id: 'tower-b', name: 'Tower B', floors: 16, seed: 19, unitPrefix: 'B', site: [0.2, -0.6] },
];

/**
 * The hero photo with its floors calibrated: two linked towers, each seen on two faces.
 * Measured on the 5776 px original (see apps/web/src/dev/BakeHero.tsx).
 */
const elevation: TowerElevation = {
  width: 5776,
  height: 5776,
  assets: '/assets/hero',
  outline: [
    [1381, 5776],
    [1381, 1531],
    [1320, 1531],
    [1320, 1491],
    [2528, 843],
    [3202, 1055],
    [3202, 1085],
    [3108, 1090],
    [3108, 1222],
    [3115, 1222],
    [3350, 1103],
    [3932, 1337],
    [3932, 1370],
    [3872, 1372],
    [3872, 5776],
  ],
  faces: [
    { wing: 0, facing: 'left', bays: 7, levels: [21, 4], quad: [[1381, 1706], [2523, 1067], [2523, 4737], [1381, 4911]] },
    { wing: 0, facing: 'right', bays: 3, levels: [22, 4], quad: [[2523, 904], [3105, 1074], [3105, 4796], [2523, 4753]] },
    { wing: 1, facing: 'left', bays: 0, levels: [22, 6], quad: [[3112, 1311], [3350, 1180], [3350, 4413], [3112, 4461]] },
    { wing: 1, facing: 'right', bays: 4, levels: [22, 6], quad: [[3350, 1180], [3872, 1347], [3872, 4476], [3350, 4413]] },
  ],
  credit: {
    author: 'Galen Crout',
    source: 'Unsplash',
    url: 'https://unsplash.com/photos/white-concrete-building-near-green-trees-under-white-clouds-during-daytime-Ps3ydSOH_0M',
  },
};

const unitTypes = [
  { id: 'ut-2bhk', name: '2 BHK', beds: 2, baths: 2, carpetArea: 1180, layout: LAYOUT_2BHK },
  { id: 'ut-3bhk', name: '3 BHK', beds: 3, baths: 3, carpetArea: 1640, layout: LAYOUT_3BHK },
  { id: 'ut-4bhk', name: '4 BHK + Study', beds: 4, baths: 3, carpetArea: 2250, layout: LAYOUT_4BHK },
  { id: 'ut-ph', name: 'Penthouse', beds: 4, baths: 5, carpetArea: 3450, layout: LAYOUT_PENTHOUSE },
];

const typicalSlots: FloorSlot[] = [
  { code: 'A', wing: 0, unitTypeId: 'ut-3bhk', side: 'Park side', facing: 'North-West', place: { x: 0, y: 0 } },
  { code: 'B', wing: 0, unitTypeId: 'ut-2bhk', side: 'City side', facing: 'North-East', place: { x: 57.5, y: 0, mirrorX: true } },
  { code: 'C', wing: 1, unitTypeId: 'ut-4bhk', side: 'City side', facing: 'South-East', place: { x: 57.5, y: 30.625, mirrorX: true, mirrorY: true } },
  { code: 'D', wing: 1, unitTypeId: 'ut-3bhk', side: 'Garden side', facing: 'South-West', place: { x: 0, y: 33.75, mirrorY: true } },
];
const penthouseSlots: FloorSlot[] = [
  { code: 'P1', wing: 0, unitTypeId: 'ut-ph', side: 'Park side', facing: 'West', place: { x: 0, y: 0 } },
  { code: 'P2', wing: 1, unitTypeId: 'ut-ph', side: 'City side', facing: 'East', place: { x: 57.5, y: 0, mirrorX: true } },
];

const floorPlates: FloorPlate[] = [
  { id: 'fp-typical', name: 'Typical floor', slots: typicalSlots, layout: PLATE_LAYOUT },
  { id: 'fp-penthouse', name: 'Penthouse floor', slots: penthouseSlots, layout: PLATE_LAYOUT },
];
const units: Unit[] = [];

function buildTower(t: (typeof TOWERS)[number]) {
  const rand = mulberry32(t.seed);
  const floors: Floor[] = [];
  for (let n = 1; n <= t.floors; n++) {
    const plate = floorPlates[n > t.floors - 2 ? 1 : 0];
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
  return { id: t.id, name: t.name, elevation, floors, site: t.site };
}
const towers = TOWERS.map(buildTower);

export const aravaliCrest: Project = {
  id: 'proj-aravali-crest',
  slug: 'aravali-crest',
  name: 'Aravali Crest',
  tagline: 'Residences above the ridge',
  city: 'Gurugram',
  reraNo: 'DEMO-RERA-0000 (placeholder)',
  contact: { phone: '+91 00000 00000', whatsapp: '+91 00000 00000' },
  branding: { wordmark: 'Realtors Group', monogram: 'RG', accent: '#c4a374' },
  towers,
  // Camera stops on the circle round the site: west looking at Tower A, south looking at Tower B.
  views: [
    { id: 'west', angle: 180, towerId: 'tower-a' },
    { id: 'south', angle: 240, towerId: 'tower-b' },
  ],
  floorPlates,
  unitTypes,
  units,
};
