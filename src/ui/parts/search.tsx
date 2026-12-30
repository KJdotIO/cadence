import {
  batch,
  createEffect,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  onMount,
  Show,
  Switch,
} from 'solid-js';

import { readLink } from '@/engine/links';
import { type Only, readPlace, searchPlace } from '@/engine/places';

import { Art } from './art';
import { Icon } from './icons';
import { Page, PageError } from './page';
import { cardOf, createOffers, type Option, Offers } from './search-offers';
import { Feature, ShelfRow, Tile, TileBones, Tiles } from './shelf';
import { RowBones, SongList } from './song-row';

import {
  details,
  openDetail,
  player,
  say,
  searchCalls,
  send,
  session,
  show,
  showCard,
} from '../client';

import type { Opened } from '../../shell/commands';
import type { Recent, Results, Row } from '@/engine/types';

const filters: [Only, string][] = [
  ['all', 'All'],
  ['songs', 'Songs'],
  ['videos', 'Videos'],
  ['artists', 'Artists'],
  ['albums', 'Albums'],
  ['playlists', 'Playlists'],
  ['podcasts', 'Podcasts'],
  ['episodes', 'Episodes'],
];

export function SearchPage(props: { id: string }): JSX.Element {
  let field!: HTMLInputElement;
  const place = () =>
    readPlace(props.id) as ReturnType<typeof readPlace> & {
      kind: 'search';
    };
  const query = () => place().query;
  const [typed, setTyped] = createSignal(query());
  const [recent, setRecent] = createSignal<Recent[]>([]);
  const [active, setActive] = createSignal<number | null>(null);
  const typing = () => typed().trim() !== query();

  createEffect(
    on(
      () => props.id,
      (id) => {
        batch(() => {
          setTyped(query());
          setActive(null);
        });
        if (query()) void openDetail(id);
        else {
          void send('searches').then((all) =>
            setRecent((all as Recent[] | undefined) ?? []),
          );
        }
      },
    ),
  );
  const focus = () => {
    field.focus();
    field.select();
  };
  onMount(() => !query() && focus());
  createEffect(on(searchCalls, focus, { defer: true }));

  const offers = createOffers(() =>
    typing() && !link() ? typed().trim() : '',
  );
  const { texts, flat } = offers;
  createEffect(on(typed, () => setActive(null)));

  const link = () => readLink(typed()) !== null;
  /** Which search or link was the last one. */
  let asked = 0;
  const open = async (text: string) => {
    field.blur();
    const mine = ++asked;
    const opened = (await send('openLink', text.trim())) as Opened | undefined;
    if (!opened || mine !== asked) return;
    if ('problem' in opened) return void say(opened.problem);
    setTyped(query());
    if ('place' in opened) show(opened.place);
    else if ('words' in opened) lookUp(opened.words);
  };
  /** Somebody typed it, so it can be a link. */
  const search = (words: string) => {
    if (readLink(words)) void open(words);
    else lookUp(words);
  };
  /** Words to search for, and never more than that. */
  const lookUp = (words: string) => {
    const wanted = words.trim();
    if (!wanted) return;
    asked++;
    field.blur();
    setTyped(wanted);
    void send('noteSearch', wanted);
    show(searchPlace(wanted, place().only === 'podcasts' ? 'podcasts' : 'all'));
  };
  const choose = (option: Option, line?: Element | null) => {
    if (option.kind === 'text') {
      search(option.text);
      return;
    }
    const card = cardOf(option);
    // The song that is on pauses and plays on, and does not start again.
    if (card.song && card.song.id === player().song?.id) {
      void send('toggle');
      return;
    }
    void send('noteChoice', card);
    showCard(card, line?.querySelector('.art') ?? null);
  };

  /** The next one that is shown: a narrow page leaves some out. */
  const nextFrom = (at: number, step: 1 | -1) => {
    let to = at + step;
    while (document.querySelector(`#option-${to}`)?.checkVisibility() === false)
      to += step;
    return to;
  };
  const keys = (event: KeyboardEvent) => {
    const at = active();
    if (event.key === 'ArrowDown' && flat().length > 0) {
      const to = nextFrom(at ?? -1, 1);
      if (flat()[to]) setActive(to);
    } else if (event.key === 'ArrowUp' && at !== null) {
      setActive(at === 0 ? null : nextFrom(at, -1));
    } else if (
      // From one column to the other, once the arrows have left the field.
      (event.key === 'ArrowRight' && at !== null && at < texts().length) ||
      (event.key === 'ArrowLeft' && at !== null && at >= texts().length)
    ) {
      const to = event.key === 'ArrowRight' ? texts().length : 0;
      if (flat()[to]) setActive(to);
    } else if (event.key === 'Enter' && !event.isComposing) {
      if (at !== null && flat()[at]) {
        choose(flat()[at], document.querySelector(`#option-${at}`));
      } else search(typed());
    } else if (event.key === 'Escape') {
      if (typed() === query()) field.blur();
      else setTyped(query());
    } else return;
    event.preventDefault();
    if (active() !== null) {
      document
        .querySelector(`#option-${active()}`)
        ?.scrollIntoView({ block: 'nearest' });
    }
  };

  const view = () => details()[props.id];
  const results = () => (view()?.detail as Results | undefined) ?? null;

  return (
    <Page
      after={8}
      field={
        <label class="search-field">
          <Icon name="search" size={18} />
          <input
            aria-activedescendant={
              active() === null ? undefined : `option-${active()}`
            }
            aria-autocomplete="list"
            aria-controls="search-options"
            aria-expanded={typing() && flat().length > 0}
            aria-label="Search"
            autocomplete="off"
            onInput={(event) => setTyped(event.currentTarget.value)}
            onKeyDown={keys}
            placeholder={
              place().only === 'podcasts'
                ? 'Search podcasts'
                : 'Songs, artists, albums and more'
            }
            ref={field}
            role="combobox"
            spellcheck={false}
            type="text"
            value={typed()}
          />
          <Show when={typed()}>
            <button
              aria-label="Clear"
              class="search-clear"
              onClick={() => {
                setTyped('');
                show(searchPlace());
                field.focus();
              }}
              type="button"
            >
              <Icon name="close" size={14} />
            </button>
          </Show>
        </label>
      }
      id={props.id}
      ready={query() === '' || results() !== null}
      title={query() || 'Search'}
    >
      <div class="search">
        <h1 class="unseen">
          {!query()
            ? 'Search'
            : results() && !any(results()!)
              ? `Nothing found for “${query()}”`
              : `Results for “${query()}”`}
        </h1>
        <Switch>
          <Match when={link()}>
            <div class="message">
              <strong>Open this link</strong>
              <span>Press Return, or use the button.</span>
              <button
                class="button"
                data-plain
                onClick={() => void open(typed())}
                type="button"
              >
                Open
              </button>
            </div>
          </Match>
          <Match when={typing() && typed().trim()}>
            <Offers
              active={active()}
              offers={offers}
              onChoose={choose}
              typed={typed().trim()}
            />
          </Match>
          <Match when={!query()}>
            <Before
              onForget={() => {
                setRecent([]);
                void send('forgetSearches');
              }}
              onSearch={search}
              recent={recent()}
            />
          </Match>
          <Match when={true}>
            <div aria-label="Show" class="chips" role="group">
              <For each={filters}>
                {([only, label]) => (
                  <button
                    aria-pressed={place().only === only}
                    class="chip"
                    // A filter is not a step to go back over.
                    onClick={() => show(searchPlace(query(), only), true)}
                    type="button"
                  >
                    {label}
                  </button>
                )}
              </For>
            </div>
            <Switch>
              {/* Made anew for each search, so each keeps its own place. */}
              <Match keyed when={results() && props.id}>
                <Answer query={query()} results={results()!} />
              </Match>
              <Match
                when={view()?.status === 'error' || session() === 'offline'}
              >
                <PageError
                  command="refreshDetail"
                  id={props.id}
                  what="These results"
                />
              </Match>
              <Match when={['all', 'songs'].includes(place().only)}>
                <RowBones />
              </Match>
              <Match when={true}>
                <TileBones />
              </Match>
            </Switch>
          </Match>
        </Switch>
      </div>
    </Page>
  );
}

/** The page before anybody types: what was looked for last. */
function Before(props: {
  recent: Recent[];
  onSearch: (words: string) => void;
  onForget: () => void;
}): JSX.Element {
  return (
    <Show
      fallback={
        <div class="message search-empty">
          <strong>Search YouTube Music</strong>
          <span>Or find something in your library.</span>
        </div>
      }
      when={props.recent.length > 0}
    >
      <section aria-label="Recent searches" class="shelf">
        <header>
          <h2>Recent searches</h2>
          <button class="more" onClick={() => props.onForget()} type="button">
            Clear
          </button>
        </header>
        <div class="tiles">
          <For each={props.recent}>
            {(recent) => (
              <Show
                fallback={
                  <div class="tile">
                    <button
                      class="tile-open"
                      onClick={() => props.onSearch(recent.words)}
                      type="button"
                    >
                      <span class="tile-art">
                        <Art art={recent.art} fluid size={190} />
                        <span class="tile-search">
                          <Icon name="search" size={16} />
                        </span>
                      </span>
                      <span class="tile-title">
                        <span class="clip" title={recent.words}>
                          {recent.words}
                        </span>
                      </span>
                      <span class="tile-about clip">Search</span>
                    </button>
                  </div>
                }
                when={recent.card}
              >
                {(card) => <Tile card={card()} />}
              </Show>
            )}
          </For>
        </div>
      </section>
    </Show>
  );
}

const any = ({ top, songs, cards }: Results): boolean =>
  top !== null ||
  songs.length > 0 ||
  Object.values(cards).some((list) => list.length > 0);

function Answer(props: { query: string; results: Results }): JSX.Element {
  const all = () => props.results;
  const play = (song: Row) => void send('playSong', song);
  const cards = () => all().cards;
  const shelf = (only: keyof Results['cards'], title: string) => (
    <Show when={cards()[only]?.length > 0}>
      <ShelfRow
        shelf={{
          title,
          cards: cards()[only],
          more: searchPlace(props.query, only),
        }}
      />
    </Show>
  );
  const pair = (
    first: [keyof Results['cards'], string],
    second: [keyof Results['cards'], string],
  ) => {
    const hasFirst = () => cards()[first[0]].length > 0;
    const hasSecond = () => cards()[second[0]].length > 0;
    return (
      <Show when={hasFirst() || hasSecond()}>
        <div
          class="search-pair"
          data-pair={hasFirst() && hasSecond() ? '' : undefined}
        >
          {shelf(first[0], first[1])}
          {shelf(second[0], second[1])}
        </div>
      </Show>
    );
  };
  return (
    <>
      <Show when={all().corrected}>
        {(words) => (
          <p class="search-corrected">
            Showing results for <b>{words()}</b>
          </p>
        )}
      </Show>
      <Switch>
        <Match when={!any(all())}>
          <div class="message search-empty">
            <strong>Nothing found for “{props.query}”</strong>
            <span>Check the spelling or try fewer words.</span>
          </div>
        </Match>
        <Match when={all().only === 'all'}>
          <div class="best" data-alone={all().top ? undefined : ''}>
            <Show when={all().top}>
              {(top) => <Feature card={top()} title="Top result" />}
            </Show>
            <Show when={all().songs.length > 0}>
              <section class="shelf best-songs">
                <header>
                  <h2>
                    <button
                      onClick={() =>
                        show(searchPlace(props.query, 'songs'), true)
                      }
                      type="button"
                    >
                      Songs
                      <Icon name="forward" size={18} />
                      <span class="unseen">See all</span>
                    </button>
                  </h2>
                </header>
                <SongList
                  label="Songs"
                  onPlay={play}
                  songs={all().songs.slice(0, 4)}
                />
              </section>
            </Show>
          </div>
          {pair(['artists', 'Artists'], ['albums', 'Albums'])}
          {shelf('videos', 'Videos')}
          {shelf('playlists', 'Playlists')}
          {pair(['podcasts', 'Podcasts'], ['episodes', 'Episodes'])}
        </Match>
        <Match when={all().only === 'podcasts'}>
          <Show when={cards().podcasts.length}>
            <section class="shelf">
              <header>
                <h2>Shows</h2>
              </header>
              <Tiles cards={cards().podcasts} />
            </section>
          </Show>
          {shelf('episodes', 'Episodes')}
        </Match>
        <Match when={all().only === 'songs'}>
          <SongList label="Songs" onPlay={play} songs={all().songs} />
        </Match>
        <Match when={true}>
          <Tiles cards={cards()[all().only as keyof Results['cards']] ?? []} />
        </Match>
      </Switch>
    </>
  );
}
