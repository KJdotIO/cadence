import { For, type JSX } from 'solid-js';

/** One 24px grid. `solid` shapes get a same-colour outline to round corners. */
const icons = {
  mac: {
    d: [
      'M6.5 5.5h11A1.5 1.5 0 0 1 19 7v8.5H5V7a1.5 1.5 0 0 1 1.5-1.5Z',
      'M2.8 18.5h18.4',
    ],
  },
  moon: { d: ['M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1Z'] },
  download: {
    d: [
      'M12 4.2v10.3',
      'm7.8 10.6 4.2 4.2 4.2-4.2',
      'M4.8 16v1.7a2 2 0 0 0 2 2h10.4a2 2 0 0 0 2-2V16',
    ],
  },
  folder: {
    d: [
      'M5.5 5.5h4l2 2.5h7a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17V7a1.5 1.5 0 0 1 1.5-1.5Z',
    ],
  },
  play: { solid: true, d: ['M7.4 5.6 18 12 7.4 18.4Z'] },
  pause: { solid: true, d: ['M7.6 6h1.8v12H7.6z', 'M14.6 6h1.8v12h-1.8z'] },
  next: {
    solid: true,
    d: ['M4 7.2 11.4 12 4 16.8Z', 'M12.8 7.2 20.2 12l-7.4 4.8Z'],
  },
  previous: {
    solid: true,
    d: ['M20 7.2 12.6 12l7.4 4.8Z', 'M11.2 7.2 3.8 12l7.4 4.8Z'],
  },
  heartFull: {
    solid: true,
    d: [
      'M12 19.4C7.2 15.9 4 13 4 9.5 4 7 5.9 5.2 8.2 5.2c1.5 0 2.9.8 3.8 2.1.9-1.3 2.3-2.1 3.8-2.1C18.1 5.2 20 7 20 9.5c0 3.5-3.2 6.4-8 9.9Z',
    ],
  },
  heart: {
    d: [
      'M12 19.8C7 16.2 3.6 13.2 3.6 9.5 3.6 6.8 5.7 4.8 8.2 4.8c1.5 0 2.9.8 3.8 2 .9-1.2 2.3-2 3.8-2 2.5 0 4.6 2 4.6 4.7 0 3.7-3.4 6.7-8.4 10.3Z',
    ],
  },
  shuffle: {
    d: [
      'M3 17.5h2.2c1.4 0 2.6-.7 3.4-1.8l4.8-7.4c.8-1.1 2-1.8 3.4-1.8H21',
      'm18.2 3.7 2.8 2.8-2.8 2.8',
      'M3 6.5h2.2c1.4 0 2.6.7 3.4 1.8l.5.8',
      'm12.9 14.9.5.8c.8 1.1 2 1.8 3.4 1.8H21',
      'm18.2 14.7 2.8 2.8-2.8 2.8',
    ],
  },
  repeat: {
    d: [
      'm17 3 3 3-3 3',
      'M4 11.5V10a4 4 0 0 1 4-4h12',
      'm7 21-3-3 3-3',
      'M20 12.5V14a4 4 0 0 1-4 4H4',
    ],
  },
  repeatOne: {
    d: [
      'm17 3 3 3-3 3',
      'M4 11.5V10a4 4 0 0 1 4-4h12',
      'm7 21-3-3 3-3',
      'M20 12.5V14a4 4 0 0 1-4 4H4',
      'm11 10.7 1.3-.9v4.4',
    ],
  },
  lyrics: {
    d: ['M4 6.5h16', 'M4 12h10', 'M4 17.5h13'],
  },
  queue: {
    d: ['M4 6.5h16', 'M4 12h16', 'M4 17.5h8', 'm16 15.5 4 2.5-4 2.5Z'],
  },
  playNext: {
    d: ['M4 6.5h8', 'M4 12h16', 'M4 17.5h16', 'm16 4 4 2.5-4 2.5Z'],
  },
  radio: {
    d: [
      'M12 12h.01',
      'M8.8 8.8a4.5 4.5 0 0 0 0 6.4',
      'M15.2 8.8a4.5 4.5 0 0 1 0 6.4',
      'M6 6a8.5 8.5 0 0 0 0 12',
      'M18 6a8.5 8.5 0 0 1 0 12',
    ],
  },
  person: {
    d: [
      'M12 11.6a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2Z',
      'M5 19.5c.7-3.1 3.5-4.8 7-4.8s6.3 1.7 7 4.8',
    ],
  },
  disc: {
    d: [
      'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z',
      'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
    ],
  },
  link: {
    d: [
      'M10.2 13.8a3.8 3.8 0 0 0 5.4 0l3-3a3.8 3.8 0 0 0-5.4-5.4l-.9.9',
      'M13.8 10.2a3.8 3.8 0 0 0-5.4 0l-3 3a3.8 3.8 0 0 0 5.4 5.4l.9-.9',
    ],
  },
  volume: {
    d: [
      'M4 9.5v5h3.2L12 18.5v-13L7.2 9.5Z',
      'M15.3 9.2a4.2 4.2 0 0 1 0 5.6',
      'M17.9 6.7a7.7 7.7 0 0 1 0 10.6',
    ],
  },
  muted: {
    d: [
      'M4 9.5v5h3.2L12 18.5v-13L7.2 9.5Z',
      'm15.5 9.7 4.6 4.6',
      'm20.1 9.7-4.6 4.6',
    ],
  },
  back: { d: ['m14.5 6-6 6 6 6'] },
  forward: { d: ['m9.5 6 6 6-6 6'] },
  down: { d: ['m6 9.5 6 6 6-6'] },
  up: { d: ['m6 14.5 6-6 6 6'] },
  check: { d: ['m5.5 12.5 4.2 4.2 8.8-9.4'] },
  plus: { d: ['M12 6v12', 'M6 12h12'] },
  minus: { d: ['M6 12h12'] },
  home: {
    d: [
      'M4 10.6 10.7 4.9a2 2 0 0 1 2.6 0L20 10.6',
      'M6 9.6v8.2a1.7 1.7 0 0 0 1.7 1.7h8.6a1.7 1.7 0 0 0 1.7-1.7V9.6',
      'M9.8 19.5v-4a1 1 0 0 1 1-1h2.4a1 1 0 0 1 1 1v4',
    ],
  },
  podcasts: {
    d: [
      'M12 11.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z',
      'M12 14.8c.9 0 1.6.6 1.5 1.5l-.35 3.2a1.16 1.16 0 0 1-2.3 0l-.35-3.2c-.1-.9.6-1.5 1.5-1.5Z',
      'M8.5 13.5a4.9 4.9 0 1 1 7 0',
      'M6 16a8.5 8.5 0 1 1 12 0',
    ],
  },
  explore: {
    d: [
      'M12 20.2a8.2 8.2 0 1 0 0-16.4 8.2 8.2 0 0 0 0 16.4Z',
      'm15.5 8.5-2 5-5 2 2-5Z',
    ],
  },
  library: {
    d: [
      'M8 4.5h8',
      'M6 8h12',
      'M6.5 11.5h11a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-4.5a2 2 0 0 1 2-2Z',
    ],
  },
  close: { d: ['m7 7 10 10', 'M17 7 7 17'] },
  search: {
    d: [
      'M10.8 17a6.2 6.2 0 1 0 0-12.4 6.2 6.2 0 0 0 0 12.4Z',
      'm15.4 15.4 4 4',
    ],
  },
  settings: {
    d: [
      'M3.5 8h9',
      'M18 8h2.5',
      'M15.2 10.7a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4Z',
      'M3.5 16H6',
      'M11.5 16h9',
      'M8.8 18.7a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4Z',
    ],
  },
  sidebar: {
    d: [
      'M6 5h12a2.5 2.5 0 0 1 2.5 2.5v9A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5v-9A2.5 2.5 0 0 1 6 5Z',
      'M9.5 5v14',
    ],
  },
  edit: {
    d: [
      'M5 19l.8-3.6L15.9 5.3a1.9 1.9 0 0 1 2.7 2.7L8.6 18.2Z',
      'm14.2 7 2.7 2.7',
    ],
  },
  image: {
    d: [
      'M6 4.5h12A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5Z',
      'm5 16.5 4.2-4.2 3 3 2.3-2.3 4.5 4.5',
      'M14.8 8.8h.01',
    ],
  },
  bin: {
    d: [
      'M5 7.5h14',
      'M9.5 7.5V5.7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.8',
      'm6.8 7.5.7 10.3a1.6 1.6 0 0 0 1.6 1.5h5.8a1.6 1.6 0 0 0 1.6-1.5l.7-10.3',
    ],
  },
  sort: {
    d: [
      'M8 5v14',
      'm4.8 8.2L8 5l3.2 3.2',
      'M16 19V5',
      'm12.8 15.8L16 19l3.2-3.2',
    ],
  },
  four: {
    d: [
      'M4.5 4.5h5.7v5.7H4.5z',
      'M13.8 4.5h5.7v5.7h-5.7z',
      'M4.5 13.8h5.7v5.7H4.5z',
      'M13.8 13.8h5.7v5.7h-5.7z',
    ],
  },
  note: {
    d: [
      'M9 17.5V6l10-2v11.5',
      'M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
      'M19 15.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
    ],
  },
  /** Something to hold and move. */
  grip: {
    solid: true,
    d: [
      'M9.5 6h.01',
      'M14.5 6h.01',
      'M9.5 12h.01',
      'M14.5 12h.01',
      'M9.5 18h.01',
      'M14.5 18h.01',
    ],
  },
  more: { solid: true, d: ['M6 12h.01', 'M12 12h.01', 'M18 12h.01'] },
  moreTall: { solid: true, d: ['M12 6h.01', 'M12 12h.01', 'M12 18h.01'] },
} satisfies Record<string, { solid?: boolean; d: string[] }>;

export type IconName = keyof typeof icons;

export function Icon(props: { name: IconName; size?: number }): JSX.Element {
  const icon = () => icons[props.name] as { solid?: boolean; d: string[] };
  const weight = () =>
    props.name === 'grip' || props.name.startsWith('more')
      ? 2.6
      : icon().solid
        ? 2
        : 1.7;
  return (
    <svg
      aria-hidden="true"
      fill={icon().solid ? 'currentColor' : 'none'}
      height={props.size ?? 20}
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width={weight()}
      viewBox="0 0 24 24"
      width={props.size ?? 20}
    >
      <For each={icon().d}>{(d) => <path d={d} />}</For>
    </svg>
  );
}

/** Changes from one icon to another in place. */
export function Swap(props: {
  first: IconName;
  second: IconName;
  showSecond: boolean;
  size?: number;
}): JSX.Element {
  return (
    <span class="swap">
      <span data-off={props.showSecond ? '' : undefined}>
        <Icon name={props.first} size={props.size} />
      </span>
      <span data-off={props.showSecond ? undefined : ''}>
        <Icon name={props.second} size={props.size} />
      </span>
    </span>
  );
}
