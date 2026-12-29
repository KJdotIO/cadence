/**
 * Monochrome record-sleeve drawings shared by the welcome wall and playlists
 * without a cover of their own. Flat shapes and crisp strokes, off-white on
 * near-black (with a few reversed), designed to read clearly from 32px up to
 * full wall scale.
 */

const SIZE = 240;
const INK = '#0e0e11';
const PAPER = '#ecebe6';
const MARK_GROUND = '#121212';
const MARK_INK = '#f0ede6';

const many = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i));
const round = (value: number) => Math.round(value * 10) / 10;

const draw = (ground: string, inside: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="100%" height="100%" fill="${ground}"/>${inside}</svg>`,
  )}`;

const strokes = (colour: string, inside: string, width = 2.2) =>
  `<g fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${inside}</g>`;

const BIG_C_PATH =
  'M66.27 114Q45.97 114 32.45 108.31Q18.94 102.62 12.22 91.48Q5.5 80.35 5.5 63.97Q5.5 40 21.06 27Q36.62 14 66.36 14Q82.96 14 95.59 18.98Q108.22 23.96 115.33 33.02Q122.44 42.08 122.44 54.37H94.55Q94.55 48.41 90.96 44.12Q87.36 39.83 80.93 37.52Q74.5 35.21 65.86 35.21Q55.84 35.21 48.91 38.6Q41.99 41.99 38.45 48.05Q34.91 54.11 34.91 62.14V65.65Q34.91 73.59 38.45 79.72Q41.99 85.85 48.83 89.32Q55.67 92.79 65.54 92.79Q74.83 92.79 81.49 90.59Q88.14 88.38 91.74 84.17Q95.34 79.96 95.34 74.07H122.5Q122.5 86 115.66 95.02Q108.81 104.04 96.21 109.02Q83.61 114 66.27 114Z';

/** Lines that swell in the middle, like a string that was plucked. */
const strings = () =>
  many(17, (i) => {
    const y = 36 + i * 10.5;
    const swell = 1 - Math.abs(i - 8) / 9;
    const points = many(49, (n) => {
      const x = 24 + n * 4;
      const wide = Math.sin((n / 48) * Math.PI) ** 2;
      const move = Math.sin((n / 48) * Math.PI * 4 + i * 0.42) * 15;
      return `${x} ${round(y + move * wide * (0.35 + swell))}`;
    });
    return `<path d="M${points.join('L')}"/>`;
  }).join('');

/** Halftone dots that grow toward one corner. */
const dots = () =>
  many(100, (i) => {
    const [x, y] = [i % 10, Math.floor(i / 10)];
    const size = 1.5 + ((x + 9 - y) / 18) ** 1.6 * 11;
    return `<circle cx="${x * 24 + 12}" cy="${y * 24 + 12}" r="${round(size)}"/>`;
  }).join('');

/** Solid crescent eclipsed by a dark disc inside two fine orbital rings. */
const eclipse = () =>
  `<g fill="none" stroke="${PAPER}" stroke-width="1.8" opacity="0.55"><circle cx="120" cy="120" r="88"/><circle cx="120" cy="120" r="108"/></g><circle cx="110" cy="120" r="56" fill="${PAPER}"/><circle cx="132" cy="112" r="52" fill="${INK}"/><circle cx="132" cy="112" r="52" fill="none" stroke="${PAPER}" stroke-width="2"/>`;

/** Six-by-six grid whose middle rows slip out of alignment, with two solid anchors. */
const grid = () => {
  const shifts = [0, 8, -10, 14, -6, 0];
  return many(36, (i) => {
    const c = i % 6;
    const r = Math.floor(i / 6);
    const x = 30 + c * 30 + shifts[r];
    const y = 30 + r * 30;
    if ((r === 1 && c === 4) || (r === 4 && c === 1)) {
      return `<rect x="${x}" y="${y}" width="22" height="22" fill="${INK}"/>`;
    }
    return `<rect x="${x}" y="${y}" width="22" height="22" fill="none" stroke="${INK}" stroke-width="2.2"/>`;
  }).join('');
};

/** Close-up of vinyl grooves bleeding off the bottom-left corner. */
const grooves = () => {
  const radii: number[] = [];
  let r = 52;
  for (let i = 0; i < 25; i++) {
    radii.push(r);
    r += i === 6 || i === 15 ? 16 : 9.5;
  }
  return radii
    .map((rad) => `<circle cx="-32" cy="272" r="${round(rad)}"/>`)
    .join('');
};

/** Circle sliced into six alternating solid and outlined strips, shifted like a tape splice. */
const cut = () => {
  const h = 168 / 6;
  const offsets = [-14, 10, -18, 16, -8, 12];
  return offsets
    .map((dx, i) => {
      const y0 = 36 + i * h;
      const id = `c${i}`;
      return `<clipPath id="${id}"><rect x="0" y="${round(y0 + 1.5)}" width="240" height="${round(h - 3)}"/></clipPath><circle cx="${120 + dx}" cy="120" r="78" fill="${i % 2 === 0 ? PAPER : 'none'}" stroke="${PAPER}" stroke-width="2.4" clip-path="url(#${id})"/>`;
    })
    .join('');
};

/** Staggered horizontal dashes like a player-piano roll. */
const roll = () => {
  const lanes = [
    [
      [26, 42],
      [96, 28],
      [154, 60],
    ],
    [
      [48, 66],
      [142, 46],
    ],
    [
      [26, 22],
      [74, 34],
      [130, 84],
    ],
    [
      [60, 52],
      [138, 24],
      [182, 32],
    ],
    [
      [26, 78],
      [126, 40],
      [186, 28],
    ],
    [
      [40, 32],
      [94, 72],
      [184, 30],
    ],
    [
      [26, 48],
      [104, 24],
      [148, 66],
    ],
    [
      [54, 86],
      [162, 52],
    ],
    [
      [26, 30],
      [76, 48],
      [146, 36],
      [198, 16],
    ],
    [
      [44, 62],
      [128, 86],
    ],
    [
      [26, 68],
      [118, 30],
      [168, 46],
    ],
    [
      [66, 42],
      [134, 58],
    ],
    [
      [26, 38],
      [88, 76],
      [184, 30],
    ],
  ];
  return lanes
    .map((dashes, i) => {
      const y = 34 + i * 14.3;
      return dashes
        .map(([x, w]) => `<path d="M${x} ${round(y)}H${x + w}"/>`)
        .join('');
    })
    .join('');
};

/** Folded ribbon of eleven parallel lines sweeping across and bleeding off edges. */
const ribbon = () =>
  many(11, (i) => {
    const off = (i - 5) * 9.5;
    const pts = many(65, (n) => {
      const u = n / 64;
      const x = -20 + u * 280;
      const wave = Math.sin(u * Math.PI * 2 - 0.5) * 48;
      const pinch = Math.cos(u * Math.PI * 2 - 0.5) * 0.45 + 0.85;
      return `${round(x)} ${round(120 + wave + off * pinch)}`;
    });
    return `<path d="M${pts.join('L')}"/>`;
  }).join('');

/** Concentric arcs broken and shifted radially across five sectors. */
const arcs = () => {
  const sectors: [number, number, number][] = [
    [-0.18, 0.78, 0],
    [0.86, 1.82, 10],
    [1.92, 2.88, -8],
    [2.98, 4.18, 6],
    [4.28, 5.98, -5],
  ];
  return many(7, (i) => {
    const base = 24 + i * 13.5;
    return sectors
      .map(([a0, a1, shift]) => {
        const r = Math.max(12, base + shift);
        const x0 = round(120 + Math.cos(a0) * r);
        const y0 = round(120 + Math.sin(a0) * r);
        const x1 = round(120 + Math.cos(a1) * r);
        const y1 = round(120 + Math.sin(a1) * r);
        return `<path d="M${x0} ${y0}A${round(r)} ${round(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1}"/>`;
      })
      .join('');
  }).join('');
};

/** Field of short even strokes turning smoothly across a wave. */
const field = () =>
  many(100, (i) => {
    const col = i % 10;
    const row = Math.floor(i / 10);
    const cx = 28 + col * 20.4;
    const cy = 28 + row * 20.4;
    const angle =
      Math.sin(col * 0.42 + row * 0.25) * 1.15 +
      Math.cos(row * 0.38 - col * 0.18) * 0.55;
    const dx = Math.cos(angle) * 6.2;
    const dy = Math.sin(angle) * 6.2;
    return `<path d="M${round(cx - dx)} ${round(cy - dy)}L${round(cx + dx)} ${round(cy + dy)}"/>`;
  }).join('');

/** Two diagonally offset half-discs: one solid, one hatched with fine lines. */
const split = () => {
  const hatch = many(17, (i) => `<path d="M24 ${32 + i * 11}H216"/>`).join('');
  return `<clipPath id="sd1"><polygon points="0,0 240,0 0,240"/></clipPath><clipPath id="sd2"><polygon points="240,0 240,240 0,240"/></clipPath><clipPath id="sd3"><circle cx="126" cy="126" r="76"/></clipPath><circle cx="114" cy="114" r="76" fill="${PAPER}" clip-path="url(#sd1)"/><g clip-path="url(#sd2)"><g clip-path="url(#sd3)" fill="none" stroke="${PAPER}" stroke-width="2.4">${hatch}</g><circle cx="126" cy="126" r="76" fill="none" stroke="${PAPER}" stroke-width="2.4"/></g>`;
};

/** Smooth acoustic pressure contours around an off-centre peak, bleeding off edge. */
const contours = () =>
  many(11, (i) => {
    const rx = 28 + i * 19;
    const ry = 20 + i * 15;
    const pts = many(97, (n) => {
      const a = (n / 96) * Math.PI * 2;
      const warp = 1 + 0.14 * Math.sin(2 * a + 0.7) + 0.08 * Math.cos(3 * a);
      return `${round(168 + Math.cos(a) * rx * warp)} ${round(76 + Math.sin(a) * ry * warp)}`;
    });
    return `<path d="M${pts.join('L')}Z"/>`;
  }).join('');

/** Fan of rays from a pivot below the edge, denser at centre like pendulum dwell. */
const fan = () =>
  many(17, (i) => {
    const u = (i / 16) * 2 - 1;
    const angle = -Math.PI / 2 + (u * 0.65 + u ** 3 * 0.35) * 0.88;
    const x1 = round(120 + Math.cos(angle) * 28);
    const y1 = round(252 + Math.sin(angle) * 28);
    const x2 = round(120 + Math.cos(angle) * 270);
    const y2 = round(252 + Math.sin(angle) * 270);
    return `<path d="M${x1} ${y1}L${x2} ${y2}"/>`;
  }).join('');

/** Six nested rotated frames around a single solid focal dot. */
const stack = () => {
  const frames = many(6, (i) => {
    const s = 172 - i * 24;
    const rot = i * 5.5 - 10;
    return `<rect x="${round(120 - s / 2)}" y="${round(120 - s / 2)}" width="${s}" height="${s}" transform="rotate(${round(rot)} 120 120)"/>`;
  }).join('');
  return `${strokes(PAPER, frames, 2.0)}<circle cx="120" cy="120" r="9" fill="${PAPER}"/>`;
};

/** The C from mark.tsx, monumental and cropped by the sleeve edges. */
const bigMark = () =>
  draw(
    MARK_GROUND,
    `<g transform="translate(18 -50) scale(2.65)"><path fill="${MARK_INK}" d="${BIG_C_PATH}"/></g>`,
  );

export interface Cover {
  name: string;
  address: string;
  /** True when reversed (near-black on off-white paper). */
  paper?: boolean;
}

const SLEEVE: Record<string, Cover> = {
  strings: {
    name: 'Strings',
    address: draw(INK, strokes(PAPER, strings(), 2.4)),
  },
  eclipse: { name: 'Eclipse', address: draw(INK, eclipse()) },
  cut: { name: 'Cut', address: draw(INK, cut()) },
  split: { name: 'Split', address: draw(INK, split()) },
  ribbon: { name: 'Ribbon', address: draw(INK, strokes(PAPER, ribbon(), 2.4)) },
  fan: { name: 'Fan', address: draw(INK, strokes(PAPER, fan(), 2.4)) },
  dots: {
    name: 'Dots',
    paper: true,
    address: draw(PAPER, `<g fill="${INK}">${dots()}</g>`),
  },
  grid: { name: 'Grid', paper: true, address: draw(PAPER, grid()) },
  grooves: {
    name: 'Grooves',
    address: draw(INK, strokes(PAPER, grooves(), 2.0)),
  },
  roll: {
    name: 'Roll',
    paper: true,
    address: draw(PAPER, strokes(INK, roll(), 2.4)),
  },
  contours: {
    name: 'Contours',
    address: draw(INK, strokes(PAPER, contours(), 2.0)),
  },
  stack: { name: 'Stack', address: draw(INK, stack()) },
  arcs: { name: 'Arcs', address: draw(INK, strokes(PAPER, arcs(), 2.2)) },
  field: { name: 'Field', address: draw(INK, strokes(PAPER, field(), 2.2)) },
  mark: { name: 'Cadence', address: bigMark() },
};

/** Eight drawings offered in the playlist picker and used as defaults by
 *  `coverFor`: chosen for distinct silhouettes at 28–40px, with two reversed. */
export const covers: Cover[] = [
  SLEEVE.strings,
  SLEEVE.eclipse,
  SLEEVE.cut,
  SLEEVE.split,
  SLEEVE.ribbon,
  SLEEVE.fan,
  SLEEVE.dots,
  SLEEVE.grid,
];

/** Three columns × five unique sleeves (15 total: all 14 drawings + the Big C)
 *  for the welcome wall. */
export const wallColumns: Cover[][] = [
  [SLEEVE.grooves, SLEEVE.mark, SLEEVE.ribbon, SLEEVE.eclipse, SLEEVE.roll],
  [SLEEVE.strings, SLEEVE.grid, SLEEVE.cut, SLEEVE.contours, SLEEVE.stack],
  [SLEEVE.arcs, SLEEVE.split, SLEEVE.field, SLEEVE.fan, SLEEVE.dots],
];

/** Always the same one for the same playlist. */
export const coverFor = (id: string): string => {
  let sum = 0;
  for (const one of id) sum = (sum * 31 + one.codePointAt(0)!) % 9973;
  return covers[sum % covers.length].address;
};
