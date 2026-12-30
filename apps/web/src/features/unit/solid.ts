import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The home is some 650 small shapes. Drawn one by one they are too much for a modest phone, so all
 * that share a material are joined into one here; the pointer still meets each shape by itself.
 */

const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 28).translate(0, 0.5, 0);
const ball = new THREE.SphereGeometry(0.5, 20, 14).translate(0, 0.5, 0);
/** One foot across, standing on the ground. */
export const SHAPES = { box, cyl, ball };

export interface Part {
  shape: keyof typeof SHAPES;
  material: THREE.Material;
  /** For a material that takes its colour from the shape. */
  color?: string;
  at: THREE.Matrix4;
  casts?: boolean;
  /** Takes the shadows of others. */
  takes?: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
/** A place in the home: where, turned how far, and how large. */
export const place = (x: number, y: number, z: number, turn = 0, w = 1, h = 1, d = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, turn), new THREE.Vector3(w, h, d));

export interface Solid {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  casts: boolean;
  takes: boolean;
}

/** One mesh for all the parts that are drawn alike. */
export function join(parts: Part[]): Solid[] {
  const alike = new Map<string, Part[]>();
  for (const p of parts) {
    const key = `${p.material.uuid}${!!p.casts}${!!p.takes}`;
    alike.get(key)?.push(p) ?? alike.set(key, [p]);
  }
  return [...alike.values()].map((group) => {
    const { material, casts, takes } = group[0];
    const geometry = mergeGeometries(
      group.map((p) => {
        const g = SHAPES[p.shape].clone().applyMatrix4(p.at);
        g.deleteAttribute('uv');
        if (p.color) {
          const c = new THREE.Color(p.color);
          g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
        }
        return g;
      }),
    );
    return { geometry, material, casts: !!casts, takes: !!takes };
  });
}

const probe = new THREE.Mesh();
/** Where a ray first meets one of the parts, as if each were still a mesh of its own. */
export function meets(parts: Part[], ray: THREE.Raycaster): THREE.Intersection | null {
  const met: THREE.Intersection[] = [];
  for (const p of parts) {
    probe.geometry = SHAPES[p.shape];
    probe.matrixWorld.copy(p.at);
    probe.raycast(ray, met);
  }
  return met.reduce<THREE.Intersection | null>((a, b) => (a && a.distance <= b.distance ? a : b), null);
}
