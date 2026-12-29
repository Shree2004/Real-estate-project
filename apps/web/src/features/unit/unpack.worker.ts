/**
 * Fetches and unpacks a room's picture away from the page: upright and premultiplied, as WebGL
 * wants it, and cut into strips so that it can go to the graphics card a little at a time.
 */

export interface UnpackAsk {
  id: number;
  url: string;
  /** The widest picture the graphics card takes. */
  max: number;
}
export type UnpackAnswer = { id: number; width: number; height: number; strips: ImageBitmap[] } | { id: number; error: string };

const post = (m: UnpackAnswer, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
const asIs: ImageBitmapOptions = { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' };
/** Rows in a strip, at the full width: about 1.4 MB. */
const ROWS = 64;

self.onmessage = async ({ data: { id, url, max } }: MessageEvent<UnpackAsk>) => {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    let whole = await createImageBitmap(await res.blob(), { ...asIs, imageOrientation: 'flipY' });
    const over = Math.max(whole.width, whole.height) / max;
    if (over > 1) {
      const small = await createImageBitmap(whole, { ...asIs, resizeWidth: Math.floor(whole.width / over), resizeHeight: Math.floor(whole.height / over), resizeQuality: 'high' });
      whole.close();
      whole = small;
    }
    const { width, height } = whole;
    const cuts: Promise<ImageBitmap>[] = [];
    for (let y = 0; y < height; y += ROWS) cuts.push(createImageBitmap(whole, 0, y, width, Math.min(ROWS, height - y), asIs));
    const strips = await Promise.all(cuts);
    whole.close();
    post({ id, width, height, strips }, strips);
  } catch (e) {
    post({ id, error: String(e) });
  }
};
