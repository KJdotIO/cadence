/** Invented covers, so that no real artwork is needed to look at the design. */
const svg = (inside: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 600 600">${inside}</svg>`,
  )}`;

export const covers = {
  dusk: svg(
    `<defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#1b2a5c"/><stop offset=".55" stop-color="#c4517a"/><stop offset="1" stop-color="#f7a65a"/></linearGradient></defs><rect width="600" height="600" fill="url(#a)"/><circle cx="300" cy="372" r="112" fill="#ffe2ae"/><path d="M0 402c90-44 170 30 290 6s190-52 310-8v200H0Z" fill="#2c1c4a"/><path d="M0 470c120-36 200 24 330 4s180-20 270 2v124H0Z" fill="#170f2e"/>`,
  ),
  garden: svg(
    `<rect width="600" height="600" fill="#dfe8d2"/><g fill="#2f6b4c"><path d="M120 600C90 420 150 300 260 210c10 150-20 280-70 390Z"/><path d="M340 600c-40-190 20-360 170-450 10 190-30 330-100 450Z"/></g><path d="M210 600c0-140 40-250 130-330 40 130 20 240-40 330Z" fill="#5fa36f"/><circle cx="452" cy="116" r="54" fill="#f0653a"/>`,
  ),
  static: svg(
    `<rect width="600" height="600" fill="#101012"/><g fill="none" stroke="#e9e9ec" stroke-width="7">${Array.from({ length: 21 }, (_, i) => `<path d="M60 ${110 + i * 19}q${70 + i * 3} ${(-60 * Math.sin(i / 2.1)).toFixed(0)} 160 0t160 0 160 0"/>`).join('')}</g>`,
  ),
  signal: svg(
    `<rect width="600" height="600" fill="#f3c21b"/><circle cx="300" cy="300" r="206" fill="#e6402a"/><circle cx="300" cy="300" r="128" fill="#f3c21b"/><circle cx="300" cy="300" r="54" fill="#171310"/><path d="M300 0v600" stroke="#171310" stroke-width="16"/>`,
  ),
  harbour: svg(
    `<rect width="600" height="600" fill="#0d3b52"/><g fill="#1f7a8c"><path d="M0 330 150 180l150 150 150-190 150 190v270H0Z"/></g><path d="M0 420 200 290l160 140 240-120v290H0Z" fill="#bfdbf7"/><circle cx="430" cy="110" r="38" fill="#e1e5f2"/>`,
  ),
  violet: svg(
    `<defs><radialGradient id="v" cx=".3" cy=".25" r="1"><stop stop-color="#c9a4ff"/><stop offset=".5" stop-color="#5a2fc2"/><stop offset="1" stop-color="#140a33"/></radialGradient></defs><rect width="600" height="600" fill="url(#v)"/><rect x="150" y="150" width="300" height="300" rx="150" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3"/><rect x="190" y="190" width="220" height="220" rx="110" fill="#fff" fill-opacity=".12"/>`,
  ),
};
