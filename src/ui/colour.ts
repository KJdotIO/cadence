/**
 * The colours of an album cover. Averaging a cover gives grey, so this groups
 * its pixels by hue and picks groups that are both strong and common.
 */

export type Palette = {
  /** Three quiet colours for the room, in rough places on the cover. */
  wash: [string, string, string];
  /** A bright one for the progress bar, or null when the cover has none. */
  fill: string | null;
};

type Lab = { l: number; a: number; b: number };

const linear = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** sRGB to OKLab, https://bottosson.github.io/posts/oklab/ */
const toLab = (red: number, green: number, blue: number): Lab => {
  const r = linear(red);
  const g = linear(green);
  const b = linear(blue);
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z,
    a: 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z,
    b: 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z,
  };
};

const HUES = 18;
/** Below this, a colour is a grey. */
const GREY = 0.04;

type Tone = { l: number; c: number; h: number; share: number };

const strongest = (pixels: Lab[]): Tone => {
  const groups = Array.from({ length: HUES }, () => ({
    weight: 0,
    count: 0,
    l: 0,
    a: 0,
    b: 0,
  }));
  let light = 0;
  for (const { l, a, b } of pixels) {
    light += l;
    const chroma = Math.hypot(a, b);
    if (chroma < GREY || l < 0.12 || l > 0.97) continue;
    const hue = (Math.atan2(b, a) + Math.PI) / (2 * Math.PI);
    const group = groups[Math.min(HUES - 1, Math.floor(hue * HUES))];
    group.weight += chroma;
    group.count++;
    group.l += l * chroma;
    group.a += a * chroma;
    group.b += b * chroma;
  }
  const score = (i: number) =>
    groups[i].weight +
    0.5 *
      (groups[(i + 1) % HUES].weight + groups[(i + HUES - 1) % HUES].weight);
  let best = 0;
  for (let i = 1; i < HUES; i++) if (score(i) > score(best)) best = i;
  const { weight, count, l, a, b } = groups[best];
  const share = count / Math.max(1, pixels.length);
  // One bright speck on a grey cover is not its colour.
  if (share < 0.015) {
    return { l: light / Math.max(1, pixels.length), c: 0, h: 0, share: 0 };
  }
  return {
    l: l / weight,
    c: Math.hypot(a / weight, b / weight),
    h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
    share,
  };
};

const between = (low: number, value: number, high: number) =>
  Math.min(high, Math.max(low, value));

const css = (l: number, c: number, h: number) =>
  `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`;

const palette = (data: Uint8ClampedArray | number[], size: number): Palette => {
  const all: Lab[] = [];
  const places: [Lab[], Lab[], Lab[]] = [[], [], []];
  for (let i = 0; i < size * size; i++) {
    const pixel = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const x = i % size;
    const y = Math.floor(i / size);
    all.push(pixel);
    places[y > size * 0.58 ? 2 : x < size / 2 ? 0 : 1].push(pixel);
  }

  const main = strongest(all);
  const quiet = (tone: Tone) => {
    // A part with no colour of its own takes a little of the cover's.
    const { l, c, h: hue } = tone.c > 0 ? tone : { ...main, c: main.c * 0.5 };
    // Dark yellow is olive, which looks dirty. Amber is what people expect.
    const h = hue > 62 && hue < 118 ? 62 : hue;
    return css(between(0.2, l * 0.72, 0.36), Math.min(c * 0.85, 0.1), h);
  };
  return {
    wash: [
      quiet(strongest(places[0])),
      quiet(strongest(places[1])),
      quiet(strongest(places[2])),
    ],
    fill:
      main.c > 0
        ? css(between(0.76, main.l, 0.88), between(0.09, main.c, 0.17), main.h)
        : null,
  };
};

const SIZE = 48;
export const NEUTRAL: Palette = {
  wash: ['oklch(0.24 0 0)', 'oklch(0.2 0 0)', 'oklch(0.17 0 0)'],
  fill: null,
};
const seen = new Map<string, Promise<Palette>>();

const load = async (address: string) => {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = address;
  await image.decode();
  return image;
};

/** Reads an image's colours once, and never fails: no colours is an answer. */
export const readPalette = (address: string | undefined): Promise<Palette> => {
  if (!address) return Promise.resolve(NEUTRAL);
  const before = seen.get(address);
  if (before) return before;
  const reading = (async () => {
    const image = await load(address);
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    // The middle square, as the interface shows it.
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      SIZE,
      SIZE,
    );
    return palette(context.getImageData(0, 0, SIZE, SIZE).data, SIZE);
  })().catch(() => {
    seen.delete(address);
    return NEUTRAL;
  });
  if (seen.size > 200) seen.delete(seen.keys().next().value!);
  seen.set(address, reading);
  return reading;
};
