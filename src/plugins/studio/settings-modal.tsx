import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  type Accessor,
  type JSX,
} from 'solid-js';
import { render } from 'solid-js/web';

import { CloseIcon } from './icons';

import type {
  SettingsAppOptions,
  SettingsPluginItem,
  SettingsSnapshot,
} from './settings-backend';

export interface SettingsModalView {
  isOpen: Accessor<boolean>;
  close(): void;
  cadenceShell: Accessor<boolean>;
  persistentTransport: Accessor<boolean>;
  showLauncher: Accessor<boolean>;
  setCadenceOption(
    key: 'cadenceShell' | 'persistentTransport' | 'showLauncher',
    value: boolean,
  ): void;
}

type Selection =
  | { kind: 'cadence' }
  | { kind: 'general' }
  | { kind: 'plugin'; id: string };

function formatOptionLabel(key: string): string {
  const spaced = key
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll(/[_-]+/g, ' ')
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function ToggleRow(props: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}): JSX.Element {
  return (
    <div class="settings-row">
      <div class="settings-row__text">
        <div class="settings-row__label">{props.label}</div>
        <Show when={props.description}>
          <div class="settings-row__desc">{props.description}</div>
        </Show>
      </div>
      <button
        aria-checked={props.checked}
        aria-label={props.label}
        class="settings-switch"
        classList={{ 'settings-switch--on': props.checked }}
        onClick={() => props.onChange(!props.checked)}
        role="switch"
        type="button"
      >
        <span class="settings-switch__thumb" />
      </button>
    </div>
  );
}

const SHORTCUTS: ReadonlyArray<{ action: string; keys: string }> = [
  { action: 'Open Now Playing', keys: '⌘⇧F' },
  { action: 'Focus search', keys: '⌘K' },
  { action: 'Open Settings', keys: '⌘,' },
  { action: 'Play / Pause (in Now Playing)', keys: 'Space' },
  { action: 'Seek 5 seconds (in Now Playing)', keys: '← / →' },
  { action: 'Reorder Up next row', keys: '⌥↑ / ⌥↓' },
];

const APP_OPTION_ROWS: ReadonlyArray<{
  key: keyof SettingsAppOptions;
  label: string;
  description: string;
}> = [
  {
    key: 'resumeOnStart',
    label: 'Resume last track on launch',
    description: 'Restore your previous track when opening the app.',
  },
  {
    key: 'startAtLogin',
    label: 'Launch at login',
    description: 'Start automatically when you sign in to macOS.',
  },
  {
    key: 'tray',
    label: 'Show menu bar icon',
    description: 'Keep playback controls reachable from the system tray.',
  },
  {
    key: 'autoUpdates',
    label: 'Check for updates automatically',
    description: 'Notify when a newer desktop build is available.',
  },
  {
    key: 'restartOnConfigChanges',
    label: 'Restart automatically on config change',
    description:
      'Relaunch immediately after toggling plugins that require a restart.',
  },
];

function SettingsApp(props: { view: SettingsModalView }): JSX.Element {
  const [query, setQuery] = createSignal('');
  const [filterMode, setFilterMode] = createSignal<'all' | 'enabled'>('all');
  const [selection, setSelection] = createSignal<Selection>({
    kind: 'cadence',
  });
  const [snapshot, setSnapshot] = createSignal<SettingsSnapshot | null>(null);

  let backdropRef: HTMLDivElement | undefined;
  let searchRef: HTMLInputElement | undefined;

  const refresh = async () => {
    try {
      const result = (await window.ipcRenderer.invoke(
        'cadence:settings:list',
      )) as SettingsSnapshot;
      if (result && Array.isArray(result.plugins)) {
        setSnapshot(result);
      }
    } catch {
      // Ignore transient IPC errors.
    }
  };

  createEffect(() => {
    const open = props.view.isOpen();
    if (backdropRef) backdropRef.inert = !open;
    if (open) {
      refresh().catch(() => undefined);
      requestAnimationFrame(() => searchRef?.focus({ preventScroll: true }));
    }
  });

  const externalPlugins = createMemo(() =>
    (snapshot()?.plugins ?? []).filter((plugin) => plugin.id !== 'studio'),
  );

  const filteredPlugins = createMemo(() => {
    const list = externalPlugins();
    const mode = filterMode();
    const q = query().trim().toLowerCase();
    return list.filter((plugin) => {
      if (mode === 'enabled' && !plugin.enabled) return false;
      if (!q) return true;
      return (
        plugin.name.toLowerCase().includes(q) ||
        plugin.id.toLowerCase().includes(q) ||
        plugin.description.toLowerCase().includes(q)
      );
    });
  });

  const selectedPlugin = createMemo<SettingsPluginItem | null>(() => {
    const current = selection();
    if (current.kind !== 'plugin') return null;
    return (
      snapshot()?.plugins.find((plugin) => plugin.id === current.id) ?? null
    );
  });

  const togglePlugin = async (id: string, enabled: boolean) => {
    const next = (await window.ipcRenderer.invoke(
      'cadence:settings:toggle-plugin',
      id,
      enabled,
    )) as SettingsSnapshot;
    if (next) setSnapshot(next);
  };

  const setPluginOption = async (id: string, key: string, value: unknown) => {
    const next = (await window.ipcRenderer.invoke(
      'cadence:settings:set-plugin-option',
      id,
      key,
      value,
    )) as SettingsSnapshot;
    if (next) setSnapshot(next);
  };

  const setAppOption = async (
    key: keyof SettingsAppOptions,
    value: boolean,
  ) => {
    const next = (await window.ipcRenderer.invoke(
      'cadence:settings:set-app-option',
      key,
      value,
    )) as SettingsSnapshot;
    if (next) setSnapshot(next);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!props.view.isOpen()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.view.close();
    }
  };

  const pluginOptionEntries = createMemo(() => {
    const plugin = selectedPlugin();
    if (!plugin) return [];
    return Object.entries(plugin.config).filter(([key, value]) => {
      if (key === 'enabled') return false;
      const type = typeof value;
      return type === 'boolean' || type === 'number' || type === 'string';
    });
  });

  return (
    <div
      aria-hidden={!props.view.isOpen()}
      class="settings-backdrop"
      classList={{ 'settings-backdrop--open': props.view.isOpen() }}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.view.close();
      }}
      onKeyDown={handleKeyDown}
      ref={(el) => {
        backdropRef = el;
      }}
    >
      <div
        aria-label="Cadence Settings"
        aria-modal="true"
        class="settings-dialog"
        role="dialog"
      >
        <aside class="settings-sidebar">
          <div class="settings-search-wrap">
            <input
              aria-label="Filter settings and plugins"
              class="settings-search"
              onInput={(event) => setQuery(event.currentTarget.value)}
              placeholder="Search plugins and settings…"
              ref={(el) => {
                searchRef = el;
              }}
              type="search"
              value={query()}
            />
          </div>

          <div class="settings-filter-row" role="tablist">
            <button
              aria-selected={filterMode() === 'all'}
              class="settings-filter-btn"
              classList={{
                'settings-filter-btn--active': filterMode() === 'all',
              }}
              onClick={() => setFilterMode('all')}
              role="tab"
              type="button"
            >
              All ({externalPlugins().length})
            </button>
            <button
              aria-selected={filterMode() === 'enabled'}
              class="settings-filter-btn"
              classList={{
                'settings-filter-btn--active': filterMode() === 'enabled',
              }}
              onClick={() => setFilterMode('enabled')}
              role="tab"
              type="button"
            >
              Enabled ({externalPlugins().filter((item) => item.enabled).length}
              )
            </button>
          </div>

          <nav aria-label="Settings sections" class="settings-nav">
            <div class="settings-group-label">App</div>
            <button
              class="settings-nav-item"
              classList={{
                'settings-nav-item--active': selection().kind === 'cadence',
              }}
              onClick={() => setSelection({ kind: 'cadence' })}
              type="button"
            >
              <span class="settings-nav-item__label">Cadence</span>
            </button>
            <button
              class="settings-nav-item"
              classList={{
                'settings-nav-item--active': selection().kind === 'general',
              }}
              onClick={() => setSelection({ kind: 'general' })}
              type="button"
            >
              <span class="settings-nav-item__label">General</span>
            </button>

            <div class="settings-group-label">Plugins</div>
            <Show
              fallback={<div class="settings-empty">No matching plugins</div>}
              when={filteredPlugins().length > 0}
            >
              <For each={filteredPlugins()}>
                {(plugin) => (
                  <button
                    class="settings-nav-item"
                    classList={{
                      'settings-nav-item--active':
                        selection().kind === 'plugin' &&
                        (selection() as { kind: 'plugin'; id: string }).id ===
                          plugin.id,
                    }}
                    onClick={() =>
                      setSelection({ kind: 'plugin', id: plugin.id })
                    }
                    type="button"
                  >
                    <span class="settings-nav-item__label">{plugin.name}</span>
                    <span
                      aria-hidden="true"
                      class="settings-status-dot"
                      classList={{
                        'settings-status-dot--on': plugin.enabled,
                      }}
                    />
                  </button>
                )}
              </For>
            </Show>
          </nav>
        </aside>

        <section class="settings-detail">
          <Show when={selection().kind === 'cadence'}>
            <header class="settings-header">
              <div>
                <h2 class="settings-title">Cadence</h2>
                <p class="settings-subtitle">
                  Player-first Mac shell, persistent transport deck, and Now
                  Playing view.
                </p>
              </div>
              <button
                aria-label="Close Settings"
                class="settings-close"
                onClick={() => props.view.close()}
                title="Close (Esc)"
                type="button"
              >
                <CloseIcon size={15} />
              </button>
            </header>

            <div class="settings-body">
              <div class="settings-section">
                <h3 class="settings-section-title">Interface</h3>
                <div class="settings-rows">
                  <ToggleRow
                    checked={props.view.cadenceShell()}
                    description="Restyle the toolbar, sidebar, Explore, Library, albums, and menus."
                    label="Use Cadence app shell"
                    onChange={(next) =>
                      props.view.setCadenceOption('cadenceShell', next)
                    }
                  />
                  <ToggleRow
                    checked={props.view.persistentTransport()}
                    description="Dock the 80px Cadence transport bar across the whole app."
                    label="Persistent bottom transport bar"
                    onChange={(next) =>
                      props.view.setCadenceOption('persistentTransport', next)
                    }
                  />
                  <ToggleRow
                    checked={props.view.showLauncher()}
                    description="Show a Now Playing button in the toolbar when no track is active."
                    label="Show toolbar launcher fallback"
                    onChange={(next) =>
                      props.view.setCadenceOption('showLauncher', next)
                    }
                  />
                </div>
              </div>

              <div class="settings-section">
                <h3 class="settings-section-title">Keyboard shortcuts</h3>
                <div class="settings-rows">
                  <For each={SHORTCUTS}>
                    {(shortcut) => (
                      <div class="settings-row">
                        <div class="settings-row__label">{shortcut.action}</div>
                        <span class="settings-kbd">{shortcut.keys}</span>
                      </div>
                    )}
                  </For>
                </div>
              </div>
            </div>
          </Show>

          <Show when={selection().kind === 'general'}>
            <header class="settings-header">
              <div>
                <h2 class="settings-title">General</h2>
                <p class="settings-subtitle">
                  Desktop launch, tray, and update preferences.
                </p>
              </div>
              <button
                aria-label="Close Settings"
                class="settings-close"
                onClick={() => props.view.close()}
                title="Close (Esc)"
                type="button"
              >
                <CloseIcon size={15} />
              </button>
            </header>

            <div class="settings-body">
              <div class="settings-section">
                <h3 class="settings-section-title">Desktop behaviour</h3>
                <div class="settings-rows">
                  <For each={APP_OPTION_ROWS}>
                    {(row) => (
                      <ToggleRow
                        checked={Boolean(snapshot()?.appOptions[row.key])}
                        description={row.description}
                        label={row.label}
                        onChange={(next) => {
                          setAppOption(row.key, next).catch(() => undefined);
                        }}
                      />
                    )}
                  </For>
                </div>
              </div>
            </div>
          </Show>

          <Show when={selectedPlugin()}>
            {(plugin) => (
              <>
                <header class="settings-header">
                  <div>
                    <h2 class="settings-title">
                      {plugin().name}
                      <Show when={plugin().restartNeeded}>
                        <span class="settings-badge">Restart required</span>
                      </Show>
                    </h2>
                    <Show when={plugin().description}>
                      <p class="settings-subtitle">{plugin().description}</p>
                    </Show>
                  </div>
                  <button
                    aria-label="Close Settings"
                    class="settings-close"
                    onClick={() => props.view.close()}
                    title="Close (Esc)"
                    type="button"
                  >
                    <CloseIcon size={15} />
                  </button>
                </header>

                <div class="settings-body">
                  <div class="settings-section">
                    <h3 class="settings-section-title">Status</h3>
                    <div class="settings-rows">
                      <ToggleRow
                        checked={plugin().enabled}
                        description={`Plugin ID: ${plugin().id}`}
                        label={`Enable ${plugin().name}`}
                        onChange={(next) => {
                          togglePlugin(plugin().id, next).catch(
                            () => undefined,
                          );
                        }}
                      />
                    </div>
                  </div>

                  <Show when={pluginOptionEntries().length > 0}>
                    <div class="settings-section">
                      <h3 class="settings-section-title">Options</h3>
                      <div class="settings-rows">
                        <For each={pluginOptionEntries()}>
                          {([key, value]) => (
                            <Show
                              fallback={
                                <div class="settings-row">
                                  <div class="settings-row__label">
                                    {formatOptionLabel(key)}
                                  </div>
                                  <input
                                    class="settings-input"
                                    onChange={(event) => {
                                      const raw = event.currentTarget.value;
                                      const parsed =
                                        typeof value === 'number'
                                          ? Number(raw)
                                          : raw;
                                      if (
                                        typeof value === 'number' &&
                                        !Number.isFinite(parsed)
                                      ) {
                                        return;
                                      }
                                      setPluginOption(
                                        plugin().id,
                                        key,
                                        parsed,
                                      ).catch(() => undefined);
                                    }}
                                    type={
                                      typeof value === 'number'
                                        ? 'number'
                                        : 'text'
                                    }
                                    value={String(value)}
                                  />
                                </div>
                              }
                              when={typeof value === 'boolean'}
                            >
                              <ToggleRow
                                checked={Boolean(value)}
                                label={formatOptionLabel(key)}
                                onChange={(next) => {
                                  setPluginOption(plugin().id, key, next).catch(
                                    () => undefined,
                                  );
                                }}
                              />
                            </Show>
                          )}
                        </For>
                      </div>
                    </div>
                  </Show>
                </div>
              </>
            )}
          </Show>
        </section>
      </div>
    </div>
  );
}

export function mountSettingsModal(
  container: HTMLElement,
  view: SettingsModalView,
): () => void {
  return render(() => <SettingsApp view={view} />, container);
}
