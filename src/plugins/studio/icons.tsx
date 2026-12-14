import type { JSX } from 'solid-js';

type IconProps = {
  size?: number;
  filled?: boolean;
};

function Svg(props: IconProps & { children: JSX.Element }): JSX.Element {
  const size = () => props.size ?? 20;
  const filled = () => props.filled === true;

  return (
    <svg
      aria-hidden="true"
      fill={filled() ? 'currentColor' : 'none'}
      height={size()}
      stroke={filled() ? 'none' : 'currentColor'}
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="1.8"
      viewBox="0 0 24 24"
      width={size()}
      xmlns="http://www.w3.org/2000/svg"
    >
      {props.children}
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  );
}

export function PlayIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props} filled>
      <path
        d="M8 5.4v13.2a.9.9 0 0 0 1.37.77l10.15-6.6a.9.9 0 0 0 0-1.54L9.37 4.63A.9.9 0 0 0 8 5.4Z"
        transform="translate(0.9 0)"
      />
    </Svg>
  );
}

export function PauseIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props} filled>
      <rect height="15" rx="1.1" width="4.4" x="6" y="4.5" />
      <rect height="15" rx="1.1" width="4.4" x="13.6" y="4.5" />
    </Svg>
  );
}

export function PreviousIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props} filled>
      <path d="M5.5 6.2a.9.9 0 0 1 .9-.9h.3a.9.9 0 0 1 .9.9v11.6a.9.9 0 0 1-.9.9h-.3a.9.9 0 0 1-.9-.9V6.2Z" />
      <path d="M18.4 5.5a.8.8 0 0 1 1.24.67v11.66a.8.8 0 0 1-1.24.67L9.3 12.7a.82.82 0 0 1 0-1.38L18.4 5.5Z" />
    </Svg>
  );
}

export function NextIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props} filled>
      <path d="M17.3 6.2a.9.9 0 0 1 .9-.9h.3a.9.9 0 0 1 .9.9v11.6a.9.9 0 0 1-.9.9h-.3a.9.9 0 0 1-.9-.9V6.2Z" />
      <path d="M5.6 5.5a.8.8 0 0 0-1.24.67v11.66a.8.8 0 0 0 1.24.67l9.1-5.78a.82.82 0 0 0 0-1.38L5.6 5.5Z" />
    </Svg>
  );
}

export function ShuffleIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.8-1.1 2-1.7 3.3-1.7H22" />
      <path d="m18 2 4 4-4 4" />
      <path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" />
      <path d="M22 18h-5.9c-1.3 0-2.5-.6-3.3-1.7l-.5-.8" />
      <path d="m18 14 4 4-4 4" />
    </Svg>
  );
}

export function RepeatIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
    </Svg>
  );
}

export function RepeatOneIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
      <path d="M11 10h1v4" />
    </Svg>
  );
}

export function VolumeIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M11 5 6 9H2v6h4l5 4V5Z" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.08" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </Svg>
  );
}

export function VolumeMuteIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M11 5 6 9H2v6h4l5 4V5Z" />
      <path d="m22 9-6 6" />
      <path d="m16 9 6 6" />
    </Svg>
  );
}

export function HeartIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path
        d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"
        transform="translate(0 0.7)"
      />
    </Svg>
  );
}

export function HeartFilledIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props} filled>
      <path
        d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"
        transform="translate(0 0.7)"
      />
    </Svg>
  );
}

export function QueueIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M21 15V6" />
      <path d="M12 12H3" />
      <path d="M16 6H3" />
      <path d="M12 18H3" />
      <circle cx="18.5" cy="15.5" r="2.5" />
    </Svg>
  );
}

export function DetailsIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </Svg>
  );
}

export function HeadphonesIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" />
    </Svg>
  );
}

export function MusicIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </Svg>
  );
}

export function LyricsIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 6h16" />
      <path d="M4 11h12" />
      <path d="M4 16h14" />
      <path d="M4 20h8" />
    </Svg>
  );
}

export function GripIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props} filled>
      <circle cx="9" cy="6.5" r="1.4" />
      <circle cx="15" cy="6.5" r="1.4" />
      <circle cx="9" cy="12" r="1.4" />
      <circle cx="15" cy="12" r="1.4" />
      <circle cx="9" cy="17.5" r="1.4" />
      <circle cx="15" cy="17.5" r="1.4" />
    </Svg>
  );
}

export function CloseIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </Svg>
  );
}

export function RefreshIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </Svg>
  );
}

export function ArrowDownCenterIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v4" />
      <path d="M12 18v4" />
      <path d="M2 12h4" />
      <path d="M18 12h4" />
    </Svg>
  );
}

export function ExpandIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="m18 15-6-6-6 6" />
    </Svg>
  );
}

export function ShareIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M12 3v11" />
      <path d="m8 7 4-4 4 4" />
      <path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
    </Svg>
  );
}

export function CheckIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function VideoIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <rect height="12" rx="2.2" width="14" x="2.5" y="6" />
      <path d="m16.5 10.5 5-3v9l-5-3" />
    </Svg>
  );
}

export function MoreHorizontalIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props} filled>
      <circle cx="6" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="18" cy="12" r="1.5" />
    </Svg>
  );
}

export function PlayNextIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 6h11" />
      <path d="M4 11h11" />
      <path d="M4 16h7" />
      <path d="m16 14 4 3-4 3v-6Z" />
    </Svg>
  );
}

export function RadioIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="2" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M5.6 5.6a9 9 0 0 0 0 12.8" />
      <path d="M18.4 5.6a9 9 0 0 1 0 12.8" />
    </Svg>
  );
}

export function AlbumIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.2" />
    </Svg>
  );
}

export function ArtistIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" />
    </Svg>
  );
}

export function PlaylistAddIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 7h11" />
      <path d="M4 12h11" />
      <path d="M4 17h7" />
      <path d="M18 14v6" />
      <path d="M15 17h6" />
    </Svg>
  );
}

export function TrashIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" />
      <path d="M7 7l.8 11.2a1.8 1.8 0 0 0 1.8 1.8h4.8a1.8 1.8 0 0 0 1.8-1.8L17 7" />
    </Svg>
  );
}

export function SettingsIcon(props: IconProps): JSX.Element {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </Svg>
  );
}
