# Performance

You must never wait for something that Cadence could already have known. This page says how it does that, and what to check when you change it.

## How it stays quick

**Open from saved data.** The window loads Cadence's own page, reads the last screen, queue and song from a local database, and shows them. YouTube is asked after that.

**Show, then refresh.** A saved playlist appears with its scroll position. Cadence then asks YouTube for the current version. YouTube sends playlists in pages of about 100, so a 2,000-song playlist takes about 20 requests. Cadence applies the new list once, when it is complete, and keeps the song you were looking at in the same place. A failed refresh leaves the saved list alone and says so.

**Prepare the next song.** Shortly after a song starts, Cadence asks where the next one is. Ten seconds in, a second audio element starts to load it, and the two swap when the song ends. Nothing else is asked for before you want it. YouTube slows down whoever asks too often.

**Draw only what is needed.** Song lists keep only nearby rows on the page, and long walls of covers do the same: of 2,000 albums, about 45 are there. Every row is 52 pixels tall, so its place is known without measuring. Every queue entry has its own identity, so removing one song touches one row. Artwork is requested near the size it is shown, and its colours are worked out once for each song.

**Save only what changed.** The place in the song is saved every five seconds. The queue, which can be hundreds of kilobytes, is written only after it changes. The last eight playlists stay in memory, and the others come back from the database.

**Stop when nobody is looking.** The engine reads the audio page's position twice a second while a song plays, and tells the interface only what changed. A hidden window draws nothing, and is closed after two minutes.

## Where the memory goes

Measure memory the way Activity Monitor does, with `footprint`, added up over all of Cadence's processes. Most of it belongs to Chromium's drawing. As a guide, on an M3 Pro while a song plays: about 540 MB with the window on screen, 420 MB with "Reduce effects", 310 MB hidden and 150 MB with the window closed. These keep it down:

**No YouTube page.** Cadence asks YouTube for data and sound itself. One hidden page with two audio elements makes all the sound, and it draws nothing.

**Close what stays hidden.** A window you hid is closed after two minutes. Music carries on.

**Decoded pictures.** Chromium keeps them in case you come back to a page, with a limit so high that browsing never reaches it. `src/shell/memory.ts` lowers it. Pictures on screen are not affected.

**Buffers for frosted glass and round corners.** Chromium frees these only after a full second in which nothing is drawn. While you work in another app, the seek bar moves every five seconds and the small bars rest. Lyrics keep exact time, because you may have them open beside your work.

**Fewer effects, by choice.** With "Reduce effects" on, surfaces are solid, the small bars rest and the seek bar moves once a second.

**V8's spare room.** `--optimize-for-size` saves memory in both pages without slowing the start of a song.

**Load on demand.** The tag library loads when a file is first touched, and Shaka Player loads only when you play a video.

**Frosted glass is the dear part.** The blur behind the player bar costs about 115 MB of graphics memory, whatever the blur's size. It stays, because the design depends on it. "Reduce effects" removes it.

## Rules for interface changes

1. Run `pnpm memory` before a change to the interface is merged. It takes half a minute, needs macOS, and fails when memory use goes back up.
2. Anything that moves by itself stops when `attended()` is false, unless it has to keep time. Then it calls `keepTime()`.
3. A cache has a limit. So has a `Map` that grows with what you open.
4. Something kept outside a page, such as a menu or a drag, lets go of the page's elements when it ends.
5. Ask for a picture near the size it is shown.
6. At most two frosted surfaces at a time.

## Tried, and left out

- A lower graphics memory limit for the page (`force-gpu-mem-available-mb`) saves memory, but parts of the page can stay blank on large screens.
- Turning off Skia Graphite saves more, but Electron may then draw in software, and scrolling stutters. Check `app.getGPUFeatureStatus()` before you trust the memory figure.
- Two window buffers instead of three saves little, and leaves less room for a late frame.
- A smaller blur, `will-change`, `contain` or `isolation` on the player bar: the blur costs the same.
- Running Chromium's video-capture service in the main process made Cadence quit.

## Measure it

`pnpm memory` checks the memory limits. Nothing checks speed by itself, so measure by hand when you change the launch, the player or a long list. Use a release build. These are the targets, for three out of four runs:

| Action                                       | Target | Not acceptable |
| -------------------------------------------- | ------ | -------------- |
| Launch to a usable saved screen              | 0.5 s  | 1.5 s          |
| Open a page that is saved                    | 0.1 s  | 0.3 s          |
| Open a new page                              | 0.6 s  | 1.2 s          |
| Click a song to sound                        | 0.45 s | 0.8 s          |
| Time lost when a song changes by itself      | 10 ms  | 150 ms         |
| Scroll 2,000 songs, late frames              | 1%     | 5%             |
| CPU playing with the window closed, one core | 8%     | 15%            |
