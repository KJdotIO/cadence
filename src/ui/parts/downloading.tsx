/** Downloads in Settings: where they go, how they are getting on, and whether
 *  the account is used for them. */
import * as Dialog from '@kobalte/core/dialog';
import { createSignal, type JSX, Show } from 'solid-js';

import { Group, Toggle, Words } from './settings-parts';

import { choose, downloads, send, session, settings } from '../client';

const count = (songs: number) => `${songs} song${songs === 1 ? '' : 's'}`;

const size = (bytes: number) =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1)} GB`
    : `${Math.round(bytes / 1e6)} MB`;

/** `/Users/name/Music` is `~/Music`. */
const short = (path: string) => path.replace(/^\/Users\/[^/]+/, '~');

export function Downloading(): JSX.Element {
  const [asking, setAsking] = createSignal(false);
  const kept = () => Object.keys(downloads().saved).length;
  const coming = () => downloads().pending;
  const about = () => {
    const [now] = coming();
    if (!now) return undefined;
    return `${now.title} · ${now.progress ?? 0}%`;
  };
  return (
    <Group title="Downloads">
      <div class="settings-row">
        <Words about={short(downloads().folder)} title="Download folder" />
        <div class="account-actions">
          <button
            class="button settings-button"
            data-plain
            onClick={() => void send('showDownloads')}
            type="button"
          >
            Show
          </button>
          <button
            class="button settings-button"
            data-plain
            onClick={() => void send('chooseDownloadFolder')}
            type="button"
          >
            Change…
          </button>
        </div>
      </div>
      <div class="settings-row">
        <Show
          fallback={
            <Words
              about={
                kept() > 0
                  ? `${count(kept())}, ${size(downloads().bytes)}`
                  : 'Right-click a song, an album or a playlist to download it.'
              }
              title="Downloaded"
            />
          }
          when={coming().length > 0}
        >
          <Words
            about={about()}
            title={`Downloading ${count(coming().length)}`}
          />
          <button
            class="button settings-button"
            data-plain
            onClick={() => void send('stopDownloads')}
            type="button"
          >
            Stop
          </button>
        </Show>
      </div>
      <Toggle
        about="They start at once. YouTube won’t count them in your history or recommendations. Offline, they always play from the file."
        name="playDownloads"
        title="Play downloaded songs from their files"
      />
      <label class="settings-row">
        <Words
          about="Gets higher quality with Premium, and plays songs with an age limit. YouTube can restrict accounts that do this."
          title="Use my account for downloads"
        />
        <input
          checked={settings().downloadCookies}
          class="switch"
          disabled={!settings().downloadCookies && session() !== 'ready'}
          onChange={(event) => {
            const on = event.currentTarget.checked;
            // It only moves once somebody has agreed, every time.
            event.currentTarget.checked = false;
            if (on) setAsking(true);
            else choose('downloadCookies', false);
          }}
          role="switch"
          type="checkbox"
        />
      </label>
      <Warning
        onClose={() => setAsking(false)}
        onYes={() => {
          setAsking(false);
          choose('downloadCookies', true);
        }}
        open={asking()}
      />
    </Group>
  );
}

function Warning(props: {
  open: boolean;
  onClose: () => void;
  onYes: () => void;
}): JSX.Element {
  let cancel: HTMLButtonElement | undefined;
  return (
    <Dialog.Root
      onOpenChange={(open) => !open && props.onClose()}
      open={props.open}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="veil" data-over />
        <div class="dialog-place" data-over>
          <Dialog.Content
            class="dialog dialog-warning"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              cancel?.focus();
            }}
            role="alertdialog"
          >
            <div class="ask">
              <Dialog.Title class="ask-title">
                Use your account for downloads?
              </Dialog.Title>
              <Dialog.Description class="ask-about">
                Cadence will give your YouTube sign-in to yt-dlp, the program
                that downloads. It does the same to play a song with an age
                limit. You do this at your own risk.
              </Dialog.Description>
              <figure class="quote">
                <blockquote>
                  By using your account with yt-dlp, you run the risk of it
                  being banned (temporarily or permanently).
                </blockquote>
                <figcaption>yt-dlp’s guide</figcaption>
              </figure>
              <figure class="quote">
                <blockquote>
                  You are not allowed to: access, reproduce, download,
                  distribute … any part of the Service or any Content except:
                  (a) as specifically permitted by the Service; (b) with prior
                  written permission from YouTube and, if applicable, the
                  respective rights holders; or (c) as permitted by applicable
                  law.
                </blockquote>
                <figcaption>YouTube’s Terms of Service</figcaption>
              </figure>
              <div class="ask-actions">
                <Dialog.CloseButton
                  aria-label="Cancel"
                  class="button settings-button"
                  data-plain
                  ref={cancel}
                >
                  Cancel
                </Dialog.CloseButton>
                <button
                  class="button settings-button"
                  data-danger
                  onClick={() => props.onYes()}
                  type="button"
                >
                  Use my account
                </button>
              </div>
            </div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
