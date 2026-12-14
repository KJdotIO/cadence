# Pear Studio

Pear Studio is the first player-first slice of the redesign: a full-window Now
Playing experience that sits on top of YouTube Music without replacing its
account, catalogue, or playback engine.

It is a built-in plugin, enabled by default in this branch. Disable or re-enable
it from **Plugins → Pear Studio**.

## Opening Studio

- Click the **Now Playing** button in the navigation bar.
- Press **⌘⇧F** (Ctrl+Shift+F elsewhere) from anywhere in the app.
- Use **Plugins → Pear Studio → Open Now Playing**.

The launcher moves to a floating top-right control on YouTube Music's compact
player view, where the navigation bar is not the visible surface.

Close Studio with the chevron or **Esc**. Studio is a dialog: it traps focus
while open, returns focus to the previous control on close, and restores the
page's previous scroll lock.

## What is in this first slice

- A large, art-led Now Playing view with a restrained album-colour wash. The
  artwork is the largest object on the page; the accent is only used for the
  progress rail, active status, and a soft background glow.
- A live **Up next** queue read from YouTube Music's own queue. Click a row to
  jump to that item; the queue count stays visible on the tab.
- A **Details** tab with album, release date, views, media type, source, and
  tags from the same song metadata used by Pear's other plugins.
- Real transport controls wired to YouTube Music: play/pause, previous/next,
  shuffle, repeat (off → all → one), like/unlike, seek, mute, and volume.
- A responsive layout: the queue rail sits beside the artwork when there is
  room, and stacks into a scrollable column at narrow widths.
- Keyboard behaviour: Tab/Shift+Tab stay within the dialog, Space toggles
  playback when focus is not on a control, ←/→ seek by five seconds, and range
  inputs keep their native arrow-key support.
- Motion and material details from the redesign research: no motion on
  play/pause/tabs, 0.97 press states, a short materialise transition when the
  dialog opens from a pointer, and a quick track crossfade. Reduced-motion,
  reduced-transparency, and increased-contrast preferences are respected.

## Interaction rules

| Moment | Behaviour |
| --- | --- |
| Open from pointer | 300ms opacity + scale(.992→1) + blur materialise |
| Open from keyboard | Immediate; no entrance animation |
| Track change | 240ms crossfade; no sliding or bounce |
| Panel / tab switch | No animation |
| Button press | `scale(.97)` on active, 120ms ease-out |
| Hover | Background/colour only; gated to fine pointers |
| Scrub / volume | Native range input; pointer tracks 1:1, arrow keys work |
| Close | Immediate, focus restored |

## Implementation

```
src/plugins/studio/
├── index.tsx       thin plugin entry: config, menu, renderer lifecycle
├── renderer.tsx    renderer-only controller: state, DOM bridge, launcher
├── studio.tsx      Solid UI: Now Playing dialog, queue, details, deck
├── icons.tsx       inline SVG icon set (no extra dependency)
├── model.ts        pure track/queue mapping and formatting helpers
├── types.ts        plugin config and view interface
├── studio.css      shadow-DOM UI styles
├── launcher.css    shadow-DOM launcher styles
└── model.test.ts   unit tests for model helpers
```

Two implementation details matter:

1. Everything renderer-specific lives behind a dynamic import in
   `renderer.tsx`. Pear's build-time plugin loader removes the `renderer`
   context from `index.tsx` for the main and preload bundles; keeping the
   browser/Solid code in a separate module prevents FastAverageColor, Solid,
   and CSS from leaking into those bundles.
2. The UI is isolated in a shadow root. YouTube Music's styles cannot leak in,
   and Studio's global typography and control styling cannot leak out. The
   only page-level side effects are the launcher, the scroll lock while open,
   and a temporary accent custom property on the Studio host.

The controller reads and writes through the player that is already on the page:
`getVideoData()`, `getPlayerResponse()`, `getCurrentTime()`, `getVolume()`, the
play/pause/seek/volume APIs, `#like-button-renderer`, the player bar's
shuffle/repeat methods, and the native queue store. It keeps one reactive
`StudioView` facade for the UI.

## Verification

Run from the repository root:

```bash
pnpm typecheck
pnpm build
pnpm exec playwright test src/plugins/studio/model.test.ts
pnpm exec oxlint --type-aware src/plugins/studio
pnpm exec oxfmt --check src/plugins/studio src/i18n/resources/en.json
```

The model tests cover time formatting (including hour-long tracks), compact
counts, date parsing, both queue renderer shapes, and SongInfo normalisation.

The live flow was exercised against an isolated copy of the app profile with
Electron and Playwright: opening from the launcher and the keyboard shortcut,
closing with Esc (including after a queue jump drops DOM focus), focus entry
and Tab cycling, play/pause, seeking, volume, shuffle, repeat cycling, like
state, queue jump, Details tab, and the narrow layout. No console errors were
reported.

## Deliberately not in this slice

- **Synced lyrics** in the Studio rail. The current UI intentionally has two
  tabs only; a lyrics tab should reuse the synced-lyrics plugin's provider
  pipeline rather than adding a second fetch implementation here.
- **Queue editing** (reorder, remove, clear-after-current). The live queue is
  readable and clickable now; editing is the next interaction to add.
- **Settings window redesign** and the persistent site-wide transport. Those
  are the next major redesign slices after this Now Playing surface.
- **A demo/static screenshot harness.** Verification used a private profile
  copy so no personal library data is committed to the repository.

## Next steps

1. Connect the synced-lyrics store to a third Studio tab and use line-level
   highlighting with click-to-seek.
2. Add queue editing with keyboard-accessible reorder and an undo toast.
3. Open Studio by clicking the player bar's artwork/title as well, then let
   the launcher retire to a pure keyboard/menu affordance.
4. Feed both Studio and existing surfaces from one `PlayerViewModel` so the
   title, duration, queue, and like state cannot disagree across UI surfaces.
5. Prototype the remaining two directions from the research
   (`Editorial / Liner Notes` and `Compact Native`) before choosing the
   long-term shell layout.

The wider sourcing and design rationale is in
[player-ux-research.md](./player-ux-research.md).
