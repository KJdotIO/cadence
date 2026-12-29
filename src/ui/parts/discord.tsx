import { createUniqueId, For, type JSX, Show } from 'solid-js';

import { type Activity, activityOf } from '@/engine/activity';

import { Mark } from './mark';
import { Group, Toggle } from './settings-parts';

import { choose, player, position, settings } from '../client';
import { time } from '../words';

import type { PlayerState } from '@/engine/types';

const beside = [
  { value: 'song', title: 'Song' },
  { value: 'artist', title: 'Artist' },
  { value: 'app', title: 'Cadence' },
] as const;

/** Whether friends see what plays, and how. */
export function Discord(): JSX.Element {
  const id = createUniqueId();
  return (
    <Group title="Discord">
      <Toggle
        about="Friends see it on your profile. The Discord app has to be open."
        name="discord"
        title="Show what you’re playing"
      />
      <Show when={settings().discord}>
        <Preview />
        <div aria-labelledby={id} class="settings-row" role="radiogroup">
          <span class="settings-words" id={id}>
            Next to your name
          </span>
          <div
            class="segments settings-segments"
            style={{
              '--at': beside.findIndex(
                (one) => one.value === settings().discordName,
              ),
            }}
          >
            <For each={beside}>
              {(one) => (
                <label>
                  <input
                    checked={settings().discordName === one.value}
                    class="unseen"
                    name="discord-name"
                    onChange={() => choose('discordName', one.value)}
                    type="radio"
                  />
                  {one.title}
                </label>
              )}
            </For>
          </div>
        </div>
        <Toggle name="discordCover" title="Cover" />
        <Show when={settings().discordCover}>
          <Toggle name="discordAlbum" title="Album name" />
        </Show>
        <Toggle name="discordTime" title="Progress" />
        <Toggle name="discordListen" title="“Listen on YouTube Music” button" />
        <Toggle
          about="Helps others find Cadence. Also puts its logo on the cover."
          name="discordGet"
          title="“Get Cadence” button"
        />
        <Toggle name="discordPaused" title="Keep showing while paused" />
      </Show>
    </Group>
  );
}

/** Something to look at while nothing has been played yet. */
const example: Partial<PlayerState> = {
  song: {
    id: '',
    title: 'Song',
    artists: ['Artist'],
    album: 'Album',
    duration: 200,
  },
  duration: 200,
};

/** What Discord gets, drawn the way that Discord draws it. */
function Preview(): JSX.Element {
  const state = (): PlayerState => ({
    ...player(),
    ...(!player().song && example),
    status: 'playing',
  });
  const card = () => activityOf(state(), settings()) as Activity;
  const name = () =>
    ['Cadence', card().state ?? 'Cadence', card().details][
      card().status_display_type
    ];
  const share = () => Math.min(1, position() / (state().duration || 1));
  return (
    <div aria-label="Preview" class="discord" role="group">
      <p class="discord-name">
        <span class="discord-face" />
        <span>
          <b>You</b>
          <span class="clip">Listening to {name()}</span>
        </span>
      </p>
      <div class="discord-card">
        <p>Listening to Cadence</p>
        <div class="discord-song">
          <span class="discord-cover">
            <Show
              fallback={<Mark />}
              when={!card().assets?.large_image ? null : card().assets}
            >
              {(assets) => (
                <>
                  <img alt="" src={assets().large_image} />
                  <Show when={assets().small_image}>
                    <span class="discord-badge">
                      <Mark />
                    </span>
                  </Show>
                </>
              )}
            </Show>
          </span>
          <span class="discord-words">
            <b class="clip">{card().details}</b>
            <span class="clip">{card().state}</span>
            <Show when={card().assets?.large_text}>
              <span class="clip">{card().assets?.large_text}</span>
            </Show>
            <Show when={card().timestamps}>
              <span class="discord-time">
                {time(position())}
                <i style={{ '--share': share() }} />
                {time(state().duration)}
              </span>
            </Show>
          </span>
        </div>
        <For each={card().buttons}>
          {(button) => <span class="discord-button">{button.label}</span>}
        </For>
      </div>
    </div>
  );
}
