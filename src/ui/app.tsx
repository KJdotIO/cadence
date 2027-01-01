import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  Match,
  on,
  onCleanup,
  Show,
  Switch,
} from 'solid-js';

import { isLocal } from '@/engine/local';
import {
  homePlace,
  type Place,
  readPlace,
  settingsPlace,
  macPlace,
} from '@/engine/places';

import {
  accounts,
  dismiss,
  editing,
  generation,
  isLiked,
  known,
  library,
  onShell,
  openSearch,
  panel,
  type Panel,
  place,
  local,
  offline,
  player,
  position,
  queue,
  seek,
  send,
  session,
  setPanel,
  settings,
  show,
  step,
  update,
} from './client';
import { RemoveAccount, setRemovingAccount } from './parts/accounts';
import { AddSongs } from './parts/add-songs';
import { AlbumPage } from './parts/album';
import { ArtistPage } from './parts/artist';
import { Bar } from './parts/bar';
import { DetailsForm } from './parts/details';
import { DownloadsPage } from './parts/downloads';
import { FolderDrop } from './parts/drop';
import { ExplorePage, MoodPage } from './parts/explore';
import { GridPage } from './parts/grid';
import { HomePage, PodcastsPage } from './parts/home';
import { Icon } from './parts/icons';
import { LibraryPage } from './parts/library';
import { LocalPage } from './parts/local';
import { MacDialogs } from './parts/mac-dialogs';
import { menuKeys, Menus } from './parts/menus';
import { NowPlaying } from './parts/now-playing';
import { toHeading } from './parts/page';
import { PlaylistPage } from './parts/playlist';
import { DeletePlaylist, PlaylistForm } from './parts/playlist-form';
import { SearchPage } from './parts/search';
import { SettingsPage } from './parts/settings';
import { Sidebar } from './parts/sidebar';
import { Toast } from './parts/toast';
import { Welcome } from './parts/welcome';

/** A little longer than the sidebar takes to fold. */
const FOLD = 400;

export function App(): JSX.Element {
  let barArt: HTMLElement | undefined;
  const [room, setRoom] = createSignal(false);
  /** It stays while it leaves. */
  const [present, setPresent] = createSignal(false);
  const [still, setStill] = createSignal(false);
  const [reveal, setReveal] = createSignal(0);

  const where = createMemo(() => {
    const id = place();
    return id === null ? null : { ...readPlace(id), place: id };
  });

  // When there is no page to come back to.
  createEffect(() => {
    if (!place()) show(homePlace);
  });

  /** Where the keyboard was before Now Playing opened. */
  let before: Element | null = null;
  const openRoom = (which: Panel = panel(), quick = false) => {
    if (!player().song) return;
    before = document.querySelector(':focus-visible');
    // Together: a room that appears before it is open would start by leaving.
    batch(() => {
      setStill(quick);
      setPanel(which);
      setPresent(true);
      setRoom(true);
    });
  };
  const closeRoom = (quick = false) => {
    setStill(quick);
    setRoom(false);
  };

  createEffect(
    on(room, (open, was) => {
      if (open || !was) return;
      const to = before?.isConnected ? before : document.querySelector('.rows');
      if (to instanceof HTMLElement) to.focus({ preventScroll: true });
    }),
  );

  createEffect(
    on(
      () => player().song === null,
      (none) => none && closeRoom(true),
    ),
  );
  // A window is at least 760 pixels wide, so anything narrower is a window that
  // somebody has zoomed in.
  const narrow = window.matchMedia('(width < 760px)');
  const [zoomed, setZoomed] = createSignal(narrow.matches);
  const measure = () => setZoomed(narrow.matches);
  narrow.addEventListener('change', measure);
  onCleanup(() => narrow.removeEventListener('change', measure));
  let folding: ReturnType<typeof setTimeout> | undefined;
  createEffect(() => {
    const { documentElement: root } = document;
    root.toggleAttribute('data-lighter', settings().lighter);
    // Without words there is no choosing.
    const slim = !editing() && (settings().slimSidebar || zoomed());
    root.toggleAttribute('data-editing', editing());
    if (root.hasAttribute('data-slim') === slim) return;
    root.toggleAttribute('data-slim', slim);
    root.setAttribute('data-folding', '');
    clearTimeout(folding);
    folding = setTimeout(() => root.removeAttribute('data-folding'), FOLD);
  });

  onCleanup(
    onShell((event) => {
      if (event.type === 'step') step(event.by);
      else if (event.type === 'go') {
        closeRoom(true);
        const to = readPlace(event.place);
        if (to.kind === 'search' && !to.query) openSearch();
        else show(event.place);
      } else if (event.type === 'remove-account') {
        const { active, list } = accounts();
        const target = list.find((one) => one.id === active);
        if (target) {
          closeRoom(true);
          setRemovingAccount({
            account: target,
            focus: document.activeElement,
          });
        }
      }
      if (event.type !== 'show') return;
      const wanted = event.panel === 'art' ? panel() : event.panel;
      // The same shortcut closes what it opened.
      if (room() && panel() === wanted) closeRoom(true);
      else if (room()) setPanel(wanted);
      else openRoom(wanted, true);
    }),
  );

  const keys = (event: KeyboardEvent) => {
    const { target } = event;
    const command = event.metaKey || event.ctrlKey;
    // These work from anywhere, also while typing.
    const key = event.key.toLowerCase();
    if (command && ['k', '[', ']', ','].includes(key)) {
      event.preventDefault();
      closeRoom(true);
      if (key === 'k') openSearch();
      else if (key === ',') show(settingsPlace);
      else step(key === '[' ? -1 : 1);
      return;
    }
    if (target instanceof HTMLInputElement) return;
    // An open menu or dialog has the keyboard to itself, but a menu has no use
    // for shortcuts. It is still open for a moment after you choose something.
    const busy = command ? '[role="dialog"]' : '[role="menu"], [role="dialog"]';
    if ((target as Element).closest?.(busy)) return;
    if (menuKeys(event, target as Element)) return;
    // A menu can be open before it has the keyboard, and it takes Escape then.
    if (event.key === 'Escape' && event.defaultPrevented) return;
    if (event.key === 'Escape' && room()) closeRoom(true);
    else if (event.key === ' ' && !(target instanceof HTMLButtonElement)) {
      void send('toggle');
    } else if (command && key === 'z' && !event.shiftKey) {
      void send('undo');
      dismiss();
    } else if (command && key === 'l') {
      const { song } = player();
      if (!song || event.altKey) return;
      if (event.shiftKey) void send('like', song.id, !isLiked(song));
      else {
        const source = queue().source?.id;
        // Radio has no page of its own.
        if (!source || source.startsWith('radio/') || isLocal(source)) return;
        closeRoom(true);
        show(
          source === 'mac' || source.startsWith('mac:')
            ? macPlace(source === 'mac' ? undefined : source)
            : source,
        );
        setReveal((count) => count + 1);
      }
    } else if (command || event.altKey) return;
    else if (event.key === 'ArrowLeft') seek(position() - 5);
    else if (event.key === 'ArrowRight') seek(position() + 5);
    else return;
    event.preventDefault();
  };
  window.addEventListener('keydown', keys);
  onCleanup(() => window.removeEventListener('keydown', keys));

  // The buttons on the side of a mouse.
  const side = (event: MouseEvent) => {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    if (!room()) step(event.button === 3 ? -1 : 1);
  };
  window.addEventListener('mouseup', side);
  onCleanup(() => window.removeEventListener('mouseup', side));

  // Auto-hide custom scrollbars like macOS: reveal while scrolling (and for a
  // second after) or when the pointer is near the right edge of a .scroll area.
  const scrollTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
  let nearScroll: Element | null = null;
  const clearNear = () => {
    nearScroll?.removeAttribute('data-scroll-near');
    nearScroll = null;
  };
  const onAnyScroll = (event: Event) => {
    const el = event.target;
    if (!(el instanceof HTMLElement) || !el.classList.contains('scroll')) {
      return;
    }
    el.setAttribute('data-scrolling', '');
    clearTimeout(scrollTimers.get(el));
    scrollTimers.set(
      el,
      setTimeout(() => {
        el.removeAttribute('data-scrolling');
        scrollTimers.delete(el);
      }, 1000),
    );
  };
  const onPointerMove = (event: PointerEvent) => {
    const el = (event.target as Element | null)?.closest('.scroll');
    if (el instanceof HTMLElement && el.scrollHeight > el.clientHeight) {
      const dist = el.getBoundingClientRect().right - event.clientX;
      if (dist >= 0 && dist <= 24) {
        if (nearScroll !== el) {
          clearNear();
          nearScroll = el;
          el.setAttribute('data-scroll-near', '');
        }
        return;
      }
    }
    clearNear();
  };
  document.addEventListener('scroll', onAnyScroll, {
    capture: true,
    passive: true,
  });
  document.addEventListener('pointermove', onPointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', clearNear);
  onCleanup(() => {
    document.removeEventListener('scroll', onAnyScroll, true);
    document.removeEventListener('pointermove', onPointerMove);
    document.documentElement.removeEventListener('pointerleave', clearNear);
    clearNear();
  });

  // Space presses the focused button. After a click that is a surprise: people
  // expect it to pause the music. So a click does not keep the focus. Somebody
  // who came there with the keyboard does.
  const release = () =>
    queueMicrotask(() => {
      const focused = document.activeElement as HTMLElement | null;
      if (focused?.closest('[role="dialog"], [role="alertdialog"]')) return;
      if (
        focused?.matches(
          ':is(button, [type="checkbox"], [type="radio"]):not(:focus-visible)',
        )
      ) {
        focused.blur();
      }
    });

  /** Somebody who was signed out still has what is playing and what is saved. */
  const hasMusic = () => {
    const { playlists, albums, artists } = library();
    return (
      player().song !== null ||
      local().folders.length + local().playlists.length > 0 ||
      playlists.length + albums.length + artists.length > 0
    );
  };
  const pendingUpdate = () => {
    const found = update();
    return session() !== 'signed-out' && found && !found.dismissed
      ? found
      : null;
  };

  return (
    <Show when={known()}>
      <Show
        fallback={<Welcome />}
        when={
          session() !== 'signed-out' || hasMusic() || accounts().list.length > 0
        }
      >
        <div
          class="app"
          data-offline={offline() ? '' : undefined}
          inert={room()}
          onClick={release}
        >
          <button class="button skip" onClick={() => toHeading()} type="button">
            Skip to content
          </button>
          <Sidebar open={place()} />
          <Pages reveal={reveal()} where={where()} />
        </div>
        <Bar
          artRef={(element) => (barArt = element)}
          away={room()}
          onOpen={openRoom}
        />
        <Show when={present()}>
          <NowPlaying
            onClose={() => closeRoom()}
            onGone={() => setPresent(false)}
            open={room()}
            origin={() => barArt}
            panel={panel()}
            setPanel={setPanel}
            still={still()}
          />
        </Show>
        <Show when={session() === 'signed-out'}>
          <div class="again" role="alert">
            <span>
              YouTube Music has signed you out. Your queue is still here.
            </span>
            <button
              class="button"
              data-main
              data-plain
              onClick={() => void send('signIn')}
              type="button"
            >
              Sign in again
            </button>
          </div>
        </Show>
        <Show when={pendingUpdate()}>
          {(available) => (
            <div class="again update-notice" role="status">
              <span>Cadence {available().version} is available.</span>
              <button
                class="button"
                data-main
                data-plain
                onClick={() => {
                  // Progress and the restart are in Settings.
                  if (available().install.step === 'manual') {
                    void send('openUpdate');
                    return;
                  }
                  void send('installUpdate');
                  show(settingsPlace);
                }}
                type="button"
              >
                {available().install.step === 'manual'
                  ? 'View release'
                  : 'Update'}
              </button>
              <button
                aria-label="Dismiss update notice"
                class="icon-button"
                onClick={() => void send('dismissUpdate')}
                title="Dismiss"
                type="button"
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
        </Show>
        <Menus />
        <AddSongs />
        <PlaylistForm />
        <DeletePlaylist />
        <RemoveAccount />
      </Show>
      <DetailsForm />
      <MacDialogs />
      <Toast />
      <FolderDrop />
    </Show>
  );
}

/** The open page. Account-specific pages remount on account switch so search
 *  text, suggestions and Home state never leak across accounts. Settings stays
 *  mounted so switching accounts from Settings keeps focus and scroll intact. */
function Pages(props: {
  where: (Place & { place: string }) | null;
  reveal: number;
}): JSX.Element {
  const only = (kind: Place['kind']) =>
    props.where?.kind === kind ? props.where.place : undefined;
  return (
    <Show
      fallback={
        <Show keyed when={generation() + 1}>
          <Switch>
            <Match when={props.where?.kind === 'library' && props.where}>
              {(at) => <LibraryPage id={at().place} part={at().part} />}
            </Match>
            <Match when={only('playlist')}>
              {(id) => <PlaylistPage id={id()} reveal={props.reveal} />}
            </Match>
            <Match when={only('downloads')}>
              <DownloadsPage />
            </Match>
            <Match keyed when={only('mac')}>
              {(id) => {
                const place = readPlace(id);
                return (
                  <LocalPage
                    id={id}
                    list={place.kind === 'mac' ? place.list : null}
                  />
                );
              }}
            </Match>
            <Match when={only('podcasts')}>
              <PodcastsPage />
            </Match>
            <Match when={only('home')}>
              <HomePage />
            </Match>
            <Match when={only('explore')}>
              <ExplorePage />
            </Match>
            <Match keyed when={only('mood')}>
              {(id) => <MoodPage id={id} />}
            </Match>
            <Match when={only('search')}>
              {(id) => <SearchPage id={id()} />}
            </Match>
            <Match keyed when={only('album')}>
              {(id) => <AlbumPage id={id} />}
            </Match>
            <Match keyed when={only('artist')}>
              {(id) => <ArtistPage id={id} />}
            </Match>
            <Match keyed when={only('grid')}>
              {(id) => {
                const place = readPlace(id);
                return (
                  <GridPage
                    id={id}
                    title={place.kind === 'grid' ? place.title : ''}
                  />
                );
              }}
            </Match>
          </Switch>
        </Show>
      }
      when={props.where?.kind === 'settings'}
    >
      <SettingsPage />
    </Show>
  );
}
