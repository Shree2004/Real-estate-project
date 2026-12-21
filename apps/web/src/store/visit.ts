import { create } from 'zustand';

interface VisitState {
  /** The Book a visit panel is open. */
  open: boolean;
  /** The home it was opened from, if any (a unit id). */
  unitId: string | null;
  show: (unitId?: string | null) => void;
  hide: () => void;
}

/** One Book a visit panel for the whole site: any page's button opens it, on the right. */
export const useVisit = create<VisitState>((set) => ({
  open: false,
  unitId: null,
  show: (unitId = null) => set({ open: true, unitId }),
  hide: () => set({ open: false }),
}));
