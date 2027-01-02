import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  Show,
} from 'solid-js';

import {
  downloadsPlace,
  explorePlace,
  macPlace,
  settingsPlace,
} from '@/engine/places';
import { readRest, type Side, type SidePage } from '@/engine/sidebar';

import { AccountSwitcher } from './accounts';
import { Art } from './art';
import { Bars } from './bars';
import { Icon, type IconName } from './icons';
import { cardMenu, pageMenu, placeMenu, sidebarMenu } from './menus';
import { PlaceIcon } from './place-icon';
import { setForming } from './playlist-form';
import { createReorder, type Reorder } from './reorder';
import { takes, toMac, toYouTube } from './song-drag';

import {
  back,
  offline,
  accounts,
  arrange,
  arranged,
  editing,
  isSaved,
  library,
  openSearch,
  player,
  queue,
  send,
  session,
  setEditing,
  show,
  side,
  local,
  downloads,
  update,
} from '../client';
import { calm, spring } from '../motion';

import type { Card } from '@/engine/types';

/** From the top of a row to the top of the next one, as in the styles. */
const PAGE_STEP = 43;
const CARD_STEP = 51;
/** How long the pointer rests on something before its tip shows, unless there
 *  is no other way to read what it is. */
const REST = 450;
/** The rest of a library can be long, so it is drawn as somebody gets there. */
const SOME = 60;

const ICONS: Record<SidePage, IconName> = {
  home: 'home',
  explore: 'explore',
  podcasts: 'podcasts',
  library: 'library',
};

const isOpen = (id: SidePage, open: string | null): boolean =>
  open === id ||
  open?.startsWith(`${id}/`) === true ||
  (id === explorePlace && open?.startsWith('mood/') === true);

function Place(props: {
  icon: IconName;
  name: string;
  /** The keys that do the same. */
  hint?: string;
  tip?: string;
  slimTip?: string;
  dot?: 'always' | 'slim';
  open: boolean;
  onOpen: (event: MouseEvent) => void;
  onMenu?: (event: MouseEvent) => void;
  /** It is of no use without a connection. */
  net?: boolean;
}): JSX.Element {
  return (
    <button
      aria-current={props.open ? 'page' : undefined}
      class="place"
      data-hint={props.hint}
      data-menu-of
      data-net={props.net ? '' : undefined}
      data-slim-tip={props.slimTip}
      data-tip={props.tip ?? ''}
      onClick={(event) => props.onOpen(event)}
      onContextMenu={(event) => props.onMenu?.(event)}
      type="button"
    >
      <span class="place-icon" data-icon={props.icon}>
        <PlaceIcon name={props.icon} />
        <Show when={props.dot}>
          {(mode) => (
            <span
              aria-hidden="true"
              class="side-update-dot"
              data-mode={mode()}
            />
          )}
        </Show>
      </span>
      <span class="clip">{props.name}</span>
    </button>
  );
}

/** Quiet Restart pill above the sidebar footer once an update is verified. */
function SidebarUpdate(): JSX.Element {
  const ready = () => {
    const found = update();
    return found && !found.dismissed && found.install.step === 'ready'
      ? found
      : null;
  };
  return (
    <Show when={ready()}>
      {(found) => (
        <div class="sidebar-update" role="status">
          <span class="clip">Cadence {found().version} ready</span>
          <button
            class="button sidebar-update-restart"
            data-main
            data-plain
            onClick={() => void send('restartToUpdate')}
            type="button"
          >
            Restart
          </button>
          <button
            aria-label="Dismiss update notice"
            class="icon-button sidebar-update-dismiss"
            onClick={() => void send('dismissUpdate')}
            title="Dismiss"
            type="button"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
    </Show>
  );
}

/** Says that the network is gone, and then that it is back. */
function Network(): JSX.Element {
  return (
    <p
      aria-live="polite"
      class="network"
      data-back={!offline() && back() ? '' : undefined}
      data-off={offline() ? '' : undefined}
    >
      <Show when={offline() || back()}>
        <span>{offline() ? 'You’re offline' : 'Back online'}</span>
      </Show>
    </p>
  );
}

/** Something that can be moved, and taken out while the sidebar is edited. */
function Row(props: {
  one: { id: string; title: string };
  index: number;
  reorder: Reorder;
  /** Moves it up or down with the keyboard. */
  onStep: (by: number) => void;
  onRemove: (event: MouseEvent) => void;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div
      class="side-row"
      data-key={props.one.id}
      data-lifted={props.reorder.state(props.index)}
      data-moving={props.reorder.lift() ? '' : undefined}
      onKeyDown={(event) => {
        const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!by || !event.altKey || event.metaKey) return;
        event.preventDefault();
        event.stopPropagation();
        props.onStep(by);
      }}
      onPointerDown={(event) => props.reorder.press(event, props.index)}
      style={{ transform: `translateY(${props.reorder.shift(props.index)}px)` }}
    >
      {props.children}
      <Show when={editing()}>
        <button
          aria-label={`Remove ${props.one.title}`}
          class="icon-button side-edit"
          data-tip="Remove"
          onClick={(event) => props.onRemove(event)}
          onPointerDown={(event) => event.stopPropagation()}
          type="button"
        >
          <Icon name="minus" size={16} />
        </button>
        {/* The whole row can be dragged. This shows that it can. */}
        <span aria-hidden="true" class="side-grip">
          <Icon name="grip" size={16} />
        </span>
      </Show>
    </div>
  );
}

/** Something that can be put in the sidebar. */
function Spare(props: {
  one: { id: string; title: string };
  onAdd: (event: MouseEvent) => void;
  children: JSX.Element;
}): JSX.Element {
  return (
    <button
      aria-label={`Add ${props.one.title}`}
      class="side-row side-spare"
      data-key={props.one.id}
      onClick={(event) => props.onAdd(event)}
      type="button"
    >
      {props.children}
      <span class="side-edit">
        <Icon name="plus" size={16} />
      </span>
    </button>
  );
}

/** You know which are yours, so only somebody else's name helps. */
const below = (card: Card): string | undefined => {
  if (card.own) return card.about?.split(' · ').at(-1);
  return card.kind === 'artist' ? 'Artist' : card.about;
};

function Words(props: { card: Card }): JSX.Element {
  return (
    <>
      <Art
        art={props.card.art}
        lazy
        playlist={props.card.kind === 'playlist' ? props.card.id : undefined}
        size={36}
      />
      <span class="place-words">
        <span class="clip">{props.card.title}</span>
        <span class="clip">{below(props.card)}</span>
      </span>
    </>
  );
}

function List(props: {
  list: Card;
  open: boolean;
  onOpen: (event: MouseEvent) => void;
}): JSX.Element {
  const list = () => props.list;
  const on = () => queue().source?.id === list().id && player().song !== null;
  return (
    <button
      aria-current={props.open ? 'page' : undefined}
      class="place"
      data-list
      data-menu-of
      data-on={on() ? '' : undefined}
      data-round={list().kind === 'artist' ? '' : undefined}
      data-tip
      onClick={(event) => props.onOpen(event)}
      onContextMenu={(event) => cardMenu(event, list(), true)}
      type="button"
      {...takes(list().own ? toYouTube(list().id) : null)}
    >
      <Words card={list()} />
      <Show when={on()}>
        <Bars moving={player().status === 'playing'} />
      </Show>
    </button>
  );
}

function ListBones(): JSX.Element {
  return (
    <div class="bones">
      <For each={[96, 64, 120, 80, 104]}>
        {(width) => (
          <div class="place" data-list>
            <div class="art" style={{ width: '36px', height: '36px' }} />
            <div class="bone" style={{ width: `${width}px`, height: '11px' }} />
          </div>
        )}
      </For>
    </div>
  );
}

/** What the pointer or the keyboard is on. */
type Tip = { words: string[]; hint?: string; top: number; left: number };

/** Its own tips, because the system's are slow to come. Folded they have the
 *  names, and otherwise what is cut off and which keys do the same. */
const readTip = (on: HTMLElement): Tip | null => {
  const slim = document.documentElement.hasAttribute('data-slim');
  const { tip, slimTip, hint } = on.dataset;
  const lines = [...on.querySelectorAll('.clip')];
  const cut = lines.some((line) => line.scrollWidth > line.clientWidth);
  const resolvedTip = slim && slimTip ? slimTip : tip;
  if (!slim && !resolvedTip && !hint && !cut) return null;
  const words = resolvedTip
    ? [resolvedTip]
    : lines.map((line) => line.textContent.trim()).filter(Boolean);
  const { top, height } = on.getBoundingClientRect();
  const { right } = on.closest('.sidebar')!.getBoundingClientRect();
  return { words, hint, top: top + height / 2, left: right - (slim ? 6 : 0) };
};

export function Sidebar(props: { open: string | null }): JSX.Element {
  let nav!: HTMLElement;
  let scroller!: HTMLDivElement;
  const pages = () => side().pages;
  const cards = () => side().cards;
  const rest = createMemo<Side>(() =>
    editing() ? readRest(library()) : { pages: [], cards: [] },
  );
  const [most, setMost] = createSignal(SOME);
  createEffect(on(editing, () => setMost(SOME)));

  const [tip, setTip] = createSignal<Tip | null>(null);
  let resting: ReturnType<typeof setTimeout> | undefined;
  const noTip = () => {
    clearTimeout(resting);
    setTip(null);
  };
  onCleanup(noTip);
  const point = (event: Event) => {
    const { target } = event;
    clearTimeout(resting);
    const over =
      target instanceof Element &&
      (event.type !== 'focusin' || target.matches(':focus-visible')) &&
      target.closest<HTMLElement>('[data-tip]');
    const next = over && !lifted() ? readTip(over) : null;
    const slim = document.documentElement.hasAttribute('data-slim');
    // After the first one, the others come at once.
    if (!next || slim || tip()) setTip(next);
    else resting = setTimeout(() => setTip(next), REST);
  };

  const pageOrder = createReorder({
    step: PAGE_STEP,
    first: () => 0,
    last: () => pages().length - 1,
    drop: (from, to) => arrange(pages(), from, to),
  });
  const cardOrder = createReorder({
    step: CARD_STEP,
    first: () => 0,
    last: () => cards().length - 1,
    scroller: () => scroller,
    drop: (from, to) => arrange(cards(), from, to),
  });
  const lifted = () => (pageOrder.lift() ?? cardOrder.lift()) !== null;
  createEffect(() => lifted() && noTip());

  /** What the keyboard was on, when it is about to move or go. */
  let follow: { key: string; edit: boolean } | null = null;
  const step = (
    all: { id: string; title: string }[],
    from: number,
    by: number,
  ) => {
    const to = from + by;
    if (to < 0 || to >= all.length) return;
    const edit = document.activeElement?.classList.contains('side-edit');
    follow = { key: all[from].id, edit: edit ?? false };
    arrange(all, from, to);
  };
  /** The keyboard goes on to the next row, because this one leaves. */
  const leave = (
    event: MouseEvent,
    all: { id: string }[],
    index: number,
    change: () => void,
  ) => {
    const next = all[index + 1] ?? all[index - 1];
    if (event.detail === 0 && next) follow = { key: next.id, edit: true };
    noTip();
    change();
  };
  /** A click after a drag is only letting go. */
  const opens = (order: Reorder, open: () => void) => (event: MouseEvent) => {
    if (event.detail === 0 || !order.dragged()) open();
  };

  /** Where everything was, so that it can move over for what is new. */
  let tops = new Map<string, number>();
  createEffect(
    on([side, rest], ([now], before) => {
      // What was dragged is drawn in its new place already.
      const dropped = lifted();
      if (now !== before?.[0]) {
        pageOrder.letGo();
        cardOrder.letGo();
      }
      const all = [...nav.querySelectorAll<HTMLElement>('[data-key]')];
      const places = all.map(
        (one) => [one.dataset.key!, one.offsetTop] as const,
      );
      const fresh = places.filter(([key]) => !tops.has(key)).length;
      const { snap: duration, curve: easing } = spring;
      // A whole list that comes in does not need to be followed.
      if (!calm() && !dropped && tops.size > 0 && fresh < 3) {
        for (const [i, [key, top]] of places.entries()) {
          const before = tops.get(key);
          if (before === undefined) {
            all[i].animate(
              { opacity: [0, 1] },
              { duration: 200, delay: 80, fill: 'backwards' },
            );
          } else if (before !== top) {
            const from = `translateY(${before - top}px)`;
            all[i].animate({ transform: [from, 'none'] }, { duration, easing });
          }
        }
      }
      tops = new Map(places);
      if (!follow) return;
      const { key, edit } = follow;
      follow = null;
      const row = all.find((one) => one.dataset.key === key);
      const to = row?.querySelector<HTMLElement>(
        edit ? '.side-edit' : '.place',
      );
      (to ?? row)?.focus();
    }),
  );
  const waiting = () =>
    library().status.playlists === 'loading' && session() !== 'offline';

  let editButton: HTMLButtonElement | undefined;
  const done = (keys: boolean) => {
    setEditing(false);
    scroller.scrollTo({ top: 0 });
    if (keys) editButton?.focus();
  };
  const pin = (card: Card, onto: boolean) => {
    // What the library does not have would be gone, so there is a way back.
    const quiet = onto || isSaved(card.id);
    void send('pin', { ...card }, onto, quiet);
  };
  return (
    <nav
      aria-label="Main"
      class="sidebar"
      onClick={noTip}
      onContextMenu={(event) => !editing() && sidebarMenu(event)}
      onFocusIn={point}
      onFocusOut={noTip}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !editing()) return;
        event.stopPropagation();
        done(true);
      }}
      onPointerLeave={noTip}
      onPointerOver={point}
      onWheel={noTip}
      ref={nav}
    >
      <p class="unseen" role="status">
        {arranged()}
      </p>
      <div class="sidebar-top drag" />
      <div class="sidebar-main">
        <Place
          hint="⌘K"
          icon="search"
          name="Search"
          net
          onOpen={openSearch}
          open={props.open?.startsWith('search/') ?? false}
        />
        <For each={pages()}>
          {(page, index) => (
            <Row
              index={index()}
              one={page}
              onRemove={(event) =>
                leave(event, pages(), index(), () => {
                  void send('pinPage', page.id, false, true);
                })
              }
              onStep={(by) => step(pages(), index(), by)}
              reorder={pageOrder}
            >
              <Place
                icon={ICONS[page.id]}
                name={page.title}
                net={page.id !== 'library'}
                onMenu={(event) => placeMenu(event, page.id)}
                onOpen={opens(pageOrder, () => show(page.id))}
                open={isOpen(page.id, props.open)}
              />
            </Row>
          )}
        </For>
        <Place
          icon="mac"
          name="On this Mac"
          onOpen={() => show(macPlace())}
          // A Mac playlist has its own row below.
          open={props.open === macPlace()}
        />
        <Show
          when={
            Object.keys(downloads().saved).length > 0 ||
            downloads().pending.length > 0 ||
            downloads().failed.length > 0
          }
        >
          <Place
            icon="download"
            name="Downloads"
            onOpen={() => show(downloadsPlace)}
            open={props.open === downloadsPlace}
          />
        </Show>
        <For each={rest().pages}>
          {(page) => (
            <Spare
              onAdd={() => void send('pinPage', page.id, true, true)}
              one={page}
            >
              <span class="place">
                <span class="place-icon">
                  <PlaceIcon name={ICONS[page.id]} />
                </span>
                <span class="clip">{page.title}</span>
              </span>
            </Spare>
          )}
        </For>
      </div>
      <div
        class="sidebar-list scroll"
        onScroll={(event) => {
          const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
          if (most() >= rest().cards.length) return;
          if (scrollTop + clientHeight * 2 > scrollHeight) {
            setMost(most() + SOME);
          }
        }}
        ref={scroller}
      >
        <div class="sidebar-head" data-key="head">
          <h2>
            {cards().every(({ kind }) => kind === 'playlist')
              ? 'Playlists'
              : 'Your music'}
          </h2>
          <Show
            fallback={
              <button
                class="button side-done"
                onClick={(event) => done(event.detail === 0)}
                type="button"
              >
                Done
              </button>
            }
            when={!editing()}
          >
            <button
              aria-label="Edit sidebar"
              class="icon-button side-start"
              data-tip="Edit sidebar"
              onClick={() => setEditing(true)}
              ref={editButton}
              type="button"
            >
              <Icon name="edit" size={16} />
            </button>
            <button
              aria-label="New playlist"
              class="icon-button"
              data-tip="New playlist"
              onClick={(event) => setForming({ focus: event.currentTarget })}
              type="button"
            >
              <Icon name="plus" size={18} />
            </button>
          </Show>
        </div>
        <Show when={waiting() && cards().length === 0}>
          <ListBones />
        </Show>
        <For each={cards()}>
          {(card, index) => (
            <Row
              index={index()}
              one={card}
              onRemove={(event) =>
                leave(event, cards(), index(), () => pin(card, false))
              }
              onStep={(by) => step(cards(), index(), by)}
              reorder={cardOrder}
            >
              <List
                list={card}
                onOpen={opens(cardOrder, () => show(card.id))}
                open={card.id === props.open}
              />
            </Row>
          )}
        </For>
        <For each={local().playlists}>
          {(one) => {
            const on = () =>
              queue().source?.id === one.id && player().song !== null;
            return (
              <button
                aria-current={
                  props.open === macPlace(one.id) ? 'page' : undefined
                }
                class="place"
                data-list
                data-menu-of
                data-on={on() ? '' : undefined}
                data-tip
                onClick={() => show(macPlace(one.id))}
                onContextMenu={(event) => pageMenu(event, one.id)}
                type="button"
                {...takes(toMac(one.id, one.title))}
              >
                <Art
                  art={one.art ?? one.songs.find((song) => song.art)?.art}
                  playlist={one.id}
                  size={36}
                />
                <span class="place-words">
                  <span class="clip">{one.title}</span>
                  <span class="clip mac-mark">
                    <Icon name="mac" size={12} />
                    Mac playlist
                  </span>
                </span>
                <Show when={on()}>
                  <Bars moving={player().status === 'playing'} />
                </Show>
              </button>
            );
          }}
        </For>
        <Show when={rest().cards.length > 0}>
          <div class="sidebar-head side-more" data-key="more">
            <h2>More from your library</h2>
          </div>
          <For each={rest().cards.slice(0, most())}>
            {(card) => (
              <Spare onAdd={() => pin(card, true)} one={card}>
                <span
                  class="place"
                  data-list
                  data-round={card.kind === 'artist' ? '' : undefined}
                >
                  <Words card={card} />
                </span>
              </Spare>
            )}
          </For>
        </Show>
      </div>
      <Network />
      <SidebarUpdate />
      <div class="sidebar-end">
        <Show
          fallback={
            <Place
              dot={
                update()?.install.step === 'manual'
                  ? 'always'
                  : update()?.install.step === 'ready' && !update()?.dismissed
                    ? 'slim'
                    : undefined
              }
              hint="⌘,"
              icon="settings"
              name="Settings"
              onOpen={() => show(settingsPlace)}
              open={props.open === settingsPlace}
              slimTip={
                update()?.install.step === 'ready' && !update()?.dismissed
                  ? `Restart to update to Cadence ${update()!.version}`
                  : undefined
              }
              tip={
                update()?.install.step === 'manual'
                  ? `Cadence ${update()!.version} available`
                  : undefined
              }
            />
          }
          when={accounts().list.length > 0}
        >
          <AccountSwitcher />
          <button
            aria-current={props.open === settingsPlace ? 'page' : undefined}
            aria-label="Settings"
            class="place side-settings"
            data-hint="⌘,"
            data-slim-tip={
              update()?.install.step === 'ready' && !update()?.dismissed
                ? `Restart to update to Cadence ${update()!.version}`
                : undefined
            }
            data-tip={
              update()?.install.step === 'manual'
                ? `Cadence ${update()!.version} available`
                : 'Settings'
            }
            onClick={() => show(settingsPlace)}
            type="button"
          >
            <span class="place-icon" data-icon="settings">
              <Icon name="settings" size={18} weight={2.2} />
              <Show
                when={
                  update()?.install.step === 'manual'
                    ? 'always'
                    : update()?.install.step === 'ready' && !update()?.dismissed
                      ? 'slim'
                      : undefined
                }
              >
                {(mode) => (
                  <span
                    aria-hidden="true"
                    class="side-update-dot"
                    data-mode={mode()}
                  />
                )}
              </Show>
            </span>
            <span class="unseen">Settings</span>
          </button>
        </Show>
      </div>
      {/* The buttons have these names already. */}
      <Show when={tip()}>
        {(shown) => (
          <div
            aria-hidden="true"
            class="tip"
            style={{ top: `${shown().top}px`, left: `${shown().left}px` }}
          >
            <For each={shown().words}>
              {(line, i) => (
                <span>
                  {line}
                  <Show when={i() === 0 && shown().hint}>
                    <kbd>{shown().hint}</kbd>
                  </Show>
                </span>
              )}
            </For>
          </div>
        )}
      </Show>
    </nav>
  );
}
