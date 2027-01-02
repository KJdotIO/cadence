import * as Dialog from '@kobalte/core/dialog';
import {
  createEffect,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  on,
  onCleanup,
  Show,
} from 'solid-js';

import { lineAt } from '@/engine/lyrics';
import { settingsPlace } from '@/engine/places';

import { AccountAvatar, setRemovingAccount } from './accounts';
import { artAddress } from './art';
import { Discord } from './discord';
import { Downloading } from './downloading';
import { Filter, simple } from './filter';
import { Icon } from './icons';
import { Mark } from './mark';
import { Page } from './page';
import { Group, Sure, Toggle, Words } from './settings-parts';

import betaLightIcon from '../../../assets/icon/beta-light.png';
import betaIcon from '../../../assets/icon/beta.png';
import {
  accounts,
  accountsFocus,
  blocked,
  choose,
  exact,
  lyrics,
  nudge,
  player,
  say,
  send,
  session,
  settings,
  update,
  version,
} from '../client';
import { calm } from '../motion';

import type { Kept, Update } from '@/engine/types';

/** Everything on one page, in the order that people look for it. */
export function SettingsPage(): JSX.Element {
  const [query, setQuery] = createSignal('');
  const [nothing, setNothing] = createSignal(false);
  let page!: HTMLDivElement;
  // By what is on the screen, so that a new setting is found without a list.
  createEffect(() => {
    const wanted = simple(query().trim());
    let found = false;
    for (const group of page.querySelectorAll<HTMLElement>('.settings-group')) {
      const title = simple(group.querySelector('h2')!.textContent);
      let any = false;
      for (const row of group.querySelector('.settings-card')!.children) {
        const shown =
          title.includes(wanted) || simple(row.textContent).includes(wanted);
        (row as HTMLElement).hidden = !shown;
        any ||= shown;
      }
      group.hidden = !any;
      found ||= any;
    }
    setNothing(!found);
  });
  return (
    <Page
      after={70}
      id={settingsPlace}
      ready
      title="Settings"
      tools={
        <Filter
          label="Search settings"
          onValue={setQuery}
          placeholder="Search"
          value={query()}
        />
      }
    >
      <h1 class="page-title">Settings</h1>
      <div class="settings" ref={page}>
        <Show when={nothing()}>
          <p class="settings-nothing">No settings match “{query().trim()}”</p>
        </Show>
        <Look />
        <Listening />
        <Lyrics />
        <Downloading />
        <Discord />
        <Accounts />
        <Data />
        <Shortcuts />
        <About />
      </div>
    </Page>
  );
}

const looks = [
  { value: 'system', title: 'System', schemes: ['light', 'dark'] },
  { value: 'light', title: 'Light', schemes: ['light'] },
  { value: 'dark', title: 'Dark', schemes: ['dark'] },
] as const;

function Look(): JSX.Element {
  return (
    <Group title="Appearance">
      <fieldset class="looks">
        <legend class="unseen">Light or dark</legend>
        <For each={looks}>
          {(look) => (
            <label class="look">
              <input
                checked={settings().look === look.value}
                class="unseen"
                name="look"
                onChange={() => choose('look', look.value)}
                type="radio"
              />
              <span aria-hidden="true" class="look-window">
                <For each={look.schemes}>
                  {(scheme) => <Miniature scheme={scheme} />}
                </For>
              </span>
              <span>{look.title}</span>
            </label>
          )}
        </For>
      </fieldset>
      <Show when={onMac()}>
        <AppIcon />
      </Show>
      <Toggle
        about="Less blur and animation. Saves memory and battery."
        name="lighter"
        title="Reduce effects"
      />
      <Toggle
        about="Colours from the cover drift slowly in Now Playing."
        name="ambience"
        title="Moving background"
      />
      <Toggle
        about="Otherwise they’re cut short."
        name="slideTitles"
        title="Scroll long song titles"
      />
    </Group>
  );
}

const icons = [
  { value: 'dark', title: 'Black' },
  { value: 'light', title: 'White' },
] as const;

/** Cadence Beta has waves behind its mark. */
const betaIcons = { dark: betaIcon, light: betaLightIcon };

function AppIcon(): JSX.Element {
  const id = createUniqueId();
  return (
    <div aria-labelledby={id} class="settings-row" role="radiogroup">
      <span class="settings-words">
        <span id={id}>App icon</span>
        <small>Shown in the Dock.</small>
      </span>
      <For each={icons}>
        {(icon) => (
          <label class="app-icon" title={icon.title}>
            <input
              aria-label={icon.title}
              checked={settings().icon === icon.value}
              class="unseen"
              name="icon"
              onChange={() => choose('icon', icon.value)}
              type="radio"
            />
            <span aria-hidden="true" data-icon={icon.value}>
              <Show fallback={<Mark />} when={version().includes('-')}>
                <img alt="" src={betaIcons[icon.value]} />
              </Show>
            </span>
          </label>
        )}
      </For>
    </div>
  );
}

/** Cadence in small, with the cover of the song that plays. */
function Miniature(props: { scheme: 'light' | 'dark' }): JSX.Element {
  const cover = () => artAddress(player().song?.art, 60);
  return (
    <span class="miniature" style={{ 'color-scheme': props.scheme }}>
      <span class="miniature-side">
        <i />
        <i />
        <i />
      </span>
      <span class="miniature-page">
        <span class="miniature-cover">
          <Show when={cover()}>
            {(address) => <img alt="" src={address()} />}
          </Show>
        </span>
        <i />
        <i />
      </span>
      <span class="miniature-bar" />
    </span>
  );
}

function Listening(): JSX.Element {
  return (
    <Group title="Playback">
      <BlockedArtists />
      <Toggle
        about="Recently played songs come later."
        name="freshShuffle"
        title="Avoid recent songs when shuffling"
      />
      <Toggle
        about="Control music with the window closed."
        name="menuBar"
        title={`Show in ${onMac() ? 'menu bar' : 'system tray'}`}
      />
    </Group>
  );
}

const sources = [
  {
    value: 'all',
    title: 'Automatic',
    about: 'Better Lyrics first, then LRCLIB, then YouTube Music.',
  },
  {
    value: 'lrclib',
    title: 'LRCLIB',
    about: 'YouTube Music if a song is missing.',
  },
  {
    value: 'youtube',
    title: 'YouTube Music',
    about: 'Lyrics won’t follow the song.',
  },
] as const;

function Lyrics(): JSX.Element {
  const id = createUniqueId();
  return (
    <Group title="Lyrics">
      <LyricsTiming />
      <Toggle
        about="Hover to see a line, click to jump to it."
        name="seekBarWords"
        title="Show lyrics in the seek bar"
      >
        <SeekPreview on={settings().seekBarWords} />
      </Toggle>
      <div aria-labelledby={id} class="settings-choice" role="radiogroup">
        <h3 id={id}>Lyrics source</h3>
        <p>Better Lyrics and LRCLIB see the song you play.</p>
        <For each={sources}>
          {(source) => (
            <label class="settings-row">
              <input
                checked={settings().lyricsFrom === source.value}
                class="radio"
                name="lyrics"
                onChange={() => choose('lyricsFrom', source.value)}
                type="radio"
              />
              <Words about={source.about} title={source.title} />
            </label>
          )}
        </For>
      </div>
    </Group>
  );
}

/** How long each part of an invented song is, sung and instrumental in turn,
 *  beginning with an intro. */
const PARTS = [9, 27, 7, 24, 13, 20];

function SeekPreview(props: { on: boolean }): JSX.Element {
  const Parts = () => (
    <For each={PARTS}>{(size) => <i style={{ 'flex-grow': size }} />}</For>
  );
  return (
    <span
      aria-hidden="true"
      class="seek-preview"
      data-on={props.on ? '' : undefined}
    >
      <span class="seek-preview-track">
        <Parts />
      </span>
      <span class="seek-preview-track" data-played>
        <Parts />
      </span>
      <span class="seek-preview-tip">
        <b>1:34</b>
        <Show when={props.on}>
          <span>Bring me back around</span>
        </Show>
      </span>
    </span>
  );
}

const count = (many: number, one: string, more: string) =>
  `${many.toLocaleString('en-GB')} ${many === 1 ? one : more}`;

function Accounts(): JSX.Element {
  let heading: HTMLHeadingElement | undefined;
  const list = () => accounts().list;
  const activeId = () => accounts().active;
  const subtitle = (id: string, handle?: string): string | undefined => {
    if (id !== activeId()) return handle;
    const status = session() === 'signed-out' ? 'Signed out' : 'Active';
    return handle ? `${handle} · ${status}` : status;
  };
  let handledFocus = 0;
  createEffect(
    on(accountsFocus, (count) => {
      if (count === 0 || count === handledFocus) return;
      handledFocus = count;
      requestAnimationFrame(() => {
        if (!heading?.isConnected) return;
        heading.scrollIntoView({
          block: 'start',
          behavior: calm() ? 'instant' : 'smooth',
        });
        heading.focus({ preventScroll: true });
      });
    }),
  );
  // Switching from Settings removes the clicked "Switch" button. Move focus
  // to the Accounts heading so focus never falls back to document.body.
  createEffect(
    on(activeId, (_, before) => {
      if (before === undefined || !heading) return;
      queueMicrotask(() => {
        if (
          document.activeElement === document.body ||
          document.activeElement === null
        ) {
          heading?.focus({ preventScroll: true });
        }
      });
    }),
  );
  return (
    <Group headingRef={(el) => (heading = el)} title="Accounts">
      <Show
        fallback={
          <div class="settings-row">
            <Words about="Signed out" title="YouTube Music" />
            <button
              class="button settings-button"
              data-plain
              onClick={() => void send('signIn')}
              type="button"
            >
              Sign in
            </button>
          </div>
        }
        when={list().length > 0}
      >
        <For each={list()}>
          {(account) => {
            const isActive = () => account.id === activeId();
            return (
              <div class="settings-row account-row">
                <AccountAvatar account={account} size={32} />
                <Words
                  about={subtitle(account.id, account.handle)}
                  title={account.name}
                />
                <div class="account-actions">
                  <Show when={isActive() && session() === 'signed-out'}>
                    <button
                      class="button settings-button"
                      data-main
                      data-plain
                      onClick={() => void send('signIn')}
                      type="button"
                    >
                      Sign in
                    </button>
                  </Show>
                  <Show when={!isActive()}>
                    <button
                      aria-label={`Switch to ${account.name}`}
                      class="button settings-button"
                      data-plain
                      onClick={() => void send('switchAccount', account.id)}
                      type="button"
                    >
                      Switch
                    </button>
                  </Show>
                  <button
                    aria-label={`Remove ${account.name}`}
                    class="button settings-button"
                    data-plain
                    onClick={(event) =>
                      setRemovingAccount({
                        account,
                        focus: event.currentTarget,
                      })
                    }
                    type="button"
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          }}
        </For>
        <div class="settings-row">
          <Words
            about="Each account keeps its own queue, history, blocked artists and saved pages. Other settings are shared."
            title="Add another account"
          />
          <button
            class="button settings-button"
            data-plain
            onClick={() => void send('addAccount')}
            type="button"
          >
            Add account
          </button>
        </div>
      </Show>
    </Group>
  );
}

function Data(): JSX.Element {
  const [kept, setKept] = createSignal<Kept | null>(null);
  const look = async () => setKept((await send('kept')) as Kept);
  createEffect(
    on(
      () => accounts().active,
      () => void look(),
    ),
  );
  const clear = async (
    what: 'forgetHeard' | 'forgetSearches',
    done: string,
  ) => {
    await send(what);
    await look();
    say(done);
  };
  const heard = () => kept()?.heard ?? 0;
  const played = () => kept()?.played ?? 0;
  const searches = () => kept()?.searches ?? 0;
  const history = () => {
    const place = onMac() ? 'this Mac' : 'this computer';
    if (heard()) {
      return `${count(heard(), 'song', 'songs')}. Kept on ${place}.`;
    }
    // Shuffle can be told not to keep any. Home remembers what you chose.
    if (played()) {
      return `Recently played only. Kept on ${place}.`;
    }
    return 'Empty';
  };
  return (
    <Group title="Data">
      <div class="settings-row">
        <Words about={history()} title="Listening history" />
        <Sure
          again="Clear history?"
          disabled={!heard() && !played()}
          label="Clear"
          name="Clear listening history"
          onSure={() => void clear('forgetHeard', 'Listening history cleared')}
        />
      </div>
      <div class="settings-row">
        <Words
          about={searches() ? count(searches(), 'search', 'searches') : 'Empty'}
          title="Recent searches"
        />
        <Sure
          again="Clear searches?"
          disabled={!searches()}
          label="Clear"
          name="Clear recent searches"
          onSure={() => void clear('forgetSearches', 'Recent searches cleared')}
        />
      </div>
    </Group>
  );
}

const shortcuts: [string, ...string[]][] = [
  ['Play or pause', 'Space'],
  ['Skip 5 seconds', '←', '→'],
  ['Previous or next song', '⌘←', '⌘→'],
  ['Volume', '⌘↑', '⌘↓'],
  ['Search', '⌘K'],
  ['Filter this page', '⌘F'],
  ['Go back or forward', '⌘[', '⌘]'],
  ['Now Playing', '⇧⌘F'],
  ['Lyrics', '⌥⌘L'],
  ['Queue', '⌥⌘U'],
  ['Go to current song', '⌘L'],
  ['Like current song', '⇧⌘L'],
  ['Open the menu', '⌃↩'],
  ['Move a song in the queue', '⌥↑', '⌥↓'],
  ['Remove a song from the queue', '⌫'],
  ['Undo', '⌘Z'],
  ['Zoom in or out', '⌘+', '⌘−'],
];

const onMac = () => document.documentElement.dataset.platform === 'darwin';

/** Other systems write the same keys as words. */
const written = (keys: string) =>
  onMac()
    ? keys
    : keys.replace('⇧', 'Shift+').replace('⌥', 'Alt+').replace('⌘', 'Ctrl+');

function Shortcuts(): JSX.Element {
  return (
    <Group title="Shortcuts">
      <dl class="shortcuts">
        <For each={shortcuts}>
          {([what, ...keys]) => (
            <div>
              <dt>{what}</dt>
              <dd>
                <For each={keys}>{(key) => <kbd>{written(key)}</kbd>}</For>
              </dd>
            </div>
          )}
        </For>
      </dl>
    </Group>
  );
}

function About(): JSX.Element {
  return (
    <Group title="About">
      <div class="settings-row">
        <Words
          about="Free and open source. Not affiliated with YouTube or Google."
          title={`Cadence ${version()}`}
        />
        <button
          class="button settings-button"
          data-plain
          onClick={() => void send('project')}
          type="button"
        >
          View on GitHub
        </button>
      </div>
      <Show when={update()}>{(found) => <UpdateRow update={found()} />}</Show>
      <Toggle
        about={
          version().includes('-')
            ? 'Asks GitHub once an hour.'
            : 'Asks GitHub once a day.'
        }
        name="checkUpdates"
        title="Check for updates"
      />
    </Group>
  );
}

function UpdateRow(props: { update: Update }): JSX.Element {
  const command = () => {
    const { step } = props.update.install;
    if (step === 'ready') return 'restartToUpdate';
    return step === 'manual' ? 'openUpdate' : 'installUpdate';
  };
  const label = () =>
    ({
      available: 'Update',
      downloading: 'Downloading',
      verifying: 'Verifying…',
      ready: 'Restart to update',
      failed: 'Try again',
      manual: 'View release',
    })[props.update.install.step];
  const about = () => {
    const state = props.update.install;
    if (state.step === 'downloading') return `${state.percent}% downloaded`;
    if (state.step === 'verifying') return 'Verifying…';
    if (state.step === 'ready') return 'Downloaded and checked.';
    if (state.step === 'failed') return state.problem;
    if (state.step === 'manual') {
      return state.why ?? 'Download the new release from GitHub.';
    }
    return `You have ${version()}.`;
  };
  const busy = () => {
    const { step } = props.update.install;
    return step === 'downloading' || step === 'verifying';
  };
  const progress = () => {
    const state = props.update.install;
    if (state.step === 'downloading') return state.percent;
    if (state.step === 'verifying') return 100;
    return null;
  };
  return (
    <div class="settings-row">
      <div class="settings-words">
        <span>Cadence {props.update.version} is available</span>
        <small>{about()}</small>
        <Show when={progress() !== null}>
          <div
            aria-label="Update progress"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={progress() ?? 0}
            class="update-progress"
            data-verifying={
              props.update.install.step === 'verifying' ? '' : undefined
            }
            role="progressbar"
          >
            <div
              class="update-progress-fill"
              style={{ width: `${progress() ?? 0}%` }}
            />
          </div>
        </Show>
      </div>
      <button
        class="button settings-button"
        data-main
        data-plain
        disabled={busy()}
        onClick={() => void send(command())}
        type="button"
      >
        {label()}
      </button>
    </div>
  );
}

function BlockedArtists(): JSX.Element {
  let close!: HTMLButtonElement;
  const [query, setQuery] = createSignal('');
  const matches = () =>
    blocked().filter((artist) =>
      simple(artist.name).includes(simple(query().trim())),
    );
  return (
    <Dialog.Root onOpenChange={() => setQuery('')}>
      <Dialog.Trigger class="settings-row blocked-trigger">
        <Words title="Blocked artists" />
        <span>{blocked().length}</span>
        <Icon name="forward" size={16} />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay class="veil" />
        <div class="dialog-place">
          <Dialog.Content class="dialog blocked-panel" data-dark>
            <Dialog.Title class="ask-title">Blocked artists</Dialog.Title>
            <Show when={blocked().length > 8 || query()}>
              <Filter
                label="Filter blocked artists"
                onValue={setQuery}
                value={query()}
              />
            </Show>
            <div class="scroll blocked-list">
              <For
                each={matches()}
                fallback={
                  <p>
                    {blocked().length ? 'No matches' : 'No blocked artists'}
                  </p>
                }
              >
                {(artist) => (
                  <div class="settings-row">
                    <Words title={artist.name} />
                    <button
                      aria-label={`Unblock ${artist.name}`}
                      class="button settings-button"
                      data-plain
                      onClick={(event) => {
                        const row = event.currentTarget.parentElement;
                        const next =
                          row?.nextElementSibling ??
                          row?.previousElementSibling;
                        (next?.querySelector('button') ?? close).focus({
                          preventScroll: true,
                        });
                        void send('blockArtist', artist.id, artist.name, false);
                      }}
                      type="button"
                    >
                      Unblock
                    </button>
                  </div>
                )}
              </For>
            </div>
            <Dialog.CloseButton
              aria-label="Close"
              class="icon-button dialog-close"
              ref={close}
            >
              <Icon name="close" size={18} />
            </Dialog.CloseButton>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const STEP = 100;
const MOST = 2000;
const TAPS = 3;

function LyricsTiming(): JSX.Element {
  const delay = () => settings().lyricsDelay;
  const move = (by: number) =>
    choose('lyricsDelay', Math.max(-MOST, Math.min(MOST, delay() + by)));
  const value = () =>
    delay() === 0
      ? 'Not moved'
      : `${(Math.abs(delay()) / 1000).toFixed(1)} s ${delay() < 0 ? 'earlier' : 'later'}`;
  return (
    <div class="settings-row timing">
      <Words
        about="For speakers or headphones that lag. Measure it, or set it yourself."
        title="Lyrics timing"
      />
      <div class="timing-steps">
        <button
          class="button"
          data-plain
          disabled={delay() <= -MOST}
          onClick={() => move(-STEP)}
          type="button"
        >
          Earlier
        </button>
        <output aria-live="polite">{value()}</output>
        <button
          class="button"
          data-plain
          disabled={delay() >= MOST}
          onClick={() => move(STEP)}
          type="button"
        >
          Later
        </button>
      </div>
      <TimingPreview />
    </div>
  );
}

/** The line being sung now, moved as the setting says, to judge it by ear. */
function TimingPreview(): JSX.Element {
  const words = () => {
    const found = lyrics();
    return found?.status === 'synced' && found.songId === player().song?.id
      ? found.lines
      : null;
  };
  const [now, setNow] = createSignal(exact());
  const clock = setInterval(() => setNow(exact()), 80);
  onCleanup(() => clearInterval(clock));

  const sung = () => now() - settings().lyricsDelay / 1000;
  // What the line was measured against, without this song's own nudge.
  const heard = () => now() - nudge() / 1000;
  const [taps, setTaps] = createSignal<number[] | null>(null);
  const next = () => words()?.find((one) => one.text && one.time > heard() - 1);
  const tap = () => {
    const at = exact() - nudge() / 1000;
    const late = (words() ?? [])
      .filter((one) => one.text)
      .map((one) => at - one.time)
      .toSorted((a, b) => Math.abs(a) - Math.abs(b))[0];
    // Too far from any line to have been meant for one.
    if (late === undefined || Math.abs(late) > 2.5) return;
    const all = [...(taps() ?? []), late];
    if (all.length < TAPS) {
      setTaps(all);
      return;
    }
    const middle = all.toSorted((a, b) => a - b)[Math.floor(TAPS / 2)];
    const ms = Math.round((middle * 1000) / STEP) * STEP;
    choose('lyricsDelay', Math.max(-MOST, Math.min(MOST, ms)));
    setTaps(null);
  };
  const index = () => lineAt(words() ?? [], sung());
  const line = (step: number) => words()?.[index() + step];
  return (
    <Show
      fallback={
        <p class="timing-preview timing-none">
          Play a song with synced lyrics to try it here.
        </p>
      }
      when={words()}
    >
      <div class="timing-preview">
        <button
          aria-label={player().status === 'playing' ? 'Pause' : 'Play'}
          class="icon-button"
          onClick={() => void send('toggle')}
          type="button"
        >
          <Icon
            name={player().status === 'playing' ? 'pause' : 'play'}
            size={16}
          />
        </button>
        <Show when={taps()}>
          {(done) => (
            <div class="timing-measure">
              <p>Press Tap as you hear this line start</p>
              <p data-now>{next()?.text ?? '♪'}</p>
              <p>
                {done().length} of {TAPS}
              </p>
            </div>
          )}
        </Show>
        <div aria-hidden="true" hidden={!!taps()}>
          <Show
            fallback={<p data-now>♪</p>}
            when={line(0)?.text ? line(0) : null}
          >
            {(current) => (
              <p data-now>
                <Show fallback={current().text} when={current().words}>
                  <For each={current().words}>
                    {(word) => (
                      <span data-sung={word.time <= sung() ? '' : undefined}>
                        {word.text}
                      </span>
                    )}
                  </For>
                </Show>
              </p>
            )}
          </Show>
          <p>{line(1)?.text || '♪'}</p>
        </div>
        <Show
          fallback={
            <button
              class="button"
              data-plain
              onClick={() => setTaps([])}
              type="button"
            >
              Measure
            </button>
          }
          when={taps()}
        >
          <button
            class="button"
            disabled={player().status !== 'playing'}
            onClick={tap}
            type="button"
          >
            Tap
          </button>
          <button
            class="button"
            data-plain
            onClick={() => setTaps(null)}
            type="button"
          >
            Cancel
          </button>
        </Show>
      </div>
    </Show>
  );
}
