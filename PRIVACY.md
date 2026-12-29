# Privacy

Cadence has no tracking and no server of its own. YouTube still sees what you play, as it does on its website.

## What stays on your Mac

Everything is in `~/Library/Application Support/Cadence`.

- `cadence.db` holds your settings, your queue and where you left off, your listening history, your recent searches, and saved copies of pages and lyrics. It also holds a scrambled form (a SHA-256 hash) of your YouTube account's identifier, to tell one account from another.
- `diary.log` notes when Cadence starts, quits or crashes. It starts again when it passes 100 KB, and it's never sent anywhere.
- Your YouTube sign-in is kept in cookies, as in a web browser. They aren't encrypted, because Electron can only do that in an app signed with an Apple certificate.

You can clear your listening history and recent searches in Settings. Signing out removes your sign-in, queue and history.

## What Cadence contacts

- YouTube Music plays the music and provides your library, search, pages and pictures. Cadence runs it in a hidden window.
- Google opens in its own window when you sign in. Cadence doesn't read your password.
- Better Lyrics (`api.betterlyrics.org`) receives the title, first artist, album and length of a song when Cadence looks for its lyrics.
- LRCLIB (`lrclib.net`) receives the title and first artist if Better Lyrics doesn't have the song.
- Discord receives what you're playing if you turn that on in Settings. It's off by default, and you choose what it shows. Cadence passes this to the Discord app on your Mac, which sends it on.
- GitHub (`api.github.com`) is asked once a day whether a newer release of Cadence is available. It receives no account details, no identifiers and no cookies. You can turn this off in Settings.

The lyrics services receive no account details and no cookies. To stop using them, set the lyrics source to YouTube Music in Settings.
