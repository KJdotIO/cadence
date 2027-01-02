# Contributing

## Report a fault

[Open an issue](https://github.com/KJdotIO/cadence/issues/new/choose) and fill in the form. Say whether the same thing goes wrong on music.youtube.com.

If you found a security problem, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Set up

You need macOS, Node.js 22 or later, and pnpm 12 or later.

```sh
git clone https://github.com/KJdotIO/cadence.git
cd cadence
pnpm install
pnpm dev
```

`pnpm demo` opens the interface in a browser with invented music, so you can work on screens without a YouTube account.

## Checks to pass

Run both before you open a pull request:

```sh
pnpm check
pnpm test:app
```

`pnpm check` runs `pnpm lint`, `pnpm format:check`, `pnpm typecheck` and `pnpm test`. `pnpm test:app` builds the app and runs Playwright tests in `tests/`. `pnpm format` formats `src` and `tests` with `oxfmt`.

`pnpm memory` checks that the interface stays within its memory limits.

CI runs `pnpm check` on `macos-latest` for every pull request and push to `main`. It doesn't run `pnpm test:app`, which is slow there, so run it yourself before you open a pull request. A full release runs both. Every release also runs `pnpm test:images` to check signed macOS disk images.

## Releases

A version change in `package.json` publishes a release when it reaches `main`. A beta version also publishes from the `beta` branch. See [AGENTS.md](AGENTS.md#releases) for how to number it.

## How the code is arranged

- `src/engine` holds the queue, playback, library, search, settings, activity and lyrics rules. It has no Electron or UI imports.
- `src/local` owns local music folders, file tags, Mac playlists, downloads, and routing local copies in place of YouTube streams.
- `src/youtube` is the only folder that knows how YouTube Music works.
- `src/shell` owns Electron windows, menus, the menu bar player, SQLite storage, lyrics requests and Discord IPC.
- `src/ui` draws every screen with SolidJS.
- `tests/` holds Playwright tests that run against the built app.

See [docs/architecture.md](docs/architecture.md) for how the parts fit together, and [docs/performance.md](docs/performance.md) before you change something that moves, repeats or keeps data.
