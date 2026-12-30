/** What a music file says about itself, to be changed. */
import * as Dialog from '@kobalte/core/dialog';
import { createSignal, type JSX, Show } from 'solid-js';
import { createStore } from 'solid-js/store';

import { Art } from './art';
import { Icon } from './icons';
import { JPEG, squared } from './playlist-form';

import { send } from '../client';

import type { Details, Song } from '@/engine/types';

type Form = {
  title: string;
  artists: string;
  album: string;
  albumArtist: string;
  genre: string;
  year: string;
  track: string;
  lyrics: string;
};

const EMPTY: Form = {
  title: '',
  artists: '',
  album: '',
  albumArtist: '',
  genre: '',
  year: '',
  track: '',
  lyrics: '',
};

const [editing, setEditing] = createSignal<Song | null>(null);
const [shown, setShown] = createSignal<Song | null>(null);
const [form, setForm] = createStore<Form>({ ...EMPTY });
/** `null` keeps the cover, and `''` removes it. */
const [cover, setCover] = createSignal<string | null>(null);
const [ready, setReady] = createSignal(false);
const [busy, setBusy] = createSignal(false);
const [finding, setFinding] = createSignal(false);
const [note, setNote] = createSignal('');
const [over, setOver] = createSignal(false);

export const editDetails = async (song: Song) => {
  setShown(song);
  setEditing(song);
  setForm({ ...EMPTY, title: song.title });
  setCover(null);
  setReady(false);
  setBusy(false);
  setFinding(false);
  setNote('');
  const found = (await send('songDetails', song.id)) as Details | undefined;
  if (editing() !== song) return;
  if (!found) {
    setNote('This file can’t be read.');
    return;
  }
  setForm({
    ...found,
    artists: found.artists.join('; '),
    year: found.year ? String(found.year) : '',
    track: found.track ? String(found.track) : '',
  });
  setReady(true);
};

const choose = async (file: File | undefined) => {
  if (!file) return;
  setNote('');
  try {
    setCover(await squared(file));
  } catch {
    setNote('That image can’t be used. Try a JPEG or PNG.');
  }
};

const findLyrics = async () => {
  const song = editing();
  if (!song) return;
  setFinding(true);
  setNote('');
  const [artist = ''] = form.artists.split(';');
  const found = (await send(
    'findLyrics',
    form.title,
    artist.trim(),
    Math.round(song.duration),
  )) as string | null | undefined;
  if (editing() !== song) return;
  setFinding(false);
  if (found) setForm('lyrics', found);
  else setNote('No lyrics found for this title and artist.');
};

const save = async (event: SubmitEvent) => {
  event.preventDefault();
  const song = editing();
  if (!song || !ready() || busy()) return;
  setBusy(true);
  setNote('');
  const chosen = cover();
  const done = await send(
    'editDetails',
    song.id,
    {
      title: form.title.trim() || song.title,
      artists: form.artists
        .split(';')
        .map((one) => one.trim())
        .filter(Boolean),
      album: form.album.trim(),
      albumArtist: form.albumArtist.trim(),
      genre: form.genre.trim(),
      year: Number(form.year) || 0,
      track: Number(form.track) || 0,
      lyrics: form.lyrics.trim(),
    },
    chosen ? chosen.slice(JPEG.length) : chosen,
  );
  if (editing() !== song) return;
  setBusy(false);
  if (done) setEditing(null);
  else setNote('Your changes weren’t saved. Check that the file isn’t locked.');
};

function Field(props: {
  name: keyof Form;
  label: string;
  numbers?: boolean;
  ref?: (input: HTMLInputElement) => void;
}): JSX.Element {
  return (
    <label class="detail" data-field={props.name}>
      <span>{props.label}</span>
      <input
        autocomplete="off"
        class="field"
        disabled={!ready()}
        inputmode={props.numbers ? 'numeric' : undefined}
        maxlength={props.numbers ? 4 : 250}
        onInput={(event) => {
          const { value } = event.currentTarget;
          const kept = props.numbers ? value.replaceAll(/\D/g, '') : value;
          event.currentTarget.value = kept;
          setForm(props.name, kept);
        }}
        ref={props.ref}
        spellcheck={false}
        type="text"
        value={form[props.name]}
      />
    </label>
  );
}

export function DetailsForm(): JSX.Element {
  let first: HTMLInputElement | undefined;
  const art = () => {
    const chosen = cover();
    return chosen === null ? shown()?.art : chosen || undefined;
  };
  return (
    <Dialog.Root
      onOpenChange={(open) => !open && setEditing(null)}
      open={editing() !== null}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="veil" data-over />
        <div class="dialog-place" data-over>
          <Dialog.Content
            class="dialog dialog-details"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              queueMicrotask(() => first?.focus());
            }}
          >
            <form
              aria-busy={busy()}
              class="ask details"
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || !event.metaKey) return;
                event.currentTarget.requestSubmit();
              }}
              onSubmit={(event) => void save(event)}
            >
              <Dialog.Title class="ask-title">Edit details</Dialog.Title>
              <div class="details-body scroll">
                <div class="details-side">
                  <label
                    class="form-cover"
                    data-over={over() ? '' : undefined}
                    onDragLeave={() => setOver(false)}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setOver(true);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      setOver(false);
                      void choose(event.dataTransfer?.files[0]);
                    }}
                  >
                    <input
                      accept="image/jpeg,image/png,image/webp"
                      aria-label="Cover"
                      class="unseen"
                      disabled={!ready()}
                      onChange={(event) => {
                        void choose(event.currentTarget.files?.[0]);
                        // The same file can be chosen again.
                        event.currentTarget.value = '';
                      }}
                      type="file"
                    />
                    <Art art={art()} class="cover-art" size={160} />
                    <span class="form-choose">
                      <Icon name="image" size={16} />
                      Choose cover
                    </span>
                  </label>
                  <Show when={art()}>
                    <button
                      class="button settings-button"
                      data-plain
                      onClick={() => setCover('')}
                      type="button"
                    >
                      Remove cover
                    </button>
                  </Show>
                </div>
                <div class="details-fields">
                  <Field
                    label="Title"
                    name="title"
                    ref={(input) => (first = input)}
                  />
                  <Field label="Artists" name="artists" />
                  <Field label="Album" name="album" />
                  <Field label="Album artist" name="albumArtist" />
                  <div class="details-row">
                    <Field label="Genre" name="genre" />
                    <Field label="Year" name="year" numbers />
                    <Field label="Track" name="track" numbers />
                  </div>
                  <p class="details-hint">
                    Separate several artists or genres with semicolons.
                  </p>
                </div>
                <div class="details-lyrics">
                  <div class="details-head">
                    <label for="details-lyrics">Lyrics</label>
                    <button
                      class="button settings-button"
                      data-plain
                      disabled={!ready() || finding() || !form.title.trim()}
                      onClick={() => void findLyrics()}
                      title="Search LRCLIB for this title and artist"
                      type="button"
                    >
                      {finding() ? 'Searching…' : 'Find lyrics'}
                    </button>
                  </div>
                  <textarea
                    class="field scroll"
                    disabled={!ready()}
                    id="details-lyrics"
                    onInput={(event) =>
                      setForm('lyrics', event.currentTarget.value)
                    }
                    spellcheck={false}
                    value={form.lyrics}
                  />
                </div>
              </div>
              <div class="ask-actions details-actions">
                <p class="form-wrong" role="alert">
                  {note() || 'Saving changes the file.'}
                </p>
                <Dialog.CloseButton
                  aria-label="Cancel"
                  class="button settings-button"
                  data-plain
                  type="button"
                >
                  Cancel
                </Dialog.CloseButton>
                <button
                  class="button settings-button"
                  data-main
                  disabled={!ready() || busy()}
                  type="submit"
                >
                  {busy() ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
