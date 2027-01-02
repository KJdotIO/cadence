import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Disc,
  Download,
  Ellipsis,
  EllipsisVertical,
  FastForward,
  Folder,
  GalleryVerticalEnd,
  GripVertical,
  Heart,
  House,
  type IconNode,
  Image,
  Laptop,
  LayoutGrid,
  Link,
  ListMusic,
  ListStart,
  Minus,
  Moon,
  Music,
  PanelLeft,
  Pause,
  Pencil,
  Play,
  Plus,
  Podcast,
  Radio,
  Repeat,
  Repeat1,
  Rewind,
  RotateCcw,
  RotateCw,
  Search,
  Settings2,
  Shuffle,
  TextAlignStart,
  Timer,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide';
import { For, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';

/** Lucide's drawings, so that their parts can be moved on their own. */
const icons = {
  back: ChevronLeft,
  bin: Trash2,
  check: Check,
  close: X,
  disc: Disc,
  down: ChevronDown,
  download: Download,
  edit: Pencil,
  explore: Compass,
  folder: Folder,
  forward: ChevronRight,
  four: LayoutGrid,
  grip: GripVertical,
  heart: Heart,
  heartFull: Heart,
  home: House,
  image: Image,
  library: GalleryVerticalEnd,
  link: Link,
  lyrics: TextAlignStart,
  mac: Laptop,
  minus: Minus,
  moon: Moon,
  more: Ellipsis,
  moreTall: EllipsisVertical,
  muted: VolumeX,
  next: FastForward,
  note: Music,
  pause: Pause,
  person: User,
  play: Play,
  playNext: ListStart,
  plus: Plus,
  podcasts: Podcast,
  previous: Rewind,
  queue: ListMusic,
  radio: Radio,
  repeat: Repeat,
  repeatOne: Repeat1,
  search: Search,
  settings: Settings2,
  shuffle: Shuffle,
  sidebar: PanelLeft,
  skipBack: RotateCcw,
  skipForward: RotateCw,
  sort: ArrowUpDown,
  timing: Timer,
  up: ChevronUp,
  volume: Volume2,
} satisfies Record<string, IconNode>;

export type IconName = keyof typeof icons;

const dots = new Set<IconName>(['grip', 'more', 'moreTall']);
const filled = new Set<IconName>([
  'heartFull',
  'next',
  'pause',
  'play',
  'previous',
]);
const solid = new Set<IconName>([...dots, ...filled]);

const defaultWeight = (name: IconName, size: number): number => {
  if (dots.has(name)) return 2;
  if (filled.has(name)) return 1.25;
  if (size <= 16) return 2;
  if (size >= 48) return 1.35;
  return 1.75;
};

export function Icon(props: {
  name: IconName;
  size?: number;
  weight?: number;
}): JSX.Element {
  const size = () => props.size ?? 20;
  const weight = () => props.weight ?? defaultWeight(props.name, size());
  return (
    <svg
      aria-hidden="true"
      fill={solid.has(props.name) ? 'currentColor' : 'none'}
      height={size()}
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width={weight()}
      viewBox="0 0 24 24"
      width={size()}
    >
      <For each={icons[props.name]}>
        {([tag, attributes]) => <Dynamic component={tag} {...attributes} />}
      </For>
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
