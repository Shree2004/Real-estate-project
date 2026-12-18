import { shot, type Shot, type Stop } from './walk';

/**
 * What you see out of the windows, by how high up the home is. The sample
 * flat is photographed once; the view outside its glass is a separate 360°
 * photo for each band of floors (a drone hovering over the plot at that
 * height, or a shot from an under-construction floor), at each time of day.
 */

export interface ViewShot extends Shot {
  /** Where true north is, 0–1 across the photo, for photos shot on site. */
  north?: number;
  /** For stand-in photos with no north: the best part of the view, turned to face the home's main windows. */
  aim?: number;
  /**
   * How high above the ground the photo was taken, in metres. A photo from
   * lower than the floor is pushed down to that height (the ground below the
   * horizon is drawn further away); one shot at the floor's height is left as is.
   */
  height?: number;
  /**
   * An ordinary (not 360°) photo: how wide a view it spans, in degrees, its
   * height over its width, and where its horizon is, 0–1 down from the top.
   * It is wrapped around you, mirrored past its edges, and blurred below its
   * bottom, so it fills the window and the balcony.
   */
  flat?: { fov: number; aspect: number; horizon: number };
}

export interface Outlook {
  name: string;
  /** Highest floor this view is for. */
  upTo: number;
  shots: { day: ViewShot } & Partial<Record<Stop, ViewShot>>;
}

const flat = (path: string, w: number, h: number, fov: number, horizon: number): ViewShot => ({
  ...shot(`views/${path}`),
  aim: 0.5,
  flat: { fov, aspect: h / w, horizon },
});

/** Stand-ins (Pexels, free to use) until the site's own views are shot; see public/pano/CREDITS.txt. */
export const OUTLOOKS: Outlook[] = [
  { name: 'Pool and garden court', upTo: 6, shots: { day: flat('pool-court', 4096, 2774, 84, 0.56) } },
  { name: 'Green canopy', upTo: 13, shots: { day: flat('green-towers', 4096, 2616, 78, 0.4) } },
  { name: 'Aravalli and city skyline', upTo: Infinity, shots: { day: flat('gurugram-skyline', 4000, 3600, 80, 0.43) } },
];

/** Eye height above the ground on a floor, in metres (3.1 m floor to floor, over a podium). */
export const eyeHeight = (floor: number) => 4 + (floor - 1) * 3.1;

export const outlookFor = (floor: number): Outlook => OUTLOOKS.find((o) => floor <= o.upTo) ?? OUTLOOKS[OUTLOOKS.length - 1];
