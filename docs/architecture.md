# Architecture

Cadence is two web pages and an engine between them. You see one page: ours. The other is YouTube Music, invisible, playing the sound. The engine decides what happens, remembers everything, and is the only part that talks to both.

```mermaid
flowchart TB
  UI["Cadence's page<br/>every screen you see"]
  E["Engine<br/>queue, library, pages, search"]
  DB[("Saved data<br/>SQLite")]
  YT["YouTube Music page, hidden<br/>sound, sign-in, data"]
  X["Menu bar player,<br/>Mac's own controls"]
  UI <-->|"commands and updates"| E
  X <--> E
  E <--> DB
  E <-->|"YouTube adapter"| YT
```

## Why it is shaped this way

An interface inside YouTube's page can't show anything until YouTube has loaded, and any change to that page can break it. With two pages, ours opens at once from saved data and the design is our own. Only the YouTube adapter knows how YouTube works, so there is one place to fix.

YouTube's own player makes the sound because it handles the protection on its streams.

## The parts

**Cadence's page** draws the interface with SolidJS. It holds no truth of its own. It shows what the engine says, sends commands such as "play this", and reacts to a press immediately while it waits for confirmation. It has no access to files, cookies or the system.

**The engine** owns the queue, the current song, the library, the pages you open and search. It is plain TypeScript. It does not know that Electron exists: storage, network and the player are handed to it. That makes it testable without YouTube. It runs in Electron's main process.

**The YouTube adapter** is the only code that touches the hidden page. It has two jobs: control the player, and make requests. A small script inside the page does the work.

**Files on this Mac** have their own player, a hidden window with an `<audio>` element (`src/shell/local-player.ts`). It reads the files through `cadence-media://`, which serves only songs that are in your folders. `src/local/router.ts` gives the engine one player and makes sure that only one of the two is heard. A file's id starts with `local:`, and nothing sends such an id to YouTube.

**Ad blocking** is off until somebody turns it on. `src/youtube/ads.ts` then takes the ad instructions out of YouTube's answers before its scripts read them, and `page.ts` silences and skips any ad that still plays.

**Downloads** are queued in `src/local/downloads.ts`, one at a time. `src/shell/ytdlp.ts` fetches the official yt-dlp, checks its makers' signature and checksum and runs it with the Node inside Electron. macOS's `avconvert` tidies the file, Cadence writes the tags, and it lands in the download folder, which is one of the library's folders.

**Saved data** is a SQLite database, using the `node:sqlite` that comes with Electron. It never holds cookies, tokens, passwords or raw replies from YouTube.

**The shell** is the Electron part: windows, menus, the menu bar player, media keys and the database. It stays thin.

Every part gives the engine the same commands. A button, a menu and a media key that do the same thing send the same one.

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
  local/       music files: folders, tags, Mac playlists and which player is heard
  youtube/     the only part that knows YouTube
    index.ts     the hidden page, sign-in and requests
    page.ts      the script inside the hidden page
    player.ts    starts a song and checks that it plays
    parse.ts     turns YouTube's replies into our own shapes
  shell/       Electron
    main.ts      starts everything and joins it
    commands.ts  the commands that a page may send, and their checks
    window.ts    the window. menu.ts and menu-bar.ts are what they say
    store.ts     the database
  ui/          the interface
    client.ts    what the engine last said, and how to send a command
    parts/       one file for each screen or component
    styles/      base.css has the shared values, then one file for each area
    demo/        invented music, for `pnpm demo` and the tests
```

Keep two rules when you add code. `engine` imports none of the others, and only `youtube` knows YouTube's elements, requests and field names. Tests stand beside the code they test. Those that need the whole app are in `tests/`.

## What happens when you click a song

1. The page shows the row as selected at once and sends `play` to the engine.
2. The engine updates its queue and tells the adapter which song to play.
3. The adapter gives the hidden page the command and watches for proof: the right song, playing, with the clock moving.
4. If there is no proof after 1.5 seconds, it asks the player to start again. After 3 seconds it sends the command again. After 8 seconds it opens YouTube's page afresh and starts the song there. If the song is still silent after 14 seconds, you see an error with a way to try again.
5. About 2 seconds after the sound starts, the engine puts the next song into YouTube's queue.

Step 3 matters because YouTube can play the wrong thing without saying so: asked for a video that does not exist, it plays a different song and reports no error. Step 4 matters because the player is not always ready when it looks ready.

## The queue

Cadence's queue is the real one. YouTube's queue holds only the current song and the next, because that lets YouTube join the two without a gap.

| Situation               | Rule                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| You click a song        | Load it directly, remove what follows it in YouTube's queue, then add Cadence's next song |
| Any song starts         | Compare it with the one Cadence expected. If it is wrong, load the right one at once      |
| Nothing comes next      | Cadence stops, repeats, or asks YouTube for radio songs and puts them in its own queue    |
| You change what is next | Replace it at once. In the last few seconds, being right matters more than having no gap  |
| A song cannot play      | Mark it, say why, go to the next. Stop after three in a row                               |
| Shuffle                 | Cadence shuffles its own list. YouTube's shuffle stays off                                |
| The same song twice     | Each place in the queue has its own identity                                              |
| Launch                  | Cadence restores its own queue, never YouTube's                                           |

YouTube remembers a last queue for each account. Playing in Cadence may replace it on your other devices.

## What happens when you open a page

1. If we have it saved, it appears at once, with its scroll position.
2. If it is more than 5 minutes old, the engine asks YouTube for the current version.
3. A parser turns the reply into Cadence's own data.
4. The engine saves it and sends the page only what changed.

Offline, step 1 still works, and the page says that it is showing a saved copy.

A playlist is asked about again when it is opened, or when the window comes to the front, at most every 30 seconds. If its first part and its size are the same, that one request is all. Otherwise, or after an hour, the whole list is fetched. A like changes the saved copy of Liked Music at once, and is put on top of YouTube's own list until that has it too.

## Launch

1. The window opens with Cadence's page in the right background colour.
2. It shows the last screen, queue and song, paused, from the database.
3. The hidden YouTube page starts loading. YouTube restores its own last queue, and we wait for that to finish (or for a time limit) before giving it commands.

If you press Play before YouTube is ready, the button shows that it heard you, and the song starts when it can.

## Messages

The player reports the song, its place in it and whether it plays when something changes, and every 5 seconds as a check. The page works out the time in between, so the progress bar is smooth without constant messages.

YouTube joins songs into one long stream, so the browser's own clock keeps counting from song to song. The adapter must always use the player's clock.

Every message is checked on arrival: `commands.ts` checks what our page sends, and `youtube/index.ts` checks what YouTube's page sends. Neither page is trusted.

## Sign-in and accounts

You sign in on Google's page, in a window Cadence opens for that purpose. Cadence never sees your password. It leaves YouTube to renew the session.

Each account has its own persistent Electron session partition (the first account uses `persist:youtube`, so people updating from a single-account version stay signed in) and its own prefixed rows in a dedicated `account_saved` table in `cadence.db` for queue, playback position, listening history, recent searches and saved pages. Keeping multi-account data in `account_saved` and importing legacy single-account rows from `saved` without deleting them ensures that downgrading to an older version cannot wipe multi-account data. Settings are shared in `saved`. Only one account's hidden YouTube Music page runs at a time: switching pauses playback, stops the old hidden page and starts the new one. Removing an account deletes its session storage and its rows in `account_saved`.

An expired session can look like success: YouTube sends a normal reply containing a sign-in prompt. The adapter looks for that, and Cadence asks you to sign in again. Your queue and place are kept. If a different account signs in inside the same session, the previous account's queue and library are not shown to it.

Google can refuse sign-in from an embedded browser, and refuses one that pretends to be Chrome, so the sign-in window uses Electron's own name. Passkeys do not work in it: macOS only gives a google.com passkey to apps that Google has approved.

Electron stores the cookies unencrypted unless a build option is set. That option needs an app signed with an Apple certificate.

## Closing the window

Closing the window destroys Cadence's page and nothing else. The engine and the hidden page keep playing, and the menu bar shows the song and its controls. Opening the app again draws the page from the engine's state, which takes a fraction of a second. An interface that nobody can see still costs memory, which is why the window is not only hidden.

## When things break

| What breaks                            | What you see                         | What we do                                  |
| -------------------------------------- | ------------------------------------ | ------------------------------------------- |
| One shelf or song has an unknown shape | That item is missing                 | Leave it out and carry on                   |
| One screen's reply changes             | The saved copy, with a note          | Fix one parser                              |
| The player ignores a command           | A short wait                         | Retry, then reload the player               |
| Cadence's page freezes or crashes      | The music carries on                 | Open the page again from the engine's state |
| The hidden page crashes                | The sound stops, then returns        | Restart it at the same song and time        |
| The connection drops                   | Saved pages still work               | Retry, slower each time                     |
| The session expires                    | "Sign in again", queue kept          | As above                                    |
| YouTube changes the player itself      | Playback stops, with a clear message | Ship an update                              |

Cadence never loads new code while it runs. Whoever controlled that download would control your session.

## Safety

- Both pages run in Electron's sandbox. Only the engine side reaches files or the system.
- The hidden page can send only the messages we list.
- Only listed YouTube requests are allowed.
- Cookies stay in Electron's session. They are never written to our database, logs or diagnostics.
- `diary.log` notes when Cadence starts, quits or crashes. It stays on your computer.

## Updating

The app has no Apple certificate, so it updates itself (`src/shell/install.ts`). The `Release` workflow signs each disk image with an Ed25519 key kept as a GitHub secret. The app holds the public key in `assets/update-key.pem`.

It downloads the image, checks the signature, then checks that the app inside has the same identifier, has the expected version and passes `codesign`. It copies that app beside the running one, and swaps them as it quits. A copy that runs from a disk image, or can't write to its folder, offers the release page instead.

Replacing the key needs a release that people install by hand.
