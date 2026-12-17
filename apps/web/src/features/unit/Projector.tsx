import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/** Labels are plain HTML over the canvas; this keeps each one over its point in the scene. */
export interface Anchor {
  el: HTMLDivElement | null;
  pos: THREE.Vector3;
  /** Shown only while this side faces the camera (labels behind the model would sit on top of it). */
  normal?: THREE.Vector3;
}
export function Projector({ anchors }: { anchors: React.RefObject<Anchor[]> }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  const d = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    for (const a of anchors.current) {
      if (!a?.el) continue;
      const facing = !a.normal || d.copy(camera.position).sub(a.pos).setY(0).dot(a.normal) > 0;
      v.copy(a.pos).project(camera);
      a.el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
      a.el.style.visibility = v.z < 1 && facing ? 'visible' : 'hidden';
    }
  });
  return null;
}
