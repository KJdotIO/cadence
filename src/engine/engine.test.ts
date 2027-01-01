import { expect, test } from '@playwright/test';

import {
  albumCard,
  list,
  longList,
  pass,
  playing,
  queued,
  row,
  settle,
  setUp,
  song,
  useClock,
} from './test-kit';

useClock();

// The queue and the player

test('skips songs that cannot be played when it builds the queue', async () => {
  const { engine } = await playing();
  const { queue } = engine.snapshot();
  expect(queue.entries.map((entry) => entry.song.id)).toEqual(['a', 'b', 'd']);
});

test('plays a sorted playlist in the order on the screen', async () => {
  const { engine } = await playing();
  engine.pages.sort('p', 'title', true);
  await engine.playList('p', 'key-b', false);
  expect(queued(engine)).toBe('dba');
  await engine.next();
  expect(engine.snapshot().player.song?.id).toBe('a');
});

test('puts it right when the player chooses its own song', async () => {
  const { engine, report, calls } = await playing();
  report('something-else', 0.1);
  await settle();
  expect(calls.at(-1)).toBe('play b');
  expect(engine.snapshot().player.song?.id).toBe('b');
});

test('learns from the player whether its song has a picture', async () => {
  const { engine } = await playing();
  expect(engine.snapshot().player.hasVideo).toBe(false);
  engine.report({
    id: 'a',
    playing: true,
    position: 1,
    duration: 100,
    video: true,
  });
  expect(engine.snapshot().player.hasVideo).toBe(true);
  await engine.next();
  expect(engine.snapshot().player.hasVideo).toBe(false);
});

test('stops at the end instead of playing a suggestion', async () => {
  const { engine, report, calls } = await playing();
  await engine.playList('p', 'key-d', false);
  report('something-else', 0.1);
  const { player } = engine.snapshot();
  expect(calls.at(-1)).toBe('pause');
  expect(player.status).toBe('paused');
  expect(player.song?.id).toBe('d');
});

test('tries the next song when one will not play', async () => {
  const { engine, events } = await playing({ refuse: ['a'] });
  expect(engine.snapshot().player.song?.id).toBe('b');
  expect(engine.snapshot().player.status).toBe('playing');
  expect(events).toContainEqual({
    type: 'notice',
    text: 'a couldn’t be played',
    undo: false,
  });
});

test('stops when nothing will play, whatever YouTube plays instead', async () => {
  const { engine, calls, report, events } = await playing({
    refuse: ['a', 'b', 'd'],
  });
  expect(engine.snapshot().player.status).toBe('error');
  expect(queued(engine)).toBe('abd');
  // One message for all, and not the name of a song that is not in the bar.
  expect(events.findLast((event) => event.type === 'notice')).toMatchObject({
    text: '3 songs couldn’t be played',
  });
  expect(calls.splice(0).at(-1)).toBe('pause');
  report('other', 1);
  engine.ended();
  expect(engine.snapshot().player.status).toBe('error');
  // Nothing on screen accounts for that sound, so it is stopped and no more.
  expect(calls).toEqual(['pause']);
});

test('repeating the queue goes round a last song that will not play', async () => {
  const { engine } = await playing({ refuse: ['d'] });
  engine.setRepeat('all');
  await engine.next();
  await engine.next();
  expect(engine.snapshot().player).toMatchObject({
    status: 'playing',
    song: { id: 'a' },
  });
});

test('pause stops a song that is still loading, and play loads it again', async () => {
  const { engine, calls } = await playing();
  calls.length = 0;
  void engine.next();
  await engine.toggle();
  expect(engine.snapshot().player.status).toBe('paused');
  await engine.toggle();
  expect(engine.snapshot().player.status).toBe('playing');
  expect(calls).toEqual(['play b', 'pause', 'play b']);
});

test('previous restarts a song that is under way', async () => {
  const { engine, calls } = await playing();
  await engine.next();
  pass(10);
  await engine.previous();
  expect(calls.at(-1)).toBe('seek 0');
  await engine.previous();
  expect(calls.at(-1)).toBe('play a');
});

test('undo puts a removed song back, and leaves repeat as it is by then', async () => {
  const { engine } = await playing();
  engine.remove(engine.snapshot().queue.entries[1].uid);
  expect(queued(engine)).toBe('ad');
  engine.setRepeat('one');
  engine.undo();
  expect(queued(engine)).toBe('abd');
  expect(engine.snapshot().queue.repeat).toBe('one');
});

test('undo puts a moved song back, also after another message', async () => {
  const { engine } = await playing({ catalogue: { radio: async () => [] } });
  engine.move(engine.snapshot().queue.entries[2].uid, 0);
  expect(queued(engine)).toBe('adb');
  await engine.startRadio(engine.snapshot().player.song!);
  engine.undo();
  expect(queued(engine)).toBe('abd');
});

test('plays the list that was chosen last, whichever arrives first', async () => {
  for (const order of ['xy', 'yx']) {
    const lists = new Map(
      [...'xy'].map((id) => [id, Promise.withResolvers<void>()]),
    );
    const { engine, calls } = setUp({
      catalogue: {
        playlist: async (id) => {
          await lists.get(id)!.promise;
          return list(id, id);
        },
      },
    });
    engine.setSession('ready');
    const both = ['x', 'y'].map((id) => engine.playList(id, null, false));
    for (const id of order) {
      lists.get(id)!.resolve();
      await settle();
    }
    await Promise.all(both);
    expect(calls).toEqual(['play y']);
    expect(queued(engine)).toBe('y');
  }
});

test('plays an album that has not been opened yet', async () => {
  const { engine, calls } = setUp();
  engine.setSession('ready');
  await engine.playList('p', 'b', false);
  // An artist's page knows the song by its id, not by its key in the list.
  expect(calls).toEqual(['play b']);
  expect(engine.snapshot().queue.entries).toHaveLength(3);
});

test('says so when an album cannot be played', async () => {
  const { engine, events, calls } = setUp({
    catalogue: { playlist: () => Promise.reject(new Error('no')) },
  });
  engine.setSession('ready');
  await engine.playList('p', null, false);
  expect(calls).toEqual([]);
  expect(events.at(-1)).toMatchObject({
    type: 'notice',
    text: 'That didn’t load. Try again.',
  });
});

test('adds all of a long album to the queue', async () => {
  const rest = Promise.withResolvers<void>();
  const { engine } = setUp({ catalogue: longList(() => rest.promise) });
  engine.setSession('ready');
  engine.add([song('x')], true);
  const added = engine.addList('album', true);
  await settle();
  rest.resolve();
  await added;
  expect(queued(engine)).toBe('xabc');
});

test('the rest of a long list stays out of a queue that was cleared', async () => {
  const rest = Promise.withResolvers<void>();
  const { engine } = setUp({ catalogue: longList(() => rest.promise) });
  engine.setSession('ready');
  await engine.playList('p', null, false);
  engine.clearWaiting();
  rest.resolve();
  await engine.pages.refreshPlaylist('p');
  expect(queued(engine)).toBe('a');
  engine.undo();
  expect(queued(engine)).toBe('abc');
});

test('the rest of a long list joins the queue after a second try', async () => {
  let tries = 0;
  const { engine } = setUp({
    catalogue: longList(async () => {
      if (++tries === 1) throw new Error('no connection');
    }),
  });
  engine.setSession('ready');
  await engine.pages.refreshPlaylist('p');
  await engine.playList('p', null, false);
  expect(queued(engine)).toBe('ab');
  await engine.pages.refreshPlaylist('p');
  expect(queued(engine)).toBe('abc');
});

// Radio

test('follows one song with songs like it', async () => {
  const { engine, calls } = setUp();
  await engine.playSong({ ...song('s'), title: 'Slow Tide' });
  const { queue } = engine.snapshot();
  expect(calls).toEqual(['play s']);
  expect(queue.entries.map((entry) => entry.song.id)).toEqual([
    's',
    'r1',
    'r2',
  ]);
  expect(queue.source?.title).toBe('Slow Tide radio');
});

test('a song can be heard, and then the queue goes on', async () => {
  const { engine, calls } = await playing();
  await engine.hear(song('x'));
  const { queue } = engine.snapshot();
  expect(calls.filter((call) => call.startsWith('play'))).toEqual([
    'play a',
    'play x',
  ]);
  expect(queue.entries.map((entry) => entry.song.id).join('')).toBe('axbd');
  expect(queue.index).toBe(1);
  expect(queue.source?.id).toBe('p');
});

test('an episode plays on its own, with no music behind it', async () => {
  const { engine } = setUp();
  await engine.playSong({ ...song('talk'), kind: 'episode' });
  expect(queued(engine)).toEqual(['talk'].join(''));
  expect(engine.snapshot().queue.source?.id).toBe('talk');
});

test('the music that was lined up is still there after an episode', async () => {
  const { engine } = await playing();
  await engine.playSongs(
    [song('a'), song('b'), song('c')].map((one) => ({
      ...one,
      key: one.id,
      playable: true,
    })),
    'a',
    { id: 'p', title: 'P' },
    false,
  );
  await engine.playSong({ ...song('t'), kind: 'episode' });
  expect(engine.snapshot().player.song?.id).toBe('t');
  expect(queued(engine)).toBe('atbc');
  await engine.next();
  expect(engine.snapshot().player.song?.id).toBe('b');
});

test('radio from the song that plays does not start it again', async () => {
  const { engine, calls, report } = await playing();
  report('a', 40);
  const { song } = engine.snapshot().player;
  await engine.startRadio(song!);
  const { queue, player } = engine.snapshot();
  expect(calls.filter((call) => call.startsWith('play'))).toEqual(['play a']);
  expect(queue.entries.map((entry) => entry.song.id)).toEqual([
    'a',
    'r1',
    'r2',
  ]);
  expect(queue.source?.id).toBe('radio/a');
  expect(player).toMatchObject({
    status: 'playing',
    position: 40,
    uid: queue.entries[0].uid,
  });
  // And on to the radio's first song, as in any queue.
  report('a', 98);
  await engine.next();
  expect(engine.snapshot().player.song?.id).toBe('r1');
});

test('keeps the queue when a radio does not load', async () => {
  const { engine, events } = await playing({
    catalogue: {
      radio: async () => {
        throw new Error('no');
      },
    },
  });
  await engine.startRadio(engine.snapshot().player.song!);
  expect(engine.snapshot().queue.entries).toHaveLength(3);
  expect(events.at(-1)).toMatchObject({ type: 'notice', undo: false });
});

test('radio does not join a queue that has changed since', async () => {
  const radio = Promise.withResolvers<ReturnType<typeof song>[]>();
  const { engine } = await playing({
    catalogue: { radio: () => radio.promise },
  });
  const started = engine.playSong(song('s'));
  await engine.playList('p', null, false);
  radio.resolve([song('r')]);
  await started;
  expect(queued(engine)).toBe('abd');
});

test('a radio keeps what was added while it loaded', async () => {
  const radio = Promise.withResolvers<ReturnType<typeof song>[]>();
  const { engine } = await playing({
    catalogue: { radio: () => radio.promise },
  });
  const started = engine.startRadio(song('a'));
  engine.add([song('x')], false);
  radio.resolve([song('r')]);
  await started;
  expect(queued(engine)).toBe('axr');
});

// What is remembered

test('comes back paused at the same place after a restart', async () => {
  const { engine, store } = await playing();
  pass(42);
  engine.pause();
  const again = setUp({ store });
  const { player } = again.engine.snapshot();
  expect(player).toMatchObject({ status: 'paused', position: 42 });
  expect(player.song?.id).toBe('a');
  await again.engine.resume();
  expect(again.calls).toEqual(['play a 42']);
});

test('plays on from the same place after the player crashes', async () => {
  const { engine, calls } = await playing();
  pass(30);
  engine.playerLost();
  await settle();
  expect(calls.at(-1)).toBe('play a 30');
});

test('stops at a song that takes the player down twice', async () => {
  const { engine, calls } = await playing();
  pass(30);
  engine.playerLost();
  await settle();
  calls.length = 0;
  engine.playerLost();
  await settle();
  expect(calls).not.toContain('play a 30');
  expect(engine.snapshot().player).toMatchObject({
    status: 'error',
    position: 30,
  });
});

test('keeps the place in a long queue without writing it all again', async () => {
  const letters = Array.from({ length: 500 }, (_, i) => row(`song-${i}`));
  const { engine, report, store } = await playing({
    catalogue: {
      playlist: async (id) => {
        const { playlist } = list(id, '');
        return { playlist: { ...playlist, rows: letters } };
      },
    },
  });
  await engine.playList('p', 'key-song-0', false);
  let written = 0;
  const { write } = store;
  store.write = (key, value) => {
    written += JSON.stringify(value).length;
    write(key, value);
  };
  for (let at = 1; at <= 60; at++) {
    pass(1);
    report('song-0', at);
  }
  expect(written).toBeLessThan(5000);
  const { player } = setUp({ store }).engine.snapshot();
  expect(player.song?.id).toBe('song-0');
  expect(player.position).toBeGreaterThan(50);
});

test('starts empty when the saved queue is not a queue', () => {
  const { store } = setUp();
  store.write('playing', { queue: { version: 2 }, position: 10 });
  expect(setUp({ store }).engine.snapshot().player.status).toBe('idle');
});

test('counts a song as heard after thirty seconds, for a fresh shuffle', async () => {
  const { engine, report } = await playing();
  const listen = (id: string, to: number) => {
    pass(to - engine.snapshot().player.position);
    report(id, to);
  };
  listen('a', 29);
  expect(engine.kept().heard).toBe(0);
  listen('a', 30);
  expect(engine.kept().heard).toBe(1);
  engine.forgetHeard();
  expect(engine.kept().heard).toBe(0);
  engine.set('freshShuffle', false);
  await engine.next();
  listen('b', 40);
  expect(engine.kept().heard).toBe(0);
});

test('remembers what was played, the song now playing first', async () => {
  const { engine } = await playing();
  await engine.playSong(song('x'));
  await engine.playList('p', null, false);
  const kinds = () => engine.played().map(({ kind, id }) => [kind, id]);
  expect(kinds()).toEqual([
    ['song', 'a'],
    ['playlist', 'p'],
    ['song', 'x'],
  ]);
  expect(engine.played()[2].song).toMatchObject({ id: 'x', playable: true });

  // The next song of a list leads, and the list stays right behind it.
  await engine.next();
  expect(kinds()).toEqual([
    ['song', 'b'],
    ['playlist', 'p'],
    ['song', 'a'],
    ['song', 'x'],
  ]);
  expect(engine.kept().played).toBe(4);
  engine.forgetHeard();
  expect(engine.played()).toEqual([]);
});

test('keeps settings through a restart and another account', async () => {
  const { engine, store, events } = await playing();
  engine.set('look', 'light');
  engine.set('look', 'purple');
  engine.set('constructor', true);
  expect(events.at(-1)).toMatchObject({ settings: { look: 'light' } });
  engine.setVolume(35);
  engine.forget();
  const { settings, player } = setUp({ store }).engine.snapshot();
  expect(player.volume).toBe(35);
  expect(settings).toMatchObject({ look: 'light', menuBar: true });
  expect(Object.keys(settings)).not.toContain('constructor');
});

test('tells a new page of YouTube how loud it is', async () => {
  const levels: number[] = [];
  const { engine } = await playing({
    player: { volume: (level) => void levels.push(level) },
  });
  engine.setMuted(true);
  engine.playerLost();
  levels.length = 0;
  engine.setSession('ready');
  expect(levels).toEqual([0]);
});

// Accounts

test('keeps the music when the sign-in runs out', async () => {
  const { engine } = await playing();
  engine.setSession('signed-out');
  expect(queued(engine)).toBe('abd');
  await engine.next();
  expect(engine.snapshot().player.song?.id).toBe('b');
});

test('another account sees nothing of this one', async () => {
  const { engine, store, events } = await playing();
  engine.forget();
  expect(events).toContainEqual({ type: 'forgotten' });
  const { queue, library, player } = engine.snapshot();
  expect(queue.entries).toEqual([]);
  expect(library.playlists).toEqual([]);
  expect(player.song).toBeNull();
  expect(store.read('playing')).toBeNull();
});

test('a late answer or an undo does not bring the old account back', async () => {
  const { engine, store } = await playing();
  engine.clearWaiting();
  const late = [engine.pages.loadLibrary(), engine.pages.refreshPlaylist('p')];
  engine.forget();
  await Promise.all(late);
  engine.undo();
  const { queue, library } = engine.snapshot();
  expect(queue.entries).toEqual([]);
  expect(library.playlists).toEqual([]);
  expect(store.read('library:playlists')).toBeNull();
  expect(store.read('playlist:p')).toBeNull();
});

test('shows the library of the next account', async () => {
  let account = 'first';
  const { engine } = setUp({
    catalogue: {
      library: async (part) => (part === 'albums' ? [albumCard(account)] : []),
    },
  });
  const albums = () => engine.snapshot().library.albums.map(({ id }) => id);
  engine.setSession('ready');
  await settle();
  expect(albums()).toEqual(['first']);
  account = 'second';
  engine.forget();
  expect(albums()).toEqual([]);
  engine.setSession('ready');
  await settle();
  expect(albums()).toEqual(['second']);
});

test('does not ask for a song of the last account', async () => {
  const asked: string[] = [];
  const timed = Promise.withResolvers<null>();
  const { engine } = await playing({
    timedLyrics: { find: () => timed.promise },
    catalogue: {
      lyrics: async (id) => {
        asked.push(id);
        return null;
      },
    },
  });
  engine.forget();
  timed.resolve(null);
  await settle();
  expect(asked).toEqual([]);
});

test('switching accounts pauses playback and keeps each account’s queue, position and history', async () => {
  const savedA = new Map<string, { value: unknown; at: number }>();
  const savedB = new Map<string, { value: unknown; at: number }>();
  const makeStore = (map: Map<string, { value: unknown; at: number }>) => ({
    read: <T>(key: string) =>
      (map.get(key) as { value: T; at: number } | undefined) ?? null,
    write: (key: string, value: unknown) =>
      void map.set(key, { value, at: Date.now() }),
    clear: () => map.clear(),
  });
  const storeA = makeStore(savedA);
  const storeB = makeStore(savedB);

  const { engine, calls, report } = await playing({ store: storeA });
  report('a', 35, true);
  engine.search.noteSearch('harbour');
  expect(engine.snapshot().player.status).toBe('playing');
  expect(engine.kept().heard).toBe(1);
  expect(engine.kept().searches).toBe(1);

  // Switch to account B: A is paused and saved, B starts empty.
  engine.switchStore(storeB, 'starting');
  expect(calls.at(-1)).toBe('pause');
  expect(engine.snapshot().player.song).toBeNull();
  expect(engine.snapshot().queue.entries).toEqual([]);
  expect(engine.kept()).toEqual({ heard: 0, played: 0, searches: 0 });

  // Play something on B and record a different search.
  engine.setSession('ready');
  await engine.playSong(song('z'));
  report('z', 50, true);
  engine.search.noteSearch('lanterns');

  // Switch back to A: A's queue, song, position, heard and searches return paused.
  engine.switchStore(storeA, 'starting');
  expect(engine.snapshot().player.status).toBe('paused');
  expect(engine.snapshot().player.song?.id).toBe('a');
  expect(engine.snapshot().player.position).toBe(35);
  expect(queued(engine)).toBe('abd');
  expect(engine.kept().heard).toBe(1);
  expect(engine.search.searches().map((one) => one.words)).toEqual(['harbour']);

  // Switch back to B: B's state is intact too.
  engine.switchStore(storeB, 'starting');
  expect(engine.snapshot().player.status).toBe('paused');
  expect(engine.snapshot().player.song?.id).toBe('z');
  expect(engine.snapshot().player.position).toBe(50);
  expect(engine.search.searches().map((one) => one.words)).toEqual([
    'lanterns',
  ]);
});

test('a late startRadio reply from the previous account does not overwrite the new account', async () => {
  const savedA = new Map<string, { value: unknown; at: number }>();
  const savedB = new Map<string, { value: unknown; at: number }>();
  const makeStore = (map: Map<string, { value: unknown; at: number }>) => ({
    read: <T>(key: string) =>
      (map.get(key) as { value: T; at: number } | undefined) ?? null,
    write: (key: string, value: unknown) =>
      void map.set(key, { value, at: Date.now() }),
    clear: () => map.clear(),
  });
  const storeA = makeStore(savedA);
  const storeB = makeStore(savedB);

  // Pre-seed B with uid 1 (the same uid A will have).
  storeB.write('playing', {
    position: 10,
    queue: {
      entries: [{ uid: 1, song: song('b1') }],
      index: 0,
      unshuffled: null,
      repeat: 'off',
      source: null,
      nextUid: 2,
    },
  });

  const lateRadio = Promise.withResolvers<ReturnType<typeof song>[]>();
  const { engine } = await playing({
    store: storeA,
    catalogue: { radio: () => lateRadio.promise },
  });
  const currentA = engine.snapshot().player.song!;
  expect(engine.snapshot().player.uid).toBe(1);

  const pending = engine.startRadio(currentA);
  engine.switchStore(storeB, 'ready');
  expect(engine.snapshot().player.uid).toBe(1);
  expect(engine.snapshot().player.song?.id).toBe('b1');

  lateRadio.resolve([song('r1'), song('r2')]);
  await pending;

  expect(queued(engine)).toBe('b1');
  expect(engine.played()).toEqual([]);
});

test('Review 3 #6: restoring a saved song loads async lyrics instead of staying on loading', async () => {
  const saved = new Map<string, { value: unknown; at: number }>();
  const store = {
    read: <T>(key: string) =>
      (saved.get(key) as { value: T; at: number } | undefined) ?? null,
    write: (key: string, value: unknown) =>
      void saved.set(key, { value, at: Date.now() }),
    clear: () => saved.clear(),
  };
  store.write('playing', {
    position: 20,
    queue: {
      entries: [{ uid: 1, song: song('s1') }],
      index: 0,
      unshuffled: null,
      repeat: 'off',
      source: null,
      nextUid: 2,
    },
  });

  const { engine } = setUp({
    store,
    timedLyrics: {
      find: async () => ({
        lines: [{ time: 1, text: 'Restored line' }],
        synced: true,
        source: 'test',
      }),
    },
  });
  await settle();
  expect(engine.snapshot().lyrics?.status).toBe('synced');
  expect(engine.snapshot().lyrics?.lines[0]?.text).toBe('Restored line');
});

// Lyrics

/** Timed lyrics of one line. */
const timed = (text: string) => ({
  lines: [{ time: 1, text }],
  synced: true,
  source: text,
});

test('asks for lyrics only where it may, and shows the last choice', async () => {
  const asked: string[] = [];
  const slow = Promise.withResolvers<ReturnType<typeof timed>>();
  const { engine } = await playing({
    catalogue: { lyrics: async () => 'From YouTube' },
    timedLyrics: {
      find: async (_, from) => {
        asked.push(from);
        return from === 'lrclib' ? slow.promise : timed(from);
      },
    },
  });
  const text = () => engine.snapshot().lyrics?.lines[0]?.text;
  await settle();
  expect(text()).toBe('all');
  engine.set('lyricsFrom', 'lrclib');
  engine.set('lyricsFrom', 'youtube');
  await settle();
  expect(text()).toBe('From YouTube');
  // The answer to the first choice comes last.
  slow.resolve(timed('lrclib'));
  await settle();
  expect(text()).toBe('From YouTube');
  expect(asked).toEqual(['all', 'lrclib']);
});

test('shows lyrics that an older version kept, when it cannot ask', async () => {
  const { engine, store } = setUp({
    timedLyrics: {
      find: async () => {
        throw new Error('offline');
      },
    },
  });
  store.write('lyrics3:o', {
    songId: 'o',
    status: 'plain',
    lines: [{ time: 0, text: 'Kept before' }],
  });
  engine.setSession('ready');
  await engine.playSong(song('o'));
  await settle();
  expect(engine.snapshot().lyrics?.lines[0]?.text).toBe('Kept before');
});

test('learns the length of a song from the player, and then finds its lyrics', async () => {
  const { engine, report, store } = setUp({
    timedLyrics: {
      find: async ({ duration }) => timed(`for ${duration} seconds`),
    },
  });
  engine.setSession('ready');
  await engine.playSong({ ...song('h'), duration: 0 });
  await settle();
  expect(engine.snapshot().lyrics?.lines).toEqual([]);
  report('h', 0.1);
  await settle();
  expect(engine.snapshot().lyrics?.lines[0].text).toBe('for 100 seconds');
  // It is still known after a restart.
  engine.pause();
  const { engine: again } = setUp({ store });
  again.seek(50);
  expect(again.snapshot().player).toMatchObject({
    duration: 100,
    position: 50,
  });
});

test('knows the length of a song from Home as soon as it plays', async () => {
  const { engine } = setUp({
    player: {
      // YouTube says it while the song loads, and then not for a while.
      play: async (id) =>
        engine.report({ id, playing: true, position: 0, duration: 180 }),
    },
  });
  engine.setSession('ready');
  await engine.playSong({ ...song('h'), duration: 0 });
  const { player, queue } = engine.snapshot();
  expect(player).toMatchObject({ status: 'playing', duration: 180 });
  expect(queue.entries[0].song.duration).toBe(180);
});

test('a song from Liked Music has its heart wherever it is played from', async () => {
  const { engine } = setUp();
  engine.setSession('ready');
  await engine.pages.refreshPlaylist('LM');
  await engine.playSong(song('b'));
  expect(engine.snapshot().player.song?.liked).toBe(true);
  await engine.playSong(song('z'));
  expect(engine.snapshot().player.song?.liked).toBeFalsy();
});

test('finds the words of a restored song once YouTube is ready', async () => {
  const { store, engine: first } = await playing();
  first.set('lyricsFrom', 'youtube');
  first.pause();
  let asked = 0;
  const lyrics = async () => {
    asked++;
    return 'La';
  };
  const { engine } = setUp({ store, catalogue: { lyrics } });
  await settle();
  expect(asked).toBe(0);
  engine.setSession('ready');
  await settle();
  expect(engine.snapshot().lyrics?.status).toBe('plain');
});

test('shows the words from YouTube until the timed ones can be reached', async () => {
  let works = false;
  const { engine } = await playing({
    catalogue: { lyrics: async () => 'La' },
    timedLyrics: {
      find: async () => {
        if (!works) throw new Error('503');
        return timed('La');
      },
    },
  });
  await settle();
  expect(engine.snapshot().lyrics?.status).toBe('plain');
  works = true;
  await engine.next();
  await engine.previous();
  await settle();
  expect(engine.snapshot().lyrics?.status).toBe('synced');
});

test('keeps lyrics when an earlier question fails later', async () => {
  const slow = Promise.withResolvers<null>();
  let asked = 0;
  const { engine } = await playing({
    timedLyrics: {
      find: async () => {
        if (asked++ === 0) return slow.promise;
        return timed('La');
      },
    },
  });
  await engine.loadLyrics(engine.snapshot().player.song!);
  slow.reject(new Error('timeout'));
  await settle();
  expect(engine.snapshot().lyrics?.status).toBe('synced');
});

// Files on this Mac

test('plays a list of files from the one chosen', async () => {
  const { engine, calls } = setUp();
  engine.setSession('ready');
  calls.length = 0;
  const files = ['local:1', 'local:2', 'local:3'].map((id) => song(id));
  await engine.playSongs(files, 'local:2', { id: 'mac', title: 'Mac' }, false);
  expect(calls).toEqual(['play local:2']);
  await engine.next();
  expect(engine.snapshot().player.song?.id).toBe('local:3');
});

test('a file plays on its own and has no radio', async () => {
  const { engine, calls, events } = setUp();
  engine.setSession('ready');
  calls.length = 0;
  await engine.playSong(song('local:1'));
  expect(calls).toEqual(['play local:1']);
  expect(engine.snapshot().queue.entries).toHaveLength(1);
  await engine.startRadio(song('local:1'));
  expect(events.at(-1)).toMatchObject({
    type: 'notice',
    text: 'There is no radio for a file on this Mac.',
  });
});

test('shows new details of the file that plays, and loads it again', async () => {
  const { engine, calls } = setUp();
  engine.setSession('ready');
  await engine.playSong(song('local:1'));
  calls.length = 0;
  engine.retag({ ...song('local:1'), title: 'Low Water' });
  await settle();
  expect(calls).toEqual(['play local:1']);
  expect(engine.snapshot().player.song?.title).toBe('Low Water');
  expect(engine.snapshot().queue.entries[0]?.song.title).toBe('Low Water');
});

test('shows the words that a file carries, without asking anyone', async () => {
  let asked = 0;
  const { engine } = setUp({
    fileLyrics: () => '[00:00.50] The harbour sleeps',
    timedLyrics: {
      find: async () => {
        asked++;
        return null;
      },
    },
  });
  engine.setSession('ready');
  await engine.playSong(song('local:1'));
  await settle();
  expect(engine.snapshot().lyrics).toMatchObject({
    status: 'synced',
    lines: [{ time: 0.5, text: 'The harbour sleeps' }],
  });
  expect(asked).toBe(0);
});

test('stops sound that starts after a pause during loading', async () => {
  const { engine, calls, report } = await playing();
  void engine.next();
  await engine.toggle();
  calls.length = 0;
  report('something-else', 1);
  expect(calls).toEqual(['pause']);
  expect(engine.snapshot().player.status).toBe('paused');
});

test('stops after this song, with the next one waiting', async () => {
  const { engine, calls, report } = await playing();
  engine.setSleep(-1);
  calls.length = 0;
  engine.ended();
  expect(calls).toEqual(['pause']);
  expect(engine.snapshot().player).toMatchObject({
    status: 'paused',
    position: 0,
    song: { id: 'b' },
  });
  expect(engine.snapshot().sleep).toBeNull();
  report('b', 3);
  expect(engine.snapshot().player.status).toBe('paused');
});

test('stops when the sleep timer runs out', async () => {
  const { engine } = await playing();
  engine.setSleep(15);
  pass(15 * 60);
  expect(engine.snapshot().player.status).toBe('paused');
  expect(engine.snapshot().sleep).toBeNull();
});

test('goes on with a long mix where it was left', async () => {
  const { engine, calls, report } = await playing();
  engine.report({ id: 'a', playing: true, position: 600, duration: 3600 });
  calls.length = 0;
  await engine.next();
  report('b', 1);
  await engine.previous();
  await engine.previous();
  expect(calls.filter((call) => call.startsWith('play a'))).toEqual([
    'play a 600',
  ]);
});

test('forgets the places in long songs with the rest of the history', async () => {
  const { engine, store } = await playing();
  engine.report({ id: 'a', playing: true, position: 600, duration: 3600 });
  engine.pause();
  engine.forgetHeard();
  // Quitting must not bring it back.
  engine.remember();
  expect(store.read('long-places')?.value).toEqual({});
});

test('leaves the next mix where it was left when it stops before it', async () => {
  const { engine, store } = await playing();
  store.write('long-places', { b: 900 });
  const next = engine.snapshot().queue.entries[1];
  next.song.duration = 3600;
  engine.setSleep(-1);
  engine.ended();
  expect(store.read('long-places')?.value).toEqual({ b: 900 });
  expect(engine.snapshot().player).toMatchObject({ position: 900 });
});

test('knows when a looked-up choice has been overtaken', async () => {
  const { engine } = await playing();
  const latest = engine.hold();
  expect(latest()).toBe(true);
  await engine.next();
  expect(latest()).toBe(false);
});

test('starts a song at the time its link gives', async () => {
  const { engine, calls } = await playing();
  calls.length = 0;
  await engine.playSong(song('x'), 90);
  expect(engine.snapshot().player.position).toBe(90);
  expect(calls[0]).toContain('90');
});

test('a stalled song retries where it stopped and waits for Retry or Skip', async () => {
  const refuse: string[] = [];
  const { engine, calls } = await playing({ refuse });
  const stopped = {
    id: 'a',
    position: 36,
    duration: 100,
    playing: true,
    stalled: true,
  };
  engine.report(stopped);
  await settle();
  expect(calls.at(-1)).toBe('play a 36');
  refuse.push('a');
  engine.setSession('offline');
  engine.report(stopped);
  await settle();
  expect(engine.snapshot().player).toMatchObject({
    status: 'error',
    error: 'You’re offline',
    position: 36,
  });
  expect(queued(engine)).toBe('abd');
  engine.setSession('ready');
  await engine.toggle();
  expect(engine.snapshot().player.error).toBe('Can’t play this');
  expect(calls.at(-2)).toBe('play a 36');
  await engine.next();
  expect(calls.at(-1)).toBe('play b');
});

test('a block follows the account, preserves manual picks and filters radio by credit', async () => {
  const pick = { ...song('a'), artists: ['Oda'], artistIds: ['UC1'] };
  const other = { ...pick, id: 'b', artistIds: ['UC2'] };
  const duet = {
    ...pick,
    id: 'c',
    artists: ['Z', 'New name'],
    artistIds: [null, 'UC1'],
  };
  const unlinked = { ...song('d'), artists: ['oda'] };
  const { engine, store } = await playing({
    catalogue: { radio: async () => [duet, other, unlinked] },
  });
  engine.blockArtist('UC1', 'Oda', true);
  expect(queued(engine)).toBe('abd');
  await engine.playSong(pick);
  expect(queued(engine)).toBe('ab');
  engine.add([duet], true);
  engine.blockArtist('UC2', 'Oda', true);
  expect(queued(engine)).toBe('ac');
  const second = setUp().store;
  engine.switchStore(second);
  expect(engine.snapshot().blocked).toEqual([]);
  engine.switchStore(store);
  expect(engine.snapshot().blocked).toHaveLength(2);
  engine.blockArtist('UC1', 'Oda', false);
  await engine.playSong(pick);
  expect(queued(engine)).toBe('ac');
});

test('playlist suggestions leave out blocked artists', async () => {
  const { engine } = await playing({
    catalogue: {
      playlistRadio: async () => [
        { ...song('x'), artists: ['Oda'] },
        song('y'),
      ],
    },
  });
  engine.blockArtist(null, 'Oda', true);
  expect((await engine.pages.offers('p')).songs.map((item) => item.id)).toEqual(
    ['y'],
  );
});

test('even a short episode resumes in the first and last minute and remembers its speed', async () => {
  const rates: number[] = [];
  const episode = { ...song('talk'), kind: 'episode' as const, duration: 47 };
  const kit = setUp({ player: { speed: (rate) => void rates.push(rate) } });
  const { engine, store } = kit;
  await engine.playSong(episode);
  engine.setPodcastSpeed(1.5);
  pass(4);
  engine.pause();
  expect(engine.snapshot().episodes[0].position).toBe(6);
  expect(engine.played()[0].kind).toBe('episode');
  expect(rates).toEqual([1, 1.5]);
  engine.add([song('tune')], true);
  await engine.next();
  expect(engine.snapshot().player.speed).toBe(1);
  engine.setPodcastSpeed(2);
  expect(rates).toEqual([1, 1.5]);
  const restored = setUp({
    store,
    player: { speed: (rate) => void rates.push(rate) },
  });
  await restored.engine.playSong(episode);
  expect(restored.calls).toContain('play talk 6');
  expect(rates.at(-1)).toBe(1.5);
  restored.engine.seek(44);
  restored.engine.pause();
  expect(restored.engine.snapshot().episodes[0].position).toBe(44);
  await restored.engine.startAgain(episode);
  expect(restored.calls.at(-1)).toBe('play talk');
  expect(restored.engine.snapshot().episodes).toEqual([]);
  pass(4);
  restored.engine.markPlayed('talk');
  restored.engine.pause();
  expect(restored.engine.snapshot().episodes).toEqual([]);
});

test('episode completion and clearing listening history both clear progress', async () => {
  const { engine } = setUp();
  const talk = { ...song('talk'), kind: 'episode' as const };
  await engine.playSong(talk);
  pass(5);
  engine.remember();
  expect(engine.snapshot().episodes).toHaveLength(1);
  engine.ended();
  await settle();
  expect(engine.snapshot().episodes).toEqual([]);
  await engine.playSong(talk);
  pass(5);
  engine.pause();
  engine.forgetHeard();
  engine.remember();
  expect(engine.snapshot().episodes).toEqual([]);
});

test('a downloaded episode shares progress with the same recording on YouTube', async () => {
  const talk = { ...song('talk'), kind: 'episode' as const };
  const { engine, calls } = setUp({ origin: () => talk });
  await engine.playSong(talk);
  engine.seek(21);
  await engine.playSong(song('local:1'));
  expect(calls.at(-1)).toBe('play local:1 21');
  expect(engine.snapshot().player.song?.kind).toBe('episode');
  engine.seek(43);
  await engine.playSong(talk);
  expect(calls.at(-1)).toBe('play talk 43');
  expect(engine.snapshot().episodes).toHaveLength(1);
});

test('lyrics timing is shared, bounded and independent of the song', async () => {
  const { engine, store } = setUp();
  engine.set('lyricsDelay', -300);
  await engine.playSong(song('a'));
  await engine.playSong(song('b'));
  engine.set('lyricsDelay', 2100);
  engine.set('lyricsDelay', '200');
  expect(setUp({ store }).engine.snapshot().settings.lyricsDelay).toBe(-300);
  engine.set('lyricsDelay', 0);
  expect(engine.snapshot().settings.lyricsDelay).toBe(0);
});

test('Fresh Shuffle can pick the last page first and keeps every playable row once', async () => {
  const last = Promise.withResolvers<void>();
  const songs = Array.from({ length: 2000 }, (_, i) => row(`song-${i}`));
  songs[555].playable = false;
  const { engine, calls, store } = setUp({
    catalogue: {
      playlist: async (id) => ({
        playlist: {
          id,
          title: 'All songs',
          rows: songs.slice(0, 100),
          partial: true,
        },
        more: '100',
      }),
      more: async (token) => {
        const from = Number(token);
        if (from === 1900) await last.promise;
        return {
          rows: songs.slice(from, from + 100),
          more: from < 1900 ? String(from + 100) : undefined,
        };
      },
    },
  });
  engine.setSession('ready');
  engine.set('freshShuffle', true);
  store.write(
    'heard',
    songs.slice(0, 100).map((one) => one.id),
  );
  const wanted = songs.filter((one) => one.playable).map((one) => one.id);
  // Give every candidate the same draw: swap the first and last entries.
  const random = Math.random;
  let draw = 0;
  try {
    Math.random = () => (draw++ % (wanted.length - 1) === 0 ? 0 : 0.99999);
    const started = engine.playList('p', null, true);
    await settle();
    expect(engine.pages.playlist('p')?.rows).toHaveLength(1900);
    last.resolve();
    await started;
    await settle();
    expect(calls[0]).toBe('play song-1999');
    const { queue } = engine.snapshot();
    expect(queue.entries).toHaveLength(wanted.length);
    expect(new Set(queue.entries.map(({ song }) => song.id)).size).toBe(
      wanted.length,
    );
    expect(queue.unshuffled?.map(({ song }) => song.id)).toEqual(wanted);
  } finally {
    Math.random = random;
    last.resolve();
  }
});

test('a later pick wins while a full shuffle loads, and an explicit row starts immediately', async () => {
  const rest = Promise.withResolvers<void>();
  const { engine, calls } = setUp({ catalogue: longList(() => rest.promise) });
  engine.setSession('ready');
  const loading = engine.playList('p', null, true);
  await settle();
  expect(calls).toEqual([]);
  await engine.playList('p', 'key-b', true);
  expect(calls).toEqual(['play b']);
  rest.resolve();
  await loading;
  expect(calls).toEqual(['play b']);
  expect(engine.snapshot().queue.entries).toHaveLength(3);
});

test('a failed last page still shuffles the songs that arrived', async () => {
  const { engine, calls } = setUp({
    catalogue: longList(async () => {
      throw new Error('offline');
    }),
  });
  engine.setSession('ready');
  engine.set('freshShuffle', true);
  await engine.playList('p', null, true);
  expect(calls).toHaveLength(1);
});

test('a song that freezes twice in one place stops instead of looping', async () => {
  const { engine, calls } = await playing();
  const stopped = {
    id: 'a',
    position: 36,
    duration: 100,
    playing: true,
    stalled: true,
  };
  engine.report(stopped);
  await settle();
  engine.report({ ...stopped, stalled: false });
  engine.report(stopped);
  await settle();
  expect(engine.snapshot().player).toMatchObject({
    status: 'error',
    error: 'Can’t play this',
    position: 36,
  });
  expect(calls.filter((call) => call === 'play a 36')).toHaveLength(1);
  expect(queued(engine)).toBe('abd');
});

test('Fresh Shuffle starts with what it has when a long list is slow', async () => {
  const rest = Promise.withResolvers<void>();
  const { engine, calls } = setUp({ catalogue: longList(() => rest.promise) });
  engine.setSession('ready');
  engine.set('freshShuffle', true);
  const started = engine.playList('p', null, true);
  await settle();
  expect(calls).toEqual([]);
  pass(2.5);
  await started;
  expect(calls).toHaveLength(1);
  rest.resolve();
  await settle();
});

test('refreshes old automatic lyrics before using the new cache', async () => {
  const { engine, store } = setUp({
    timedLyrics: { find: async () => timed('Fresh') },
  });
  store.write('lyrics4:a', {
    songId: 'a',
    status: 'synced',
    lines: [{ time: 1, text: 'Old' }],
  });
  await engine.playSong(song('a'));
  await settle();
  expect(engine.snapshot().lyrics?.lines[0]?.text).toBe('Fresh');
  expect(store.read('lyrics6:a')).not.toBeNull();
});
