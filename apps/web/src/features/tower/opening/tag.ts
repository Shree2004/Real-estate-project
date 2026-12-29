/**
 * The door tag's outline, in its own units: the handle's neck, which it hangs from, is at (0, 0);
 * the tag is 326 wide and reaches from 163 above the neck to 700 below it.
 */
export const TAG = { left: -163, right: 163, top: -163, bottom: 700, /** Where its picture has the full width, down to the bottom. */ shoulder: 285 };

/** Middle of the part of the tag that becomes the page. */
export const HEART: [number, number] = [0, (TAG.shoulder + TAG.bottom) / 2 - 60];

/** The handle's pictures: 764 units wide, 382 high, the neck at 22.5 % from the left, half way down. */
export const HANDLE = { w: 764, h: 382, x: -0.225 * 764, y: -191 };

/** The outline as an SVG path, enlarged by k and moved so that the neck is at (x, y). */
export function tagPath(k: number, x: number, y: number) {
  const p = (a: number, b: number) => `${(x + a * k).toFixed(2)} ${(y + b * k).toFixed(2)}`;
  const arc = (r: number, sweep: 0 | 1, a: number, b: number, large: 0 | 1 = 0) => `A${(r * k).toFixed(2)} ${(r * k).toFixed(2)} 0 ${large} ${sweep} ${p(a, b)}`;
  return [
    `M${p(-163, 20)}`,
    `L${p(-163, 0)}`,
    arc(163, 1, 163, 0),
    `L${p(163, 658)}`,
    arc(42, 1, 121, 700),
    `L${p(-121, 700)}`,
    arc(42, 1, -163, 658),
    `L${p(-163, 285)}`,
    // The shoulder: up and round to under the neck, then about it.
    `C${p(-163, 196)} ${p(-94, 121)} ${p(-4, 119)}`,
    `C${p(58, 117)} ${p(98, 74)} ${p(98, 14)}`,
    // Over the neck, and the hook's rounded end.
    arc(98, 0, -89, 41, 1),
    arc(38, 1, -163, 20),
    'Z',
  ].join('');
}
