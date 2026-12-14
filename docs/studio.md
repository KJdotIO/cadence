# Cadence

Cadence is the player-first redesign built on top of YouTube Music without
replacing its account, catalogue, or playback engine. Electron's `userData`
profile stays untouched so existing sign-in state and plugin config continue to
work.

It ships as a built-in plugin under `src/plugins/studio/`, enabled by default
on this branch. Toggle it or its persistent transport bar from
**Plugins -> Cadence**.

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
- **Persistent site-wide transport bar** (`transport-bar.tsx` /
  `transport-bar.css`): an 80px bottom bar isolated in its own shadow root,
  hiding YouTube Music's native `ytmusic-player-bar` via `visibility: hidden`
  and aligning `--ytmusic-player-bar-height: 80px` so DOM observers and plugin
  hooks keep working without duplicate controls. Includes a full-width top-edge
  seek bar, artwork/title launcher, Like button, shuffle/prev/play-pause/next/
  repeat, always-visible tabular elapsed/remaining times, mute + volume slider
  (with wheel support), and direct Lyrics / Up next / Now Playing shortcuts.
- **Full-window Now Playing dialog** (`studio.tsx` / `studio.css`): large art
  with a restrained album-colour wash, title/artist/album/year, Like toggle,
  full transport deck, and a three-tab right rail (**Up next**, **Lyrics**,
  **Details**).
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
| Open from pointer | 300ms opacity + scale(.992 -> 1) + blur materialise |
| Open from keyboard | Immediate; no entrance animation |
| Track change | 240ms crossfade keyed on `videoId`; no sliding or bounce |
| Panel / tab switch | No animation; arrow keys + Home/End move between tabs |
| Button press | `scale(.97)` (or `.95` on icon buttons) on active, 120ms ease-out |
| Hover | Background/colour only; gated to fine pointers |
| Queue drag | 1:1 direct `transform` tracking on dragged item; drop hairline on target |
| Scrub / volume | Native range input; pointer tracks 1:1, arrow keys and wheel work |
| Undo toast / resume pill | CSS `opacity` + `transform` transition (interruptible, no keyframes) |
| Close | Immediate, focus restored |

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

The 11 unit tests cover time/count/date/pluralisation formatting, both queue
renderer shapes, track metadata reconciliation against stale `playerResponse`
and auto-playlist reorders, synced/plain lyrics resolution, active line
matching, and keyboard queue move clamping.

Live verification was run against an isolated temporary copy of the app profile
with Electron and Playwright at 1110x804 and 600x804: persistent transport bar
rendering and hiding of `ytmusic-player-bar`, opening Now Playing from the bar,
keyboard queue reorder (`Option+Down`/`Option+Up`), single-item removal + Undo
restoration, queue jump state sync, live synced lyrics across all three
providers, click-to-seek, scroll-pause + **Back to current** resume pill,
Details tab, and Escape close. Zero console errors and zero page errors.

## Next steps

1. Searchable two-pane Settings window to replace the nested native Plugins menu.
2. Menu-bar mini player and native macOS Now Playing / media key reach.
3. Optional layout directions (`Editorial / Liner Notes` and `Compact Native`)
   behind a simple picker once Settings is in place.

The wider design rationale lives in
[player-ux-research.md](./player-ux-research.md).
