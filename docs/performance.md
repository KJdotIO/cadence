# Performance

You must never wait for something that Cadence could already have known. This page says how it does that, and what to check when you change it.

## How it stays quick

**Open from saved data.** The window loads Cadence's own page, reads the last screen, queue and song from a local database, and shows them. YouTube starts after that.

**Show, then refresh.** A saved playlist appears with its scroll position. Cadence then asks YouTube for the current version. YouTube sends playlists in pages of about 100, so a 2,000-song playlist takes about 20 requests. We apply the new list once, when it is complete, and keep the song you were looking at in the same place. A failed refresh leaves the saved list alone and says so.

**Prepare the next song.** About two seconds after a song starts, the next one goes into YouTube's queue, so the change between them loses no time. Nothing else is asked for before you want it. YouTube slows down whoever asks too often.

**Draw only what is needed.** Song lists keep only nearby rows on the page, and long walls of covers do the same: of 2,000 albums, about 45 are there. Every row is 52 pixels tall, so its place is known without measuring. Every queue entry has its own identity, so removing one song touches one row. Artwork is requested near the size it is shown, and its colours are worked out once for each song.

**Save only what changed.** The place in the song is saved every five seconds. The queue, which can be hundreds of kilobytes, is written only after it changes. The last eight playlists stay in memory, and the others come back from the database.

**Stop when nobody is looking.** The player sends its position when something changes, and every 5 seconds otherwise. The interface works out the time in between. A hidden window draws nothing. Our script in YouTube's page looks at the player five times a second while music plays and once a second otherwise.

## Where the memory goes

The figure is `footprint`, which is what Activity Monitor calls Memory, added up over Cadence's processes. With a real library on an M3 Pro, Cadence takes about 630 to 660 MB while it plays, and 370 to 410 MB with the window closed.

**Pictures of pages you have left.** Chromium keeps decoded pictures ready in case they come back, and its own limit is so high that browsing never reached it. A page needs 30 to 55 MB of them, and we found about 400. `src/shell/memory.ts` sets the limit to 32 MB. Pictures on screen are not affected.

**Buffers for frosted glass and round corners.** Drawing these takes some 200 MB that Chromium frees only after a full second in which nothing at all is drawn. The seek bar moves four times a second, so that second never came. While you work in another app, the seek bar now moves every five seconds and the small bars rest. Both are right again the moment you come back. Lyrics keep exact time, because you may have them open beside your work.

**Fewer effects, by choice.** With "Reduce effects" on, surfaces are solid, the small bars rest and the seek bar moves once a second. In the demo, with a song playing, it took the drawing process from 350 to 207 MB and all of Cadence's interface from 3% to 0.2% of a core.

**V8's spare room.** `--optimize-for-size` takes about 100 MB off our page and 90 MB off YouTube's. In 54 song changes with it and 54 without, sound started after about 345 ms either way.

**Processes nobody needs.** YouTube installs a script that runs in a process of its own, for offline pages and notifications, and it looks for cameras, which starts another. `src/youtube/preload.ts` hides both features from the page. That saves about 35 MB, from the second launch on.

**Pages held by mistake.** The last menu kept the page that it was opened on, some 640 elements and their pictures. The engine kept every playlist you opened instead of the last eight.

After five minutes paused, Cadence opens YouTube's page afresh and keeps the song and the place.

## Rules for new pages

1. Run `pnpm memory` before a change to the interface is merged. It takes half a minute, needs macOS, and fails when one of the causes above returns.
2. Anything that moves by itself stops when `attended()` is false, unless it has to keep time. Then it calls `keepTime()`.
3. A cache has a limit. So has a `Map` that grows with what you open.
4. Something kept outside a page, such as a menu or a drag, lets go of the page's elements when it ends.
5. Ask for a picture near the size it is shown.
6. At most two frosted surfaces at a time.

## Tried, and left out

- A lower limit for the page itself (`force-gpu-mem-available-mb`) saves another 170 MB at 128 MB. Parts of the page can then stay blank: Chromium ran out of tiles in a full-screen window on a laptop, and even 256 MB is too little at 5K.
- Turning off Skia Graphite saves most, but this Electron build then draws in software. A frame while scrolling goes from 8 ms to 37 ms. If you try it again, check `app.getGPUFeatureStatus()` before you believe the memory figure.
- Two window buffers instead of three saves 15 MB, and leaves less room for a late frame.
- Blocking images in YouTube's page, removing its elements, or making its window smaller saves nothing we can measure.
- Handling video capture in the main process made Cadence quit.

## Measure it

`pnpm memory` checks the memory limits. Nothing checks speed by itself, so measure by hand when you change the launch, the player or a long list. Use a release build. These are the targets, for three out of four runs:

| Action | Target | Not acceptable |
|---|---|---|
| Launch to a usable saved screen | 0.5 s | 1.5 s |
| Open a page that is saved | 0.1 s | 0.3 s |
| Open a new page | 0.6 s | 1.2 s |
| Click a song to sound | 0.45 s | 0.8 s |
| Time lost when a song changes by itself | 10 ms | 150 ms |
| Scroll 2,000 songs, late frames | 1% | 5% |
| CPU playing with the window closed, one core | 8% | 15% |
