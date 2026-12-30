/** What somebody can choose on the settings page. */
export type Settings = {
  /** `system` follows the computer. */
  look: 'system' | 'light' | 'dark';
  /** Covers and icons alone, to leave more room for the page. */
  slimSidebar: boolean;
  /** The icon in the Dock. */
  icon: 'dark' | 'light';
  /** Solid surfaces and fewer moving parts, for less memory and power. */
  lighter: boolean;
  /** The colours behind Now Playing drift while music plays. */
  ambience: boolean;
  /** Titles that are too long move slowly past. Otherwise they end in "…". */
  slideTitles: boolean;
  /** Cadence has a small player in the menu bar. */
  menuBar: boolean;
  /** Shuffle starts with songs that were not heard lately. */
  freshShuffle: boolean;
  /** Draws sung and instrumental parts in the seek bar, and clicks on lines. */
  seekBarWords: boolean;
  /** Milliseconds after the source, across all songs. */
  lyricsDelay: number;
  /** Who may be asked for lyrics. YouTube Music always comes last. */
  lyricsFrom: 'all' | 'lrclib' | 'youtube';
  /** Shows what plays on your Discord profile. */
  discord: boolean;
  /** What stands beside your name there. */
  discordName: 'song' | 'artist' | 'app';
  discordCover: boolean;
  discordAlbum: boolean;
  discordTime: boolean;
  /** Buttons under it: one to the song, one to Cadence. */
  discordListen: boolean;
  discordGet: boolean;
  /** It stays while the song is paused. */
  discordPaused: boolean;
  /** Checks GitHub for newer releases, once a day. */
  checkUpdates: boolean;
  /** Downloaded songs play from their files, with a connection too. */
  playDownloads: boolean;
  /** YouTube's ads are taken out of its page. */
  blockAds: boolean;
  /** Downloads are fetched as the signed-in account. */
  downloadCookies: boolean;
};

/** Every choice there is. The first one holds until somebody changes it. */
const choices: { [Name in keyof Settings]: readonly Settings[Name][] } = {
  look: ['system', 'light', 'dark'],
  slimSidebar: [false, true],
  icon: ['dark', 'light'],
  lighter: [false, true],
  ambience: [true, false],
  slideTitles: [true, false],
  menuBar: [true, false],
  freshShuffle: [true, false],
  seekBarWords: [false, true],
  lyricsDelay: [
    0,
    ...Array.from({ length: 20 }, (_, i) => (i + 1) * 100).flatMap((ms) => [
      -ms,
      ms,
    ]),
  ],
  lyricsFrom: ['all', 'lrclib', 'youtube'],
  discord: [false, true],
  discordName: ['song', 'artist', 'app'],
  discordCover: [true, false],
  discordAlbum: [true, false],
  discordTime: [true, false],
  discordListen: [true, false],
  discordGet: [true, false],
  discordPaused: [false, true],
  checkUpdates: [true, false],
  // Such a play is not counted by YouTube, so it has to be chosen.
  playDownloads: [false, true],
  // Off until somebody chooses it. A test holds it to that.
  blockAds: [false, true],
  // Stays off until somebody agrees to the warning. A test holds it to that.
  downloadCookies: [false, true],
};

export const isChoice = (name: string, value: unknown): boolean =>
  Object.hasOwn(choices, name) &&
  (choices[name as keyof Settings] as readonly unknown[]).includes(value);

/** Fills in what was not chosen, and leaves out what no longer exists. */
export const readSettings = (saved: unknown): Settings => {
  const first = Object.entries(choices).map(([name, all]) => [name, all[0]]);
  const chosen = Object.entries(saved ?? {}).filter(([name, value]) =>
    isChoice(name, value),
  );
  return Object.fromEntries([...first, ...chosen]) as Settings;
};
