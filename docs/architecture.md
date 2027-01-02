# Architecture

Cadence is one web page and an engine behind it. You see the page. The engine decides what happens, remembers everything, and talks to YouTube Music directly. A second, invisible page holds two `<audio>` elements, which make the sound.

```mermaid
flowchart TB
  UI["Cadence's page<br/>every screen you see"]
  E["Engine<br/>queue, library, pages, search"]
  DB[("Saved data<br/>SQLite")]
  YT["YouTube Music<br/>data and sound"]
  A["Audio page, hidden<br/>two audio elements"]
  X["Menu bar player,<br/>Mac's own controls"]
  UI <-->|"commands and updates"| E
  X <--> E
  E <--> DB
  E <-->|"YouTube adapter"| YT
  E <-->|"play, pause, position"| A
  YT -->|"sound, in pieces"| A
```

## Why it is shaped this way

An interface inside YouTube's page can't show anything until YouTube has loaded, and any change to that page can break it. Cadence's own page opens at once from saved data, with an interface built for the Mac. Only the YouTube adapter knows how YouTube works, so there is one place to fix.

No copy of YouTube's page runs. A page that nobody sees still costs hundreds of megabytes, and its scripts decide what gets loaded. The cost is that Cadence depends on a way of getting the sound that YouTube can close without warning.

## The parts

**Cadence's page** draws the interface with SolidJS. It holds no state of its own. It shows what the engine says, sends commands such as "play this", and reacts to a press immediately while it waits for confirmation. It has no access to files, cookies or the system.

**The engine** owns the queue, the current song, the library, the pages you open and search. It is plain TypeScript. It does not know that Electron exists: storage, network and the player are handed to it. That makes it testable without YouTube. It runs in Electron's main process.

**The YouTube adapter** (`src/youtube/`) owns YouTube Music's signed-in API and stream requests (`transport.ts`, `stream.ts`, `history.ts`). Two small shell helpers (`src/shell/public-video.ts` and `src/shell/links.ts`) make unauthenticated YouTube requests for public video details, transcripts, chapters and pasted links.

**The audio page** (`src/shell/local-player.ts`) is a hidden window with two `<audio>` elements (one playing, one loading the next song). It plays both YouTube songs and your own files through `cadence-media://`, which serves only a song by its id. It reports its position twice a second.

**Files on this Mac** are the songs in your folders. `src/local/router.ts` gives the engine one player and remembers which song was asked for, so that a download can stand in for its YouTube original. A file's id starts with `local:`, and nothing sends such an id to YouTube.

**Downloads** are queued in `src/local/downloads.ts`, one at a time. `src/shell/ytdlp.ts` fetches the official yt-dlp, checks its makers' signature and checksum and runs it with the Node inside Electron. macOS's `avconvert` tidies the file, Cadence writes the tags, and it lands in the download folder, which is one of the library's folders.

**Saved data** is a SQLite database, using the `node:sqlite` that comes with Electron. It never holds cookies, tokens, passwords or raw replies from YouTube.

**The shell** is the Electron part: windows, menus, the menu bar player, media keys and the database. It stays thin.

Every part gives the engine the same commands. A button, a menu and a media key that do the same thing send the same command.

## Where the code goes

```
src/
  engine/      the rules. No Electron, no interface
    engine.ts    joins the parts below and plays the queue
    queue.ts     what plays next
    pages.ts     playlists, albums, artists: saved copies and fresh ones
    search.ts    searches your own music
    activity.ts  what Discord shows, for the card and its preview
    lyrics.ts    finds and keeps lyrics
    types.ts     the shapes that all parts share
  local/       music files: folders, tags, Mac playlists and downloads
  youtube/     the only part that knows YouTube
    index.ts     sign-in and every request for your music
    transport.ts signs a request as YouTube Music's page would
    stream.ts    finds the sound of a song and fetches it
    history.ts   adds what you played to your YouTube history
    parse.ts     turns YouTube's replies into Cadence's own shapes
  shell/       Electron
    main.ts         starts everything and joins it
    local-player.ts the hidden page that makes the sound
    commands.ts     the commands that the page may send, and their checks
    window.ts       the window. menu.ts and menu-bar.ts are what they say
    store.ts        the database
  ui/          the interface
    client.ts    what the engine last said, and how to send a command
    parts/       one file for each screen or component
    styles/      base.css has the shared values, then one file for each area
    demo/        invented music, for `pnpm demo` and the tests
```

Keep two rules when you add code. `engine` imports none of the others, and `youtube` owns YouTube Music's signed-in API and stream requests (only `src/shell/public-video.ts` and `src/shell/links.ts` make small unauthenticated YouTube lookups outside it). Tests stand beside the code they test. Those that need the whole app are in `tests/`.

## Where the sound comes from

1. `stream.ts` asks YouTube where a song's audio is. It asks as YouTube's Vision Pro app does, without your sign-in, and takes Opus if there is one, else AAC.
2. The audio element asks `cadence-media://` for the song. Cadence fetches it from YouTube in pieces of 1 MB, because YouTube slows a long download to a crawl.
3. If YouTube refuses a piece, Cadence drops the address, asks again as a new visitor and retries, up to four times.
4. If YouTube won't give an address at all, for example for a song with an age limit, yt-dlp fetches the whole song and Cadence plays that file. Your account goes along only if Use my account for downloads is on. The file is deleted when the address is forgotten, and at quit.

The twelve most recently fetched addresses are kept. An address is asked for again shortly before it expires. If the new one is for a different format or size, the player starts the song again at the same place.

YouTube's loudness figure comes with the address, and Cadence turns a loud song down by it.

When a song also has H.264 picture tracks up to 1080p in the same reply, `stream.ts` keeps them alongside the audio address. Choosing Video in Now Playing loads Shaka Player on demand (`src/ui/parts/video.tsx`) and plays a muted `<video>` through `cadence-media://`, following the hidden audio page's clock so closing or leaving Now Playing never interrupts the music.

## What happens when you click a song

1. The page shows the row as selected at once and tells the engine to play it.
2. The engine updates its queue and tells the player which song to play.
3. The player gets the address and hands it to the audio element.
4. If the song can't start, you see which one and the engine goes on. After three failures in a row it stops with an error.
5. If the sound freezes or fails partway, the engine starts the song again at the same place, once. A second freeze there shows an error with a way to try again.
6. Shortly after a song starts, the engine names the next one. Its address is asked for then. Its sound starts to load 10 seconds into the current song, so that skipping does not fetch every song you pass.

## The queue

| Situation               | Rule                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------- |
| Nothing comes next      | Cadence stops, repeats, or asks YouTube for radio songs and puts them in its own queue |
| You change what is next | The song loaded in advance is dropped and the new one takes its place                  |
| A song cannot play      | Say why and go to the next. Stop after three in a row                                  |
| Shuffle                 | Cadence shuffles its own list                                                          |
| The same song twice     | Each place in the queue has its own identity                                           |
| Launch                  | Cadence restores its own queue                                                         |

## What happens when you open a page

1. If Cadence has it saved, it appears at once, with its scroll position.
2. If it is more than 5 minutes old (an hour for Home), the engine asks YouTube for the current version.
3. A parser turns the reply into Cadence's own data.
4. The engine saves it and sends the page only what changed.

Offline, step 1 still works, and the page says that it is showing a saved copy.

A playlist is asked about again when it is opened, or when the window comes to the front, at most every 30 seconds. If its first part and its size are the same, that one request is all. Otherwise, or after an hour, the whole list is fetched. A like changes the saved copy of Liked Music at once, and is put on top of YouTube's own list until that has it too.

## Launch

1. The window opens with Cadence's page in the right background colour.
2. It shows the last screen, queue and song, paused, from the database.
3. Cadence loads YouTube Music's front page once to learn whether the sign-in still holds. It keeps the page's settings and throws the rest away.

If you press Play before YouTube is ready, the button shows that it heard you, and the song starts when it can.

## Messages

The audio page says when a song ends and when you use the Mac's own controls. Cadence reads its position twice a second while a song plays. The interface works out the time in between, so the progress bar is smooth without constant messages.

`commands.ts` checks every command that the page sends. The adapter checks the shape of every reply from YouTube.

## Sign-in and accounts

You sign in on Google's page, in a window Cadence opens for that purpose. Cadence never sees your password. It leaves YouTube to renew the session.

Each account has its own persistent Electron session partition (the first account uses `persist:youtube`, so people updating from a single-account version stay signed in) and its own prefixed rows in a dedicated `account_saved` table in `cadence.db` for queue, playback position, listening history, recent searches and saved pages. Keeping multi-account data in `account_saved` and importing legacy single-account rows from `saved` without deleting them leaves older rows intact, so downgrading to an older version cannot wipe multi-account data. Settings are shared in `saved`.

Only one account is in use at a time: switching pauses playback and drops whatever was still waiting for the old one. Removing an account deletes its session storage and its rows in `account_saved`.

An expired session can look like success: YouTube sends a normal reply containing a sign-in prompt. The adapter looks for that, and Cadence asks you to sign in again. Your queue and place are kept. If a different account signs in inside the same session, the previous account's queue and library are not shown to it.

Google can refuse sign-in from an embedded browser, and refuses one that pretends to be Chrome, so the sign-in window uses Electron's own name. Passkeys do not work in it: macOS only gives a google.com passkey to apps that Google has approved.

Electron stores the cookies unencrypted unless a build option is set. That option needs an app signed with an Apple certificate.

## Closing the window

Closing the window destroys Cadence's page and nothing else. The engine and the audio page keep playing, and the menu bar shows the song and its controls. Opening the app again draws the page from the engine's state, which takes a fraction of a second.

A window that you only hide is closed after two minutes, because a page that nobody can see still costs memory. A minimised window stays.

## When things break

| What breaks                            | What you see                         | What Cadence does                           |
| -------------------------------------- | ------------------------------------ | ------------------------------------------- |
| One shelf or song has an unknown shape | That item is missing                 | Leave it out and carry on                   |
| One screen's reply changes             | The saved copy, with a note          | Fix one parser                              |
| YouTube refuses a piece of a song      | Nothing, or a short wait             | Ask again as a new visitor                  |
| The sound freezes                      | A short wait                         | Start the song again at the same place      |
| Cadence's page freezes or crashes      | The music carries on                 | Open the page again from the engine's state |
| The audio page crashes                 | The sound stops, then returns        | Start a new one at the same song and time   |
| The connection drops                   | Saved pages still work               | Retry, slower each time                     |
| The session expires                    | "Sign in again", queue kept          | Stop retrying and wait for sign-in          |
| YouTube closes the way to the sound    | Playback stops, with a clear message | Ship an update                              |

Cadence never loads new code while it runs. Whoever controlled that download would control your session.

## Safety

- Both pages run in Electron's sandbox. Only the engine side reaches files or the system.
- The audio page has no bridge to the engine. Cadence reads its console and ignores what it does not know.
- No code from YouTube runs outside the sign-in window.
- Only listed YouTube requests are allowed.
- Cookies stay in Electron's session. They are never written to the database, logs or diagnostics. If you let yt-dlp use your account, they are written to a temporary file for that one yt-dlp run and then deleted.
- `diary.log` notes when Cadence starts, quits or crashes, and how long songs took to find or why they failed. It names no song and stays on your Mac.

## Updating

The app has no Apple certificate, so it updates itself (`src/shell/install.ts`). The `Release` workflow signs each disk image with an Ed25519 key kept as a GitHub secret. The app holds the public key in `assets/update-key.pem`.

It downloads the image, checks the signature, then checks that the app inside has the same identifier, has the expected version and passes `codesign`. It copies that app beside the running one, and swaps them as it quits. A copy that runs from a disk image, or can't write to its folder, offers the release page instead.

Replacing the key needs a release that people install by hand.
