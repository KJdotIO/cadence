# Cadence

Cadence is the player-first redesign built on top of YouTube Music without
replacing its account, catalogue, or playback engine. Electron's `userData`
profile stays untouched so existing sign-in state and plugin config continue to
work.

It ships as a built-in plugin under `src/plugins/studio/`, enabled by default
on this branch. Toggle it or its persistent transport bar from
**Plugins -> Cadence**.

- **Discord Rich Presence pause fix** (`src/plugins/discord/`): clears Discord
  activity immediately on pause (`clearOnPause: true`, matching Spotify) so
  Discord never displays a ticking elapsed clock while paused, restores the live
  progress bar immediately on resume, and strips tracking/playlist parameters
  from the "Play on YouTube Music" button URL.
- **Atoll Dynamic Island & macOS packaging** (`electron-builder.yml`,
  `src/config/store.ts`, `src/plugins/api-server/config.ts`,
  `assets/generated/icons/mac/icon.icns`): packages as `Cadence.app` with a
  native macOS squircle icon while keeping `CFBundleIdentifier` set to
  `com.github.th-ch.youtube-music`, `userData` pinned to `YouTube Music`, and
  the local `api-server` enabled on `127.0.0.1:26538` so Atoll connects out of
  the box and existing sign-in state stays intact. Build an arm64 DMG with
  `pnpm dist:mac:arm64`.

## Opening Cadence

- Click the artwork, title, Lyrics, Up next, or expand button in the persistent
  bottom transport bar.
- Press **Cmd+Shift+F** (`Ctrl+Shift+F` elsewhere) from anywhere in the app.
- Use **Plugins -> Cadence -> Open Now Playing**.
- When no track is loaded yet (or when the persistent transport bar is disabled),
  the **Now Playing** launcher appears in the navigation bar, falling back to a
  fixed top-right control on YouTube Music's compact player view.

Close Now Playing with the chevron or **Esc**. It behaves as a modal dialog: it
traps focus while open, returns focus to the previous control on close, and
restores the page's previous scroll lock.

## What is built

- **Shared `PlayerViewModel`** (`src/providers/player-view-model.ts` and
  `src/providers/player-view-model-model.ts`): a single renderer-owned reactive
  store driven by `<video>` events, `MutationObserver` on `#like-button-renderer`
  and `ytmusic-player-bar`, `#queue` Redux store subscriptions, and
  `peard:update-song-info`. Reconciles `getVideoData()`, `getPlayerResponse()`,
  `SongInfo`, queue selection, and `<video>` duration in one place so stale
  metadata from a previous track or auto-playlist reorder cannot bleed across
  surfaces. Also computes the contrast-checked album accent colour once for
  every surface.
- **Searchable two-pane Cadence Settings** (`settings-modal.tsx`,
  `settings-modal.css`, `settings-backend.ts`): press **Cmd+,** (`Ctrl+,`),
  click the toolbar Settings gear button, or use **Plugins -> Cadence ->
  Settings…** to search and toggle all installed plugins (`All` / `Enabled`
  filter), edit plugin options, toggle Cadence shell options (without being able
  to self-disable the Settings UI), and manage desktop preferences. Backed by
  main-process IPC (`cadence:settings:*`) writing through Pear Desktop's native
  `config` store for live hot-loading.
- **Cadence main browsing shell** (`shell.css`, toggled via **Plugins -> Cadence
  -> Use Cadence app shell**): reshapes YouTube Music's browse, sidebar, toolbar,
  Explore, menus, search, album, playlist, history, and track-list surfaces into
  a calm Mac-native shell while keeping the native account, catalogue, search,
  and playlists intact. Features a unified 52px macOS toolbar (zero GPU scroll
  blur, 84px traffic-light clearance, quiet `Cadence` wordmark, tamed `< >`
  navigation buttons, toolbar Settings gear, `⌘K` Spotlight search with a
  single-border frosted popover, and an instant 2px navigation shimmer bar),
  sleek SF-style sidebar icons below the toolbar, calm horizontal Explore tiles
  and monochrome Moods & genres, single-border aligned context menus that clamp
  above the 80px transport bar and close on second trigger click, true circular
  artist portraits, Tahoe sticky playlist headers with pinned filter chips and
  quieted Liked Music thumbs, `content-visibility: auto` tracklists, and
  automatic dismissal of YouTube Music's legacy `ytmusic-player-page`.
- **Persistent site-wide transport bar** (`transport-bar.tsx` /
  `transport-bar.css`): an 80px full-width docked bottom bar isolated in its own
  shadow root, hiding YouTube Music's native `ytmusic-player-bar` via
  `visibility: hidden` and aligning `--ytmusic-player-bar-height: 80px` so DOM
  observers and plugin hooks keep working without duplicate controls. Includes a
  120fps hover-preview top-edge seek bar, artwork/title launcher, Like button,
  shuffle/prev/play-pause/next/repeat, always-visible tabular elapsed/remaining
  times, mute + volume slider (with wheel support), and direct Lyrics / Queue /
  Now Playing shortcuts.
- **Full-window Now Playing room** (`studio.tsx` / `studio.css`): cardless
  two-column room with a 44px Tahoe titlebar (smooth pill close and right-aligned
  speaker volume controls), unobstructed top drag strip, 8px artwork corners
  with a silky 520ms scale-down and subtle dim overlay on pause, optional
  in-place **Video** mirror toggle (defaulting to audio artwork), one-click
  clean **Share** link copy (stripping `list`, `index`, and `si` tracking
  params), Tahoe right-click and `•••` track context menus (**Play now**, **Play
  next**, **Start mix**, **Save to playlist**, **Go to album**, **Go to artist**,
  **Copy clean link**, **Remove from queue**) on the current track and every
  queue row, inline title/artist/album/year/Like/seek/transport column, and a
  typographic right column (**Queue** with continuous Previous -> Now playing
  -> Up next timeline, **Lyrics** with GPU-scaled active line and smart
  auto-scroll scrollbar, and **Details**). Pre-mounted with `inert`, idle-gated
  scrubber reactivity, and GPU-only transitions for ~6ms open latency.
- **Synced Lyrics tab**: reuses `synced-lyrics`'s provider pipeline and cache
  (`YouTube Music`, `LRCLIB`, `Genius`) without double-fetching. Supports
  loading skeletons sized to lyric rows, synced line highlighting centred around
  42% panel height, click-to-seek, scroll-to-read-ahead auto-scroll pause with a
  floating **Back to current** pill, plain-lyrics fallback with a **Not synced**
  badge, source switching when multiple providers match, and retry on empty or
  error states.
- **Editable Up next queue**: 1:1 pointer drag-to-reorder on the grip handle
  (using `setPointerCapture`, 6px hysteresis, and direct element transforms),
  keyboard reorder (`Option+Up/Down`), single-click or `Backspace`/`Delete`
  removal without a confirmation dialog, **Clear** for upcoming tracks without
  interrupting playback, and a bottom-right **Undo** toast that restores
  removed tracks back into the queue via `/music/get_queue` + `ADD_ITEMS`.
- **Responsive and accessible**: adapts at 1110px, 900px, and 620px widths;
  respects `prefers-reduced-motion`, `prefers-reduced-transparency`, and
  `prefers-contrast: more`.

## Interaction rules

| Moment | Behaviour |
| --- | --- |
| Open / close | Symmetric 220ms opacity + translateY + scale transition (pre-mounted `inert`); focus restored on close |
| Pause / resume | 520ms artwork scale (`1 -> 0.915`) with subtle dark dim overlay on pause |
| Track change | 240ms crossfade keyed on `videoId`; fixed release-line height prevents layout shift |
| Queue jump | Smooth scroll keeping the active row anchored cleanly inside the Queue viewport |
| Shuffle toggle | Crisp icon pop, active dot indicator, and subtle Up next row ripple |
| Panel / tab switch | No animation; arrow keys + Home/End move between tabs |
| Button press | `scale(.97)` (or `.95` on icon buttons) on active, 120ms ease-out |
| Hover | Background/colour only; gated to fine pointers |
| Queue drag | 1:1 direct `transform` tracking with live sibling displacement |
| Scrub / volume | Native range input with 120fps direct-DOM hover time preview; arrow keys and wheel work |
| Undo toast / resume pill | CSS `opacity` + `transform` transition (interruptible, no keyframes) |
| Global search | `Cmd+K` / `Ctrl+K` closes Now Playing if open and focuses the toolbar search input |

## Implementation

```text
src/providers/
├── player-view-model-model.ts  pure track/queue reconciliation and helpers
└── player-view-model.ts        shared singleton renderer store & DOM/Redux bridge

src/plugins/studio/
├── index.tsx           thin plugin entry: config, menu, lazy renderer lifecycle
├── renderer.tsx        renderer controller: view adapter, lyrics wiring, bar & launcher
├── studio.tsx          Solid UI: Now Playing dialog, editable queue, lyrics, details, deck
├── transport-bar.tsx   Solid UI: persistent 80px site-wide transport bar
├── icons.tsx           inline SVG icon set
├── model.ts            re-exports + lyrics resolution, queue move, formatting helpers
├── types.ts            plugin config and StudioView interface
├── studio.css          shadow-DOM styles for Now Playing
├── shell.css           page-level Cadence main shell theme (toolbar, sidebar, Explore, menus, albums)
├── settings-backend.ts main-process IPC bridge for Settings plugin/app config
├── settings-modal.tsx  Solid UI: searchable two-pane Cadence Settings dialog
├── settings-modal.css  shadow-DOM styles for Settings modal
├── transport-bar.css   shadow-DOM styles for persistent transport bar
├── launcher.tsx        nav-bar / floating fallback launcher
├── launcher.css        shadow-DOM launcher styles
└── model.test.ts       unit tests for reconciliation, lyrics, queue, and formatting
```

Renderer-only code stays behind dynamic `import('./renderer')` calls in
`index.tsx` so Vite's plugin loader never leaks Solid, `FastAverageColor`, or
CSS into the main or preload bundles.

## Verification

Run from the repository root:

```bash
pnpm typecheck
pnpm build
pnpm exec playwright test src/plugins/studio/model.test.ts --reporter=line
pnpm exec oxlint --type-aware src/plugins/studio src/providers/player-view-model.ts src/providers/player-view-model-model.ts src/plugins/synced-lyrics/renderer/store.ts src/plugins/synced-lyrics/providers/LRCLib.ts src/plugins/synced-lyrics/providers/YTMusic.ts
pnpm exec oxfmt --check src/plugins/studio src/providers/player-view-model.ts src/providers/player-view-model-model.ts src/plugins/synced-lyrics/renderer/store.ts src/plugins/synced-lyrics/providers/LRCLib.ts src/plugins/synced-lyrics/providers/YTMusic.ts src/i18n/resources/en.json
```

The 14 unit tests cover time/count/date/pluralisation formatting, both queue
renderer shapes, track metadata reconciliation against stale `playerResponse`,
gapless MSE video durations, and auto-playlist reorders, Previous/Current/Up
next queue partitioning, clean share URL stripping, synced/plain lyrics
resolution, active line matching, and keyboard queue move clamping.

Live verification was run against an isolated temporary copy of the app profile
with Electron and Playwright at 1200x820 and 1110x804: Cadence main shell across
Home (collapsed 72px rail and expanded 224px sidebar) and Library, native
`PLAYER_PAGE_OPEN` auto-dismissal to `PLAYER_BAR_ONLY`, `Cmd+K` search focus,
persistent transport bar rendering and hiding of `ytmusic-player-bar`, Tahoe
38px titlebar alignment (`closeCenterY = 19px`), silky pause scale + dim
overlay, keyboard and drag queue reorder, single-item removal + Undo
restoration, live synced lyrics across all three providers, click-to-seek,
scroll-pause + **Back to current** resume pill, Details tab, and Escape close.
Zero console errors and zero page errors.

## Next steps

1. Menu-bar mini player and native macOS Now Playing / media key reach.
2. Optional layout directions (`Editorial / Liner Notes` and `Compact Native`)
   behind a simple picker inside Cadence Settings.

The wider design rationale lives in
[player-ux-research.md](./player-ux-research.md).
