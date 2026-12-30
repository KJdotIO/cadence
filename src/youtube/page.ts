/**
 * Runs inside YouTube Music's own page, so it must stand alone: no imports,
 * nothing from outside the function. The adapter sends its source text there.
 */

/* oxlint-disable typescript/no-explicit-any, typescript/no-unsafe-assignment, typescript/no-unsafe-member-access, typescript/no-unsafe-call, typescript/no-unsafe-return, typescript/no-unsafe-argument */

type Reading = {
  stalled?: boolean;
  speed?: number;
  id: string;
  playing: boolean;
  position: number;
  duration: number;
};

export type PageMessage =
  | { type: 'reading'; reading: Reading }
  | { type: 'ended' }
  | { type: 'media'; action: string; time?: number }
  /** For the diary: an ad that reached the player, and how long it lasted. */
  | { type: 'ad-played'; seconds: number; lasted: number }
  /** For the diary: ad instructions that never reached it. */
  | { type: 'ad-removed'; via: string };

export type PageApi = {
  ready: () => { ready: boolean; signedIn: boolean; account: string };
  request: (path: string, body: object) => Promise<unknown>;
  /** Sends a cover, and gives the name that a playlist can use it by. */
  upload: (jpeg: string) => Promise<string>;
  load: (id: string, at: number) => void;
  skip: () => void;
  read: () => Reading & { refused: boolean; ad: boolean };
  prepare: (id: string | null) => Promise<void>;
  resume: () => void;
  pause: () => void;
  speed: (rate: number) => void;
  seek: (seconds: number) => void;
  volume: (percent: number) => void;
  loop: (on: boolean) => void;
};

export function install(): void {
  const page = window as any;
  if (page.cadence) return;

  const post = (message: PageMessage) =>
    window.postMessage({ cadence: message }, window.location.origin);
  const find = (selector: string) => document.querySelector<any>(selector);
  const app = () => find('ytmusic-app');
  let found: any;
  const player = () =>
    found?.isConnected ? found : (found = find('#movie_player'));
  const queue = () => find('#queue');
  const items = (): any[] =>
    queue()?.queue?.store?.store?.getState?.()?.queue?.items ?? [];
  const renderer = (item: any) =>
    item.playlistPanelVideoRenderer ??
    item.playlistPanelVideoWrapperRenderer?.primaryRenderer
      ?.playlistPanelVideoRenderer;
  const selected = () => items().findIndex((item) => renderer(item)?.selected);

  let loop = false;
  /** Something is lined up, so the player may run into it. */
  let lined = false;
  /** Counts what is lined up, so that a late answer cannot replace it. */
  let lining = 0;
  let level = 100;
  let before: Reading | null = null;
  let last: Reading | null = null;
  let sent = 0;
  let restored = 0;

  /** How long YouTube says a song is, before anything of it has arrived. */
  let told = { id: '', length: 0 };
  const lengthOf = (id: string): number => {
    const about = player()?.getPlayerResponse?.()?.videoDetails;
    if (about?.videoId === id) {
      told = { id, length: Number(about.lengthSeconds) || 0 };
    }
    // YouTube joins songs into one stream, and the start of the next one can
    // be counted as part of this one.
    const length = player()?.getDuration?.() ?? 0;
    const known = told.id === id ? told.length : 0;
    return known > 0 && length > known + 1 ? known : length;
  };

  // The player's own clock, because the video element's clock runs on from
  // song to song.
  const read = (): Reading => {
    const id = player()?.getVideoData?.()?.video_id ?? '';
    return {
      id,
      playing: player()?.getPlayerState?.() === 1,
      position: player()?.getCurrentTime?.() ?? 0,
      duration: lengthOf(id),
      speed: player()?.getPlaybackRate?.() ?? 1,
    };
  };

  /** The player's own element that was silenced here, to be undone. */
  let silenced: any = null;
  const adShowing = (): boolean =>
    player()?.classList?.contains('ad-showing') === true;
  let began: number | null = null;
  let long = 0;
  /** Times each ad, so that the diary can say what got through. */
  const note = (ad: boolean) => {
    if (ad) {
      began ??= performance.now();
      const length = find('video')?.duration;
      if (Number.isFinite(length)) long = Math.round(length);
    } else if (began !== null) {
      const lasted = Math.round(performance.now() - began);
      post({ type: 'ad-played', seconds: long, lasted });
      began = null;
      long = 0;
    }
  };

  /** An ad that got through is silenced and run to its end. Only with ad
   *  blocking on. Says whether one is playing. */
  const passAd = (): boolean => {
    if (!page.cadenceBlockAds) return false;
    const ad = adShowing();
    note(ad);
    // The element that the player plays through, and no other on the page.
    const video = ad ? player()?.querySelector?.('video') : null;
    if (video) {
      if (!video.muted) {
        video.muted = true;
        silenced = video;
      }
      if (Number.isFinite(video.duration)) video.currentTime = video.duration;
      find('.ytp-ad-skip-button, .ytp-skip-ad-button')?.click();
    } else if (!ad && silenced) {
      silenced.muted = false;
      silenced = null;
    }
    return ad;
  };

  /** The player and the element it plays through, once they are watched. */
  let watched: unknown;
  let heard: unknown;
  /** The moment an ad starts, not at the next look. */
  const watchForAds = () => {
    if (!page.cadenceBlockAds || !page.MutationObserver) return;
    const one = player();
    if (one && one !== watched) {
      watched = one;
      new page.MutationObserver(passAd).observe(one, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }
    const video = one?.querySelector?.('video');
    if (video?.addEventListener && video !== heard) {
      heard = video;
      // Its length, which is where to jump to, can come after the ad starts.
      for (const event of ['durationchange', 'playing']) {
        video.addEventListener(event, passAd);
      }
    }
  };

  /** Cadence wants sound. Nothing else may make the page play: it brings back
   *  its last song when it loads, and picks up again when the network does. */
  let wanted = false;

  // Count only consecutive observations. Never charge a sleep or a busy
  // renderer to the player.
  let checked = 0;
  let still = 0;
  const look = () => {
    watchForAds();
    // An ad is not a song: nothing is said about it.
    if (passAd() || adShowing()) {
      still = 0;
      return;
    }
    if (!wanted && player()?.getPlayerState?.() === 1) player().pauseVideo?.();
    const now = read();
    const time = performance.now();
    const gap = time - checked;
    checked = time;
    const buffering = wanted && player()?.getPlayerState?.() === 3;
    if (
      wanted &&
      (now.playing || buffering) &&
      now.id &&
      before?.id === now.id &&
      before.position === now.position &&
      (!now.duration || now.position < now.duration - 2) &&
      gap < 1500 &&
      !player()?.querySelector?.('video')?.seeking
    ) {
      still += gap;
    } else still = 0;
    if (!now.id) return;
    // Keep Pause available during a buffer. Startup still requires state 1.
    if (buffering && before?.playing) now.playing = true;
    if (still >= 10_000) {
      now.stalled = true;
      still = 0;
    }
    // It has run into the song that was lined up, so nothing is any more.
    if (
      before &&
      (before.id !== now.id ||
        (now.position < 2 && before.position > before.duration - 3))
    ) {
      lined = false;
    }
    // It can be a little shorter than YouTube says.
    const over = before?.playing && player().getPlayerState() === 0;
    before = now;
    const left = now.duration - now.position;
    const ends = now.duration > 5 && ((now.playing && left < 0.35) || over);
    if (ends && (loop || !lined)) {
      if (loop) player().seekTo(0, true);
      else {
        player().pauseVideo();
        post({ type: 'ended' });
      }
    }
    const expected =
      last && last.playing
        ? last.position + ((time - sent) * (last.speed ?? 1)) / 1000
        : last?.position;
    const changed =
      !last ||
      last.id !== now.id ||
      last.playing !== now.playing ||
      last.speed !== now.speed ||
      last.duration !== now.duration ||
      Math.abs((expected ?? 0) - now.position) > 0.3;
    if (now.stalled || changed || time - sent > 5000) {
      last = now;
      sent = time;
      post({ type: 'reading', reading: now });
    }
  };

  // Five looks a second while something plays or is about to, one otherwise.
  let quick = 0;
  let timer = 0;
  const keepLooking = () => {
    try {
      look();
    } finally {
      // Also after an error: YouTube's player may be busy changing.
      const wait = before?.playing || performance.now() < quick ? 200 : 1000;
      timer = window.setTimeout(keepLooking, wait);
    }
  };
  const wake = () => {
    still = 0;
    quick = performance.now() + 15_000;
    clearTimeout(timer);
    timer = window.setTimeout(keepLooking, 100);
  };
  keepLooking();

  // YouTube asks "are you still listening?" when nobody touches the page.
  setInterval(() => {
    page._lact = Date.now();
  }, 60_000);

  // Media keys go to Cadence's queue. YouTube still fills in the song details
  // that the system shows.
  const session = navigator.mediaSession;
  const handle = session.setActionHandler.bind(session);
  session.setActionHandler = () => undefined;
  for (const action of [
    'play',
    'pause',
    'previoustrack',
    'nexttrack',
    'seekto',
  ] as const) {
    handle(action, (details) =>
      post({ type: 'media', action, time: details.seekTime }),
    );
  }

  /** Leaves only the current song: Cadence has the real queue, and played songs
   *  would pile up here for as long as the music plays. */
  const trim = () => {
    for (let i = items().length - 1; i >= 0; i--) {
      if (i !== selected()) {
        queue().dispatch({ type: 'REMOVE_ITEM', payload: i });
      }
    }
  };

  const api: PageApi = {
    ready: () => {
      const loaded = Boolean(
        app()?.networkManager && player()?.loadVideoById && queue()?.dispatch,
      );
      if (loaded && restored === 0) restored = performance.now();
      // YouTube puts back its last queue and then its last song. A command
      // sent before that would be overwritten.
      const settled =
        (items().length > 0 && read().id !== '') ||
        performance.now() - restored > 2500;
      return {
        ready: loaded && settled,
        signedIn: Boolean(page.ytcfg?.get?.('LOGGED_IN')),
        account: String(page.ytcfg?.get?.('DATASYNC_ID') ?? ''),
      };
    },
    request: (path, body) => app().networkManager.fetch(path, body),
    upload: async (jpeg) => {
      const bytes = Uint8Array.from(atob(jpeg), (one) => one.charCodeAt(0));
      const start = await fetch(
        '/playlist_image_upload/playlist_custom_thumbnail',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
            'X-Goog-Upload-Command': 'start',
            'X-Goog-Upload-Protocol': 'resumable',
            'X-Goog-Upload-Header-Content-Length': String(bytes.length),
          },
        },
      );
      const address = start.headers.get('X-Goog-Upload-URL');
      if (!address) throw new Error('YouTube does not take the cover');
      const sent = await fetch(address, {
        method: 'POST',
        headers: {
          'X-Goog-Upload-Command': 'upload, finalize',
          'X-Goog-Upload-Offset': '0',
        },
        body: bytes,
      });
      const { encryptedBlobId } = await sent.json();
      if (!encryptedBlobId) throw new Error('The cover did not arrive');
      return encryptedBlobId;
    },
    load: (id, at) => {
      wanted = true;
      wake();
      lined = false;
      lining++;
      player().loadVideoById(id, at);
      player().setVolume(level);
    },
    skip: () => {
      wanted = true;
      wake();
      find('.next-button.ytmusic-player-bar').click();
    },
    read: () => {
      const status = player()?.getPlayerResponse?.()?.playabilityStatus?.status;
      return {
        ...read(),
        refused: Boolean(status) && status !== 'OK',
        ad: adShowing(),
      };
    },
    prepare: async (id) => {
      const mine = ++lining;
      trim();
      if (!id) {
        lined = false;
        return;
      }
      const { queue: state } = queue().queue.store.store.getState();
      const reply = await api.request('/music/get_queue', {
        queueContextParams: state.queueContextParams,
        queueInsertPosition: 'INSERT_AFTER_CURRENT_VIDEO',
        videoIds: [id],
      });
      const added = (reply as any).queueDatas
        .map((data: any) => data.content)
        .filter((item: any) => renderer(item)?.videoId === id);
      if (mine !== lining || added.length === 0) {
        throw new Error('Not lined up');
      }
      trim();
      queue().dispatch({
        type: 'ADD_ITEMS',
        payload: {
          nextQueueItemId:
            queue().queue.store.store.getState().queue.nextQueueItemId,
          index: selected() + 1,
          items: added,
          shuffleEnabled: false,
          shouldAssignIds: true,
        },
      });
      lined = true;
    },
    resume: () => {
      wanted = true;
      wake();
      player().playVideo();
    },
    pause: () => {
      wanted = false;
      player().pauseVideo();
    },
    speed: (rate) => player()?.setPlaybackRate?.(rate),
    seek: (seconds) => {
      wake();
      player().seekTo(seconds, true);
    },
    volume: (percent) => {
      level = percent;
      player().setVolume(percent);
      if (percent > 0) player().unMute?.();
    },
    loop: (on) => {
      loop = on;
    },
  };
  page.cadence = api;
}
