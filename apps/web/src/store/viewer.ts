import { create } from 'zustand';
import type { TimeOfDay } from '@re/shared';

interface ViewerState {
  /** Floor under the pointer (3D tower or floor rail). */
  hoveredFloor: number | null;
  /**
   * Floor the details panel shows: the last one hovered, kept after the pointer leaves the
   * building, until a click off the building (or a change of tower) clears it.
   */
  detailsFloor: number | null;
  timeOfDay: TimeOfDay;
  /** The one in the picture: another is on its way while they differ. */
  timeShown: TimeOfDay | null;
  /** Lower-quality rendering when the device struggles. */
  lowQuality: boolean;
  setHoveredFloor: (floor: number | null) => void;
  clearDetails: () => void;
  setTimeOfDay: (t: TimeOfDay) => void;
  setTimeShown: (t: TimeOfDay) => void;
  setLowQuality: (v: boolean) => void;
}

export const useViewer = create<ViewerState>((set) => ({
  hoveredFloor: null,
  detailsFloor: null,
  timeOfDay: 'sunset',
  timeShown: null,
  lowQuality: false,
  setHoveredFloor: (hoveredFloor) => set(hoveredFloor === null ? { hoveredFloor } : { hoveredFloor, detailsFloor: hoveredFloor }),
  clearDetails: () => set({ detailsFloor: null }),
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  setTimeShown: (timeShown) => set({ timeShown }),
  setLowQuality: (lowQuality) => set({ lowQuality }),
}));
