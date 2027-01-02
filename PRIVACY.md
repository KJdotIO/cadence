# Privacy

## What stays on your Mac

Everything is in `~/Library/Application Support/Cadence`.

- `cadence.db` holds your shared settings and, for each account:
  - profile details: name, handle, picture and a SHA-256 hash of its YouTube identifier
  - playback state: your queue, where you left off, listening history, unfinished episodes and podcast speed
  - preferences and cache: blocked artists, recent searches, lyrics timing adjustments, and saved copies of pages and lyrics
- `cadence.db` also keeps an index of the local music folders you add and your Mac playlists, shared across accounts on this Mac. Your audio files stay in place and are modified only when you edit their details.
- `diary.log` notes when Cadence starts, quits or crashes, and how playing went: how long a song took to find, whether YouTube refused it, and that a play reached your history. It names no song. It starts again when it passes 100 KB.
- Each account's YouTube sign-in is kept in cookies in its own browser session, as in a web browser. They aren't encrypted, because Electron can only do that in an app signed with an Apple certificate.

Blocking an artist only affects recommendations and radio on this Mac. Cadence doesn't send the block to YouTube.

You can clear an account's listening history and recent searches in Settings. Removing an account deletes its sign-in, queue, history, recent searches and saved pages.

## What Cadence contacts

- YouTube Music provides your library, search, pages and pictures, with your sign-in. What you play is added to your YouTube history.
- YouTube provides the sound, and the picture when you watch a video in Now Playing. Cadence asks for them without your sign-in, as a new visitor. For a song that YouTube refuses that way, such as one with an age limit, yt-dlp fetches it, on the same terms as a download.
- Google opens in its own window when you sign in. Cadence doesn't read your password.
- Better Lyrics (`api.betterlyrics.org`) receives the title, first artist, album and length of a song when Cadence looks for its lyrics.
- LRCLIB (`lrclib.net`) receives the title and first artist if Better Lyrics doesn't have the song.
- YouTube receives your downloads' requests from yt-dlp, the program that fetches them. It goes without your sign-in unless you turn on Use my account for downloads, which hands yt-dlp your YouTube cookies for that download. Changing account turns it off again. Cadence gets yt-dlp from its releases on GitHub, checking for a newer one at most once a day when you download.
- When you paste a link into Search, the service it belongs to (YouTube, Spotify, SoundCloud or Apple) is asked what it points to, without any sign-in. For the last three, Cadence then searches YouTube Music for that title and artist.
- Discord receives what you're playing if you turn that on in Settings. It's off by default, and you choose what it shows. Cadence passes this to the Discord app on your Mac, which sends it on.
- GitHub (`api.github.com`) is asked whether a newer release of Cadence is available, when Cadence opens and then once a day. Cadence Beta asks once an hour. You can turn this off in Settings. If you choose to update, the new release is downloaded from GitHub and checked against Cadence's signing key before it's installed.

For a song from your own files, the lyrics services receive the same details, unless the file carries its own lyrics. Discord receives its title and artists only.

To stop using the lyrics services, set the lyrics source to YouTube Music in Settings.
