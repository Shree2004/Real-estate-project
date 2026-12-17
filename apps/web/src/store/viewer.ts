import { create } from 'zustand';
import type { TimeOfDay } from '@re/shared';

interface ViewerState {
  /** Floor under the pointer (3D tower or floor rail). */
  hoveredFloor: number | null;
  timeOfDay: TimeOfDay;
  /** Lower-quality rendering when the device struggles. */
  lowQuality: boolean;
  setHoveredFloor: (floor: number | null) => void;
  setTimeOfDay: (t: TimeOfDay) => void;
  setLowQuality: (v: boolean) => void;
}

export const useViewer = create<ViewerState>((set) => ({
  hoveredFloor: null,
  timeOfDay: 'day',
  lowQuality: false,
  setHoveredFloor: (hoveredFloor) => set({ hoveredFloor }),
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  setLowQuality: (lowQuality) => set({ lowQuality }),
}));
