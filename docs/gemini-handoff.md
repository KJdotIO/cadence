# Handoff: Cadence / player-first redesign

**Last updated:** 14 December 2026
**Owner:** KJ (`KJdotIO`)
**Fork:** <https://github.com/KJdotIO/pear-desktop>
**Working branch:** `feat/player-first-redesign`
**Base:** `pear-devs/pear-desktop` master at `5ef196ff` (v3.12.1)
**Status:** Backlog slices 1–4 implemented locally (shared `PlayerViewModel`, Lyrics tab, editable Up next queue with undo, persistent site-wide Cadence transport bar, and UI rebrand to Cadence); no PR opened and nothing pushed.

## Your brief

Continue turning **Pear Desktop** (the Electron YouTube Music wrapper) into a
player-first Mac app. The first slice — a full-window **Pear Studio** Now Playing
view plus transport deck — is implemented, tested, documented, and pushed. Read
the two design docs before changing anything:

- [studio.md](./studio.md) — what was built, file map, verification, and
  deliberate gaps.
- [player-ux-research.md](./player-ux-research.md) — the UX/typography research
  and the reasoning behind the direction.

The short design thesis: **keep YouTube Music as the playback/auth/catalogue
engine, but own the player experience around it.** Be calm and Mac-native.
Earn distinction through layout, type, state clarity, and restraint — not by
adding more controls, more glass, or more animation.

## What is already in place

- New built-in plugin under [`src/plugins/studio/`](../src/plugins/studio/).
  It is enabled by default via `config: { enabled: true, showLauncher: true }`.
- Opening paths:
  - **Now Playing** launcher in the YouTube Music nav bar (or a fixed
    top-right fallback when the compact player page hides the nav).
  - **⌘⇧F** / Ctrl+Shift+F via a renderer shortcut and a menu accelerator.
  - **Plugins → Pear Studio → Open Now Playing**.
- Full-window modal (`role="dialog"`, shadow-DOM isolated) with:
  - large artwork with artwork-derived accent wash (contrast-lightened);
  - title/artist/album/year, like/unlike button;
  - **Up next** queue tab (live, click-to-jump) and **Details** tab;
  - play/pause, previous/next, shuffle, repeat cycling, seek, mute, volume.
- Keyboard and focus: Escape closes (including after queue re-render drops
  focus), Tab stays inside the dialog, Space toggles playback outside controls,
  ←/→ seek 5s outside range inputs, focus returns to the launcher after close,
  body scroll is locked while open.
- Responsive layout at 1110 CSS px and below 900px; reduced-motion,
  reduced-transparency, and higher-contrast CSS fallbacks.
- Pure helpers and unit tests in [`model.ts`](../src/plugins/studio/model.ts)
  and [`model.test.ts`](../src/plugins/studio/model.test.ts).
- English strings added to `src/i18n/resources/en.json`; other locales were
  intentionally not touched.

Do **not** re-implement the first slice; extend it.

## Important architecture and traps

### 1. Renderer-only code must stay out of `index.tsx`

The upstream Vite plugin loader removes the `renderer` property from each
plugin's `index.tsx` when building the main and preload bundles. It does not
remove top-level helper functions or top-level imports. Putting Solid, CSS
imports, `FastAverageColor`, browser APIs, or other renderer-only code directly
in `index.tsx` leaks it into preload and broke the preload bundle when tried.

Current shape:

- [`index.tsx`](../src/plugins/studio/index.tsx): thin plugin definition,
  menu, config, and lazy `import('./renderer')` calls inside the renderer
  lifecycle.
- [`renderer.tsx`](../src/plugins/studio/renderer.tsx): renderer-only
  controller, DOM bridge, launcher, key listener, polling.
- [`studio.tsx`](../src/plugins/studio/studio.tsx): Solid UI.
- [`types.ts`](../src/plugins/studio/types.ts): `StudioConfig` and `StudioView`
  interface.
- [`model.ts`](../src/plugins/studio/model.ts): pure mapping/formatting helpers.
- `studio.css` / `launcher.css`: injected into shadow roots, not global.

If you add a renderer helper, put it in a module reached only from the renderer
dynamic import. Keep the plugin entry thin.

### 2. State is currently a renderer-local controller, not a shared store

`StudioView` is an accessor facade over Solid signals in `renderer.tsx`. It
polls every 250ms while Studio is open and reads from:

- `api.getVideoData()`, `api.getPlayerResponse()`, `api.getCurrentTime()`,
  `api.getVolume()`, `api.isMuted()`, `api.getPlayerState()`;
- `#like-button-renderer` (`like-status` attribute; `#button-shape-like button`
  for toggling);
- `ytmusic-player-bar` attributes/methods (`shuffle-on`,
  `getState().queue.repeatMode`, `queue.shuffle()`,
  `onRepeatButtonClick()`);
- `#queue.queue.getItems()` for queue entries (`playQueueIndex` dispatches
  `{ type: 'SET_INDEX', payload: index }`).

The API and visible YT UI can disagree in edge cases (we observed stale/odd
state after YouTube Music's auto-playlist reordered a `watch?...&index=0` URL).
Do not build more surfaces on top of this per-surface polling. See task 1.

### 3. Launcher is deliberately dual-located

At desktop width the launcher prepends to `ytmusic-nav-bar .right-content`.
On the compact/full-player view that container is hidden behind the page, so
`attachLauncher` probes with `elementFromPoint` and falls back to a fixed
top-right button in `document.body`. A 1.2s interval reattaches it if YouTube
re-renders. Keep both modes when editing; do not hard-code only the nav bar.

### 4. Shadow DOM / Playwright

Studio and the launcher live in open shadow roots. Playwright locators pierce
them, but YouTube has several unrelated `[role=dialog]` elements (video player
panels); always scope to `.studio`, not `[role=dialog]`. `page.locator` can
also click controls by accessible name; several YT buttons share labels like
"Shuffle", so scope with `.studio`.

### 5. Local verification needs an isolated app profile

The app uses the regular Electron `userData` directory, so do not launch the
dev build against a live logged-in app. What worked:

- Copy `~/Library/Application Support/YouTube Music` to a temp profile.
- Launch the **built** app with `--user-data-dir=<temp-profile-path>`.
  `HOME` override was not sufficient on macOS.
- Do **not** set `NODE_ENV=test` for a full app launch. Upstream's test mode
  enables renderer sandboxing and its existing preload bundle fails on
  `node:path`; that is pre-existing and unrelated to Studio.
- On this particular DSH machine, `ELECTRON_RUN_AS_NODE=1` is set globally;
  unset it before launching Electron (`delete env.ELECTRON_RUN_AS_NODE`).
- BrowserWindow was 1110×804 points but Playwright reported a 555×804 CSS
  viewport at DPR 2. Use `page.setViewportSize({ width: 1110, height: 804 })`
  (and the default narrow one) to see both layouts.

Example launch skeleton (node, run with `cwd=pear-desktop`):

```js
import { _electron as electron } from '@playwright/test';
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_ENV;
const app = await electron.launch({
  args: ['--user-data-dir=/tmp/your-profile-copy', '.', '--no-sandbox'],
  env,
});
const page = await app.firstWindow();
await page.waitForTimeout(5000);
await page.setViewportSize({ width: 1110, height: 804 });
await page.keyboard.press('Meta+Shift+F'); // open Studio
await page.locator('.studio-tab[data-tab="details"]').click();
// ...
await app.close();
```

Live control checks already exercised: open from launcher and shortcut, close
with Esc (including after a queue jump drops focus), Tab order, play/pause,
previous/next, seek via keyboard, volume via Home/arrow/click, shuffle cycling,
repeat cycling (ALL → ONE → NONE), like/unlike, queue jump, Details tab, and
both layout widths. All produced no console errors.

The temp profile copy used during this session was
`/tmp/pear-studio-home/Library/Application Support/YouTube Music`; it is
disposable and may be stale. Recopy if needed.

### 6. Upstream lint is red on unrelated files

Do not judge this branch by repo-wide `pnpm lint` / `pnpm format:check`.
Upstream master currently has ~19 pre-existing lint errors and ~17
pre-existing format findings in untouched files. The new Studio files pass:

```bash
cd pear-desktop
pnpm typecheck
pnpm build
pnpm exec playwright test src/plugins/studio/model.test.ts --reporter=line
pnpm exec oxlint --type-aware src/plugins/studio
pnpm exec oxfmt --check src/plugins/studio src/i18n/resources/en.json
```

`pnpm install --frozen-lockfile` needs `pnpm` on PATH; run
`corepack enable pnpm` first if needed. Playwright creates an untracked
`test-results/` directory; remove it before committing.

Do not reformat the whole repo. Use `pnpm exec oxfmt --write` on the files you
touch only, then rerun scoped checks.

## Prioritized backlog

### 1. Promote the state into a shared `PlayerViewModel`

This is the foundation for the rest. One store should drive Studio, the
persistent transport, API server consumers, notifications, and future surfaces.

- Move the polling/DOM/API bridge out of `StudioView` into a shared
  renderer-owned store (or a service that Studio subscribes to).
- Reconcile `getVideoData()`, `getPlayerResponse().videoDetails`, queue, and
  `<video>` timing in one place. Decide which value is authoritative on
  conflicts instead of letting two surfaces disagree.
- Keep `StudioView` as a thin adapter so existing UI code stays mostly intact.
- Acceptance: Studio and the native UI/API report the same title, duration,
  queue current item, like state, shuffle, repeat, volume, and paused state
  across a track change and a queue jump.

### 2. Add Lyrics as a third Studio tab

Reuse the existing **synced-lyrics** plugin rather than adding providers again:

- [`synced-lyrics/renderer/store.ts`](../src/plugins/synced-lyrics/renderer/store.ts)
  for `currentLyrics`, `fetchLyrics(info)`, and provider aggregation; the
  provider implementations live under `src/plugins/synced-lyrics/providers/`
- [`synced-lyrics/renderer/index.ts`](../src/plugins/synced-lyrics/renderer/index.ts)
  for how it listens to `peard:update-song-info` and tracks time.

The lyrics tab UI should:

- show loading, available lines, plain-lyrics fallback, not-found/error states;
- highlight the current line and keep 2–3 lines of context;
- auto-scroll the active line into view, but pause auto-scroll while the user
  is reading ahead and offer an easy "back to current line" / resume gesture;
- click a lyric line to seek;
- avoid per-frame CSS transitions; use transform/opacity only where it helps;
- not double-fetch when the synced-lyrics plugin is also enabled.

### 3. Make the Up next queue editable

Existing renderer handlers give the payload shapes:

- `#queue` `dispatch({ type: 'SET_INDEX', payload: index })` — already used;
- `{ type: 'REMOVE_ITEM', payload: index }`;
- `{ type: 'MOVE_ITEM', payload: { fromIndex, toIndex } }`;
- `{ type: 'CLEAR' }`.

`StudioQueueEntry.index` is the **original** index in `queue.getItems()` — keep
using that after filtering out the current item. Add reorder (pointer drag +
keyboard-accessible fallback), remove, and clear-after-current. Show a small
undo affordance if practical. Never use a confirmation dialog for a single
removal.

### 4. Replace the site-wide native transport with the Studio deck

The current slice opens as a modal; the rest of the app still uses YouTube
Music's original bottom bar. The next big visual gain is a persistent, custom
transport outside Studio.

- Do not change the `StudioView` public shape unnecessarily; bring it to the
  surface via the new shared state.
- Avoid simply overlaying the YT bar and leaving double controls. Investigate
  hiding the native bar, content padding, `--ytmusic-player-bar-height`, and
  behavior on both the normal app and compact/full-player view.
- Preserve standard keyboard and pointer access; no hover-only essentials.
- Compatibility targets: other enabled plugins, especially
  `unobtrusive-player`, `precise-volume`, `video-toggle`, `in-app-menu`, and
  `transparent-player`.
- The launcher should eventually become redundant when the transport's
  artwork/title opens Studio directly.

### 5. Then: Settings and native reach

- A searchable two-pane Settings window for Pear's plugin configuration
  (removes the giant native Plugins menu problem).
- Menu-bar mini player / proper macOS Now Playing & media keys; reuse the
  existing `api-server` / Dynamic Island client where appropriate. Do not
  expose API secrets in logs or commits.
- The research brief has the full rationale and competitive references.

Optional later design exploration: the research names two alternative
directions we have not built — **Editorial / Liner Notes** and **Compact
Native** — behind a simple variant picker. Avoid doing this before the shared
state and lyrics/queue foundations, unless KJ explicitly asks for it.

## Guardrails

- Work on `feat/player-first-redesign`; push to `origin` (the fork). Do not
  push to `upstream` or open an upstream PR without KJ asking.
- Do not commit personal screenshots, profile data, cookies, API secrets, or
  text from the user's music library. The current preview screenshot is local
  only in the DSH workspace.
- Keep design decisions grounded in
  [player-ux-research.md](./player-ux-research.md) and Emil's skills.
- Use small, scoped commits. Before you finish: run scoped typecheck/build/
  tests/lint/format, summarize what changed, and update `docs/studio.md` (and
  this handoff if the status changes).

## Copy-paste starter for Gemini

> Continue the Pear Desktop player-first redesign on the `KJdotIO/pear-desktop`
> fork, branch `feat/player-first-redesign` (feature commit `8fe3fe49`). Read
> `docs/gemini-handoff.md`, `docs/studio.md`, and
> `docs/player-ux-research.md` first. The first slice (Pear Studio modal, queue,
> details, transport, keys, tests) is done. Start with backlog item 1 (shared
> PlayerViewModel), then lyrics, then queue editing. Use the isolated-profile
> testing notes and the architecture traps in the handoff. Do not push to
> upstream or open a PR without asking KJ.
