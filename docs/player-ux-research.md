# Pear Desktop: player UX, layout, and typography research

**Date:** 14 December 2026
**Scope:** a player-first redesign of Pear Desktop on macOS, using the existing Electron + SolidJS stack and the interaction philosophy in [Emil Kowalski's skills](https://github.com/emilkowalski/skills).

## 1. Short version

The category has a stable skeleton, and that is good news: we do not need to invent a new kind of music app. The strongest desktop players share the same bones — persistent transport, a library sidebar, a central content area, an optional queue/lyrics panel, and an art-led Now Playing mode. They differ in how much space they give the music, how clearly they expose state, and how restrained they are everywhere else.

My recommended direction is a **quiet, Mac-native player**: neutral graphite surfaces, one album-derived accent, SF Pro, a 216–232px sidebar, an 80px transport bar, and a full-window Now Playing view that pairs large artwork with a proper lyrics/queue rail. Use almost no movement for transport and navigation. Save movement for the moments that explain a change: opening a panel, changing tracks, dragging the scrubber, and opening Now Playing.

Three conclusions should shape the prototype:

1. **Now Playing is a state, not a route.** It should take over the window while leaving the current queue and lyrics one click away. Apple only made this available window-level in macOS Tahoe; users immediately singled it out as the best change to Apple Music ([Hicks, 2026](https://hicks.design/journal/apple-music-in-tahoe)).
2. **The queue and lyrics are not secondary.** Users complain loudly when the queue is squeezed into a tiny sidebar. Build a queue that can be read, reordered, cleared, and left open ([Spotify community](https://community.spotify.com/t5/Live-Ideas/Return-expanded-queue-view-not-only-sidebar-for-desktop-as-it/idi-p/5924728)).
3. **Typography and contrast are the visual system.** SF Pro, a disciplined type ramp, tabular numerals, and text that never sits directly on unpredictable album art will make more difference than another glass effect or an animated visualizer.

## 2. What the strongest players do

| Reference | Pattern worth taking | Pattern to avoid |
| --- | --- | --- |
| **Apple Music, macOS 26 Tahoe** | A window-level Now Playing view with large art, volume/AirPlay controls, and syllable-highlighted lyrics. Clicking the cover or pressing ⌘⇧F opens it. Search was moved next to the Library / Apple Music scope switch. | A very transparent floating player bar whose time and volume are hidden until hover. Toggling lyrics/queue in the bar opens a disconnected right panel with a hidden close affordance ([Hicks](https://hicks.design/journal/apple-music-in-tahoe); [MacRumors users](https://forums.macrumors.com/threads/music-missing-features-bugs-issues-troubleshooting-tahoe.2458544/); [MacObserver](https://www.macobserver.com/news/apple-music-on-macos-tahoe-is-a-mess-and-users-have-had-enough/)). |
| **Spotify desktop** | The three-zone model: library left, content center, Now Playing right. Library has its own search and type filters, can collapse to icons, and both side panels are resizable. The 2024 [Miniplayer](https://community.spotify.com/forum/en/discussion/5956132/introducing-the-spotify-miniplayer-to-spotify-desktop) floats above other apps and can be reshaped into a square, rectangle or bar. | Three resizable columns that squeeze the middle into uselessness. After the queue moved into the narrow right sidebar, the most-liked complaint was that it became too small to manage ([Spotify's announcement](https://newsroom.spotify.com/2023-06-20/spotify-desktop-experience-redesign-your-library-now-playing-views-customize/); [The Verge](https://www.theverge.com/2023/6/21/23768163/spotify-desktop-app-redesign-your-library-sidebar-now-playing)). |
| **TIDAL, Qobuz, Cider** | Art-forward "immersive" views; lyrics and credits live beside the artwork. Cider treats the mini player as a first-class player with several layouts and makes its Settings a searchable two-pane window with previews. | Endless layout and skin options with equal prominence. Cider's breadth is impressive, but a strong default matters more than surfacing every choice ([Cider 4.0.30 changelog](https://cider.sh/changelogs/4.0.30); [Cider 4.0.27](https://cider.sh/changelogs/4.0.27)). |
| **Longplay, Doppler, Spite** | Album art as the library UI. Longplay can sort by listening-specific qualities such as recency and time spent listening; Doppler uses the full window for an album grid with a right-hand queue; Spite is deliberately pared back. | Pure minimalism without a fast way back to search, recently played, or the queue. |
| **Menu-bar players** (NepTunes, Looking Glass, NowBar, PlayStatus) | Track info at a glance, one-click play/pause, recent tracks, global shortcuts, and floating mini players that do not steal focus. Longplay's Mac launch added Shortcuts, AppleScript, and an MCP server, which reviewers called a major differentiator ([MacStories](https://www.macstories.net/reviews/longplay-for-mac-launches-with-powerful-ai-and-shortcuts-integration/)). | Making the menu bar the *only* way to do things. It should be a fast-sheet companion to the window. |

The broader category confirms the same skeleton. An analysis of 84 shipping music apps finds that the mini player is the most load-bearing component because it lets playback survive navigation; the expanded player is treated as a full-window takeover rather than an ordinary page; dark is the default because artwork supplies the color; and the row of secondary actions — queue, lyrics, favourite, share — is where products make their real product choice ([mobileappdesign, Aug 2026](https://www.mobileappdesign.io/blog/music-app-ui)). For a desktop app, treat those secondary actions as *views within the player*, not more icons crammed into the bar.

### Table stakes we should simply match

- A persistent transport that survives every navigation and remembers what was playing.
- A sidebar with at most two levels of hierarchy, clear section labels, and a hide/show affordance ([Apple HIG: Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars.md)).
- Search that starts while typing, offers recent terms/suggestions, and groups results; a separate, clearly scoped field for filtering the current library view ([Apple HIG: Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields.md)).
- A queue with the currently playing item, history, upcoming tracks, jump-to-track, reorder, remove, and clear-after-current.
- Time-synced lyrics with the current line highlighted, surrounding lines visible, and click-to-seek. Apple also treats lyric translation and pronunciation as first-class where available ([Apple Support](https://support.apple.com/en-us/108960)).
- Right-click/context actions on every track, album, artist and playlist row, plus visible action buttons for people who do not discover context menus.
- Full keyboard operation and visible focus. Apple's accessibility guidance calls for keyboard-only navigation and alternative paths for gestures ([HIG: Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).
- A searchable settings surface. Pear currently puts 40+ plugin controls into several layers of native menus; a two-pane settings window with search and live preview is the modern baseline.

### Where we can be distinctive

- **A real Now Playing room.** Not a generic track page: a composed, art-led view with purposeful typography and the best lyrics/queue treatment on the platform.
- **A calm, legible material system.** Apple's Tahoe player proves that glass can make the app feel current, but also shows how quickly it destroys legibility when used on everything. Use translucency only for structural chrome, and keep controls on a sufficiently opaque layer.
- **One opinionated default.** Power features exist in Settings, not on the first screen. This is where Pear can beat Cider's configuration breadth.
- **Mac-native reach.** Now Playing / media keys, a compact menu-bar or floating mini player, Shortcuts/AppleScript, global shortcuts, and the existing Dynamic Island integration. This is the difference between a beautiful window and an actual Mac player.
- **Album-first browsing, when the user wants it.** A "wall of covers" with smart sorts (recent, forgotten, most played) gives the library a point of view that YouTube Music's default list does not.

## 3. Anti-patterns to design out

1. **Transparency over readability.** A glass bar that loses contrast against album art was one of the main Tahoe Music complaints. The HIG says body-size text needs at least 4.5:1 contrast; 18pt or bold text needs 3:1. Album-derived tints must be checked against the surface, not painted directly behind text.
2. **Hover-only essentials.** Time elapsed/remaining and volume should be visible or one clearly labelled click away. Never make the close button of an open panel hover-only.
3. **Disconnected controls.** If a button opens a panel, the control and its content should share a spatial story and the control should remain visibly selected. Put the close/overflow action where the panel is, not only in a bar across the window.
4. **Queue as an afterthought.** A queue squeezed into a 180px strip with no room to reorder or inspect is a frequent, strongly felt complaint about both Apple Music and Spotify. Make it resizable or give it a full-height sheet.
5. **Ambiguous search scope.** "Search my library" and "search the catalogue" need different entry points and clear labels. Apple Music's switch between Library and Apple Music was a recurring pain point because the scope and the field were separated ([Hicks](https://hicks.design/journal/my-perfect-music-app-doesnt-exist)).
6. **Settings sprawl.** A nested menu with dozens of submenus makes features undiscoverable and states unverifiable. A plugin is not a settings category.
7. **A bottom-edge dependency.** Apple's layout guidance explicitly warns that people move windows so their bottom edge is off-screen. Music players ignore this because the bottom transport is the convention. Keep the convention, but duplicate playback access in Now Playing, keyboard shortcuts, the menu bar, and (for this app) the Dynamic Island. Never put a one-off, unreachable action only in the bottom bar ([HIG: Layout](https://developer.apple.com/design/human-interface-guidelines/layout.md)).

## 4. Layout blueprint for Pear

The app currently opens at **1110 × 804**, so that size should be the primary composition — not a compromise between a phone and a 27-inch monitor.

```text
┌─ traffic lights ──────────────────────────────────────────────────────────────┐
│  ‹  ›    View title                                      ⌘K Search     ···   │
├────────────┬──────────────────────────────────────────────┬─────────────────┤
│  LIBRARY   │  View content                                │ Lyrics + Queue  │
│  Home      │  Section heading         filter / sort       │ (optional;      │
│  Explore   │  Track rows or album grid                    │  overlay <1180) │
│  ────────  │                                              │                 │
│  Playlists │                                              │  Lyric lines    │
│  ...       │                                              │  or Up next     │
├────────────┴──────────────────────────────────────────────┴─────────────────┤
│  art + title / artist     ⏮  ▶  ⏭      ────●────  2:14 / 4:23     volume · lyrics · queue │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Toolbar, ~48px:** back/forward, concise view title (not the app name), one global search entry, one overflow. No more than three action groups ([HIG: Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars.md)).
- **Sidebar, 216–232px:** Home, Explore, Library. Library expands into Songs, Albums, Artists, Playlists; playlists sit underneath. Two hierarchy levels maximum. Collapse to a 56px icon rail below ~900px; make Show/Hide Sidebar a menu command.
- **Context rail, 320–360px:** Lyrics, Queue, and About as tabs. At ≥1180px it can be a real column. At the default 1110px, open it as a fixed 340px panel that overlays the right edge rather than shrinking a track list below readability. Resizable 300–420px; state remembered per view.
- **Transport, 80–88px:** 48px artwork with non-destructive rounded clipping; title one line, artist one line; primary buttons 36–40px; full-width seek bar along its top edge; time labels visible at rest; volume in a popover from an always-visible button; secondary actions in a labelled group and overflow when narrow. Keep a 28px minimum hit target everywhere ([HIG: Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).
- **Now Playing mode:** open from clicking the artwork/title or via ⌘⇧F. It replaces the current view above the persistent transport: artwork on the left (roughly `min(42vh, 420px)`), metadata and actions below it, and a wide Lyrics / Queue / About area on the right. At <1000px, stack into one column with tabs. Do not make this a routed page with a back button — it is a temporary mode over the same playing context ([mobileappdesign](https://www.mobileappdesign.io/blog/music-app-ui)).
- **Density:** 52–56px track rows, 28–32px page gutters, 16px section gaps, 8px base spacing unit. Avoid the enormous row padding and 90px top nav currently inherited from YouTube Music.
- **Colour:** dark by default, one cool neutral surface ramp, album colour used for a small selection/progress accent and an ambient edge — not to tint every label. Validate contrast against the actual surface. Cider now explicitly tests artwork-derived colours for contrast; take that lesson even if we do not copy its material style ([Cider 4.0.25](https://cider.sh/changelogs/4.0.25)).

This adds up to a useful breakpoint rule: **do not simply make all three columns narrower.** Below the sum of their comfortable minimums, collapse the sidebar or overlay the context rail. The current app's [minimum window size](<../src/index.ts#L365-L366>) (325 × 425) also needs a deliberate compact layout rather than letting a three-column layout crush.

## 5. Typography

### The choice: SF Pro through the system stack

Use the OS UI face. On macOS that is **SF Pro**, Apple's system font, built for interface text with variable optical sizes, four widths, and dynamic size-specific tracking ([Apple Fonts](https://developer.apple.com/fonts/)). Apple explicitly recommends not embedding system fonts, so let Electron request the system font instead of shipping font files for it ([HIG: Typography](https://developer.apple.com/design/human-interface-guidelines/typography.md)).

```css
:root {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Inter", sans-serif;
  font-optical-sizing: auto;
  font-synthesis: none;
}

time, .duration, .timecode {
  font-variant-numeric: tabular-nums;
}
```

- `system-ui` intentionally follows the platform UI font: San Francisco on macOS, Segoe UI on Windows, Ubuntu/Roboto on Linux. It is the right choice for chrome and controls ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-family)).
- **Inter** is the best fallback if we decide cross-platform visual consistency beats native fit. It was made for interfaces, has optical-size designs, tabular numbers, 147 languages, and is SIL OFL ([rsms.me/inter](https://rsms.me/inter/)). Bundle it locally if used; do not fetch a webfont at runtime. On macOS, system SF is still the better default.
- **New York** is the companion serif. It is appropriate for an "album notes"/editorial reading column, not for navigation, buttons, or the transport. At most one editorial surface in the app.
- **SF Mono** is for code or keyboard-shortcut keycaps. Do not use it for timecodes; SF Pro's tabular numerals are quieter and the colon is designed to sit correctly in times ([Apple Fonts](https://developer.apple.com/fonts/)).
- Avoid Light/Thin weights, especially under 15px. Avoid manual tracking on small text — SF's variable optical sizing and tracking already handle it. Only tighten display sizes manually, around `-0.015em` to `-0.02em`.

### Proposed type ramp

CSS pixels at the standard 1× zoom. On macOS these map roughly 1:1 to points.

| Role | Size / line-height | Weight | Notes |
| --- | --- | --- | --- |
| Now Playing title | 28 / 34 | 600 | `-0.02em`; max two lines; `text-wrap: balance` |
| View title | 24 / 30 | 600 | `-0.015em`; e.g. "Liked Music" |
| Now Playing artist | 15 / 20 | 500 | 70% opacity or secondary color |
| Section heading | 17 / 22 | 600 | Albums, Up next, Lyrics |
| Track title | 14 / 19 | 500 | One line; ellipsis |
| Body / artist line | 13 / 18 | 400 | The macOS default is 13pt ([HIG](https://developer.apple.com/design/human-interface-guidelines/typography.md)) |
| Metadata | 12 / 16 | 400 | Album, year, source, counts |
| Caption / badge | 11 / 14 | 500 | No smaller than 11px for essential info |
| Time / duration | 12 / 16 | 500 | `font-variant-numeric: tabular-nums`; right-aligned |

Additional rules:

- Minimum 10pt is allowed by macOS HIG, but use **11px as the practical floor** for anything a user needs to read. No important text at 10px.
- Max line length for lyrics/notes: use `60–70ch` as a working target for comfortable reading ([Emil's cheatsheet](https://github.com/emilkowalski/skills/blob/main/ui-cheatsheet.md)).
- Use tabular figures for all duration and timecode fields so numbers do not jitter. Proportional figures remain fine for counts and stats.
- Use real font weight and colour for hierarchy; avoid uppercase micro-labels unless they are very short and letter-spaced consistently.
- Dynamic text sizing on macOS is not automatic as it is on iOS, so offer a Text Size control in Settings and build the layout in spacing units that survive 125–150% text scaling.

## 6. Motion and interaction

Emil's frequency rule and Apple's HIG agree: **do not animate repeated, functional actions** ([Emil's design-engineering skill](https://github.com/emilkowalski/skills/blob/main/skills/emil-design-eng/SKILL.md); [HIG: Motion](https://developer.apple.com/design/human-interface-guidelines/motion.md)). A music player is used all day; most of its state changes should be crisp and immediate.

| Moment | Decision | Why |
| --- | --- | --- |
| Play/pause, next/prev, like, shuffle, tab switch | No entrance animation. A 100–160ms press response: `transform: scale(.97)` with `cubic-bezier(.23,1,.32,1)`, starting on pointer-down. | Feedback, not decoration. Must feel instant at tens of uses a day. |
| Hover revealing row actions / tooltips | `opacity` + tiny `scale(.98)` 125–160ms with origin at the trigger. First tooltip waits; adjacent tooltips open instantly. Gate hover with `(hover: hover) and (pointer: fine)`. | Shows relationship without making the row jump. |
| Queue/Lyrics/About panel open | 220–240ms enter, 160–180ms exit, `cubic-bezier(.23,1,.32,1)`; `transform-origin` at the toggling button; content fades in place, no stagger. | Spatial consistency. The panel visibly belongs to its control. |
| Now Playing mode via click | A materialising crossfade/scale from 0.97–1 over ~300ms, blur radius growing with scale. | It is a larger surface; a quick fade keeps context. If opened by ⌘⇧F, show immediately. |
| Track change | 180–220ms crossfade of art, title, artist; optional 2px blur during the swap. Do not slide. | A bridge, not a performance. Respect reduced motion. |
| Scrubber drag | No easing. 1:1 pointer tracking with Pointer Events + `setPointerCapture`; thumbnail/tooltip time follows pointer; commit on release. Arrow keys seek +5s/−5s; show a focus ring. | Direct manipulation. Latency here destroys the illusion. |
| Toasts / queue additions | Enter from the action's edge, exit faster; 200–400ms is acceptable for transient surfaces. No animation for the actual add-to-queue action when invoked by keyboard. | Only confirm what would otherwise be invisible. |

Motion tokens:

```css
:root {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --duration-press: 120ms;
  --duration-small: 180ms;
  --duration-panel: 240ms;
}
```

Only animate `transform` and `opacity` where possible. Use CSS transitions for retargetable state, WAAPI for programmatic sequences, and a real spring only for a draggable, interruptible object. Under `prefers-reduced-motion`, replace slides/scale with 150–200ms opacity changes. Under `prefers-reduced-transparency`, solid surfaces, no blur. Keep contrast usable under `prefers-contrast: more`.

### Translucency: use it like a material, not a finish

Apple's [WWDC25 guidance](https://developer.apple.com/videos/play/wwdc2025/310/) describes glass as a distinct functional layer *above* content, not a background for all content. Apply that selectively:

- Sidebar and toolbar may sit on real window vibrancy (Pear already has native `setVibrancy` plumbing in `transparent-player`).
- The transport can be near-opaque with a subtle 1px light edge or a scroll-edge fade; do not let album art make its labels oscillate.
- Use a slight saturation boost and a small highlight on the top edge to imply material. Avoid stacking two translucent layers.
- Do not put body-size text directly on glass over variable artwork without a scrim. Keep contrast ≥4.5:1 for body, ≥3:1 for 18pt or bold.

## 7. Interaction details worth specifying now

- **Play controls:** previous → play/pause (largest, 40–44px target) → next; shuffle and repeat live on the other side of that group; like is beside the metadata. Use standard symbols; add tooltips (with keyboard shortcut after first delay). `Space` toggles play/pause everywhere except text inputs.
- **Seek bar:** visible from rest, thicker hit area than the drawn line, a thumb appears on hover/focus/drag. Show elapsed and total at rest; never both hidden behind hover. The bar is a real `input[type=range]`-equivalent with proper ARIA `slider` semantics, or two synchronised controls with labels.
- **Queue:** the “Up next” header is sticky; "Now playing" row is separated; history can be shown above. Drag handles appear on row hover/focus, but reordering is possible with keyboard modifiers (Option+↑/↓) too. Removing an item uses a short undo toast, not a confirmation dialog.
- **Lyrics:** center the current line at 40–45% of panel height; show two lines of context above and three below; fade/blur lines only modestly, never below readable contrast. Click a line to seek. If no timed lyrics exist, show plain lyrics with a clear "not synced" note. Translation/pronunciation and font size belong in an overflow on the lyrics header.
- **Search:** pinned `⌘K` opens a global command/search field; `⌘F` filters the current list. Results grouped: Songs, Albums, Artists, Playlists, Recent. Do not send a library filter query to the whole catalogue unless the user explicitly switches scope. `Esc` closes results without clearing the query.
- **Panels and popovers:** only one popover at a time; click-outside closes; do not stack them. A popover points at its trigger and never covers it; close/overflow lives on the panel ([HIG: Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers.md)). A docked Lyrics/Queue rail does not need a modal scrim and should persist while navigating.
- **Now Playing toggle:** clicking the track's artwork or title in the bar opens it. There is also a visible button with a keyboard shortcut (⌘⇧F, matching Apple Music). Because it does not change what is playing, preserve the previous view underneath and return to it on close.
- **Empty states:** a cold library should offer `Search` and `Import`/connect actions, not a large illustration and a quote. A failed lyrics lookup should explain availability and offer retry.

## 8. Recommended decisions for the first prototype

**V0 look and feel**

- Dark canvas `#09090B`; sidebar `#101012`; raised surface `#17171A`; hover `#222227`; hairlines `rgba(255,255,255,.08)`.
- Text: primary `rgba(255,255,255,.94)`, secondary `.66`, tertiary `.44`. Accent: one warm red/pink (YouTube Music-adjacent) for active progress and selection; album-derived color adds a soft ambient wash behind Now Playing only.
- Radii: 12px cards, 8px artwork in rows, full pill for filter chips; concentric radii inside rounded containers. No drop shadows on flat list rows; use one soft elevated shadow for floating panels only.
- Type: SF Pro/system at the ramp above. No display serif in the chrome.
- Motion: the small token set above. No idle motion anywhere.

**First screen to prototype**

Per the `prototype` skill, begin with one high-leverage piece: **the Now Playing + transport composition**, not the entire app. It is the most visible expression of the redesign and will surface the typography, density, material, and control-size decisions quickly.

Three directions should genuinely disagree on an axis:

1. **Quiet Deck** — dense, neutral, player-first; art ~320px; right rail for lyrics/queue; minimal motion. Best everyday default.
2. **Editorial / Liner Notes** — larger art and typographic drama; New York only for actual liner notes/credits; Now Playing is a composed reading experience. More memorable, less information-dense.
3. **Compact Native** — a compact window plus a proper menu-bar mini player, keyboard-first controls, and a minimal art strip. Best during other work; weakest for browsing.

Then test these with real assets from YouTube Music at 1110×804, 900×700, and a 600px-wide window. Success checks: queue is reachable in under 2 seconds; volume/time are visible without hover; no text sits on raw cover art; controls never drop below 28px; layout does not pretend a 600px window has room for three columns.

## Sources

### Product references
- [Hicks.design — Apple Music in Tahoe (5 Apr 2026)](https://hicks.design/journal/apple-music-in-tahoe)
- [Hicks.design — My perfect Music app doesn't exist (updated 2026)](https://hicks.design/journal/my-perfect-music-app-doesnt-exist)
- [Spotify Newsroom — redesigned Library and Now Playing views (20 Jun 2023)](https://newsroom.spotify.com/2023-06-20/spotify-desktop-experience-redesign-your-library-now-playing-views-customize/)
- [The Verge — Spotify's desktop redesign (21 Jun 2023)](https://www.theverge.com/2023/6/21/23768163/spotify-desktop-app-redesign-your-library-sidebar-now-playing)
- [Spotify Community — Return expanded queue view](https://community.spotify.com/t5/Live-Ideas/Return-expanded-queue-view-not-only-sidebar-for-desktop-as-it/idi-p/5924728)
- [Spotify Community — Introducing the Spotify Miniplayer to Spotify Desktop](https://community.spotify.com/forum/en/discussion/5956132/introducing-the-spotify-miniplayer-to-spotify-desktop)
- [MacObserver — Apple Music on macOS Tahoe is a mess](https://www.macobserver.com/news/apple-music-on-macos-tahoe-is-a-mess-and-users-have-had-enough/)
- [MacRumors Forums — Music missing features / UI complaints (Tahoe)](https://forums.macrumors.com/threads/music-missing-features-bugs-issues-troubleshooting-tahoe.2458544/)
- [Cider 4.0.30 changelog — rebuilt Settings](https://cider.sh/changelogs/4.0.30)
- [Cider 4.0.27 changelog — mini-player layouts](https://cider.sh/changelogs/4.0.27)
- [Cider 4.0.25 changelog — contrast-checked artwork colours](https://cider.sh/changelogs/4.0.25)
- [MacStories — Doppler for Mac review](https://www.macstories.net/reviews/doppler-for-mac-offers-an-excellent-album-and-artist-focused-listening-experience-for-your-owned-music-collection/)
- [MacStories — Longplay for Mac launches with Shortcuts integration](https://www.macstories.net/reviews/longplay-for-mac-launches-with-powerful-ai-and-shortcuts-integration/)
- [MacStories — Managing music from your Mac's menu bar](https://www.macstories.net/reviews/managing-music-from-your-macs-menu-bar/)
- [mobileappdesign — Music app UI: what 84 shipping music apps actually build (19 Aug 2026)](https://www.mobileappdesign.io/blog/music-app-ui)
- [UX Planet — The design tug-of-war between Apple Music and Spotify (10 Nov 2025)](https://uxplanet.org/the-design-tug-of-war-between-apple-music-and-spotify-325dead9ea02)
- [Qobuz — new player and real-time lyrics (23 Jul 2026)](https://community.qobuz.com/press-en/qobuz-unveils-a-new-player-and-real-time-lyrics)
- [Apple Support — See lyrics in Apple Music on your Mac](https://support.apple.com/en-us/108960)

### Apple design guidance
- [Human Interface Guidelines — Typography](https://developer.apple.com/design/human-interface-guidelines/typography.md)
- [Human Interface Guidelines — Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars.md)
- [Human Interface Guidelines — Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars.md)
- [Human Interface Guidelines — Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields.md)
- [Human Interface Guidelines — Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers.md)
- [Human Interface Guidelines — Motion](https://developer.apple.com/design/human-interface-guidelines/motion.md)
- [Human Interface Guidelines — Layout](https://developer.apple.com/design/human-interface-guidelines/layout.md)
- [Human Interface Guidelines — Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)
- [Human Interface Guidelines — Playing audio](https://developer.apple.com/design/human-interface-guidelines/playing-audio.md)
- [Apple Developer — Fonts for Apple platforms](https://developer.apple.com/fonts/)
- [WWDC20 — The details of UI typography](https://developer.apple.com/videos/play/wwdc2020/10175/)
- [WWDC25 — Build an AppKit app with the new design](https://developer.apple.com/videos/play/wwdc2025/310/)

### Type and interaction references
- [Inter typeface family — Rasmus Andersson](https://rsms.me/inter/)
- [MDN — font-family and system-ui](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-family)
- [Emil Kowalski — Skills for Designers and Engineers](https://github.com/emilkowalski/skills)
- [Emil Kowalski — emil-design-eng skill](https://github.com/emilkowalski/skills/blob/main/skills/emil-design-eng/SKILL.md)
- [Emil Kowalski — apple-design skill](https://github.com/emilkowalski/skills/blob/main/skills/apple-design/SKILL.md)
- [Spotify Support — Desktop keyboard shortcuts](https://support.spotify.com/us/article/keyboard-shortcuts/)
- [Spotify Support — Accessibility](https://support.spotify.com/us/article/accessibility/)
