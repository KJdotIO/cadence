import { deepmerge } from 'deepmerge-ts';
import { ipcMain } from 'electron';
import { allPlugins } from 'virtual:plugins';

import * as config from '@/config';

import type { PluginConfig } from '@/types/plugins';

export interface SettingsPluginItem {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  restartNeeded: boolean;
  config: Record<string, unknown>;
}

export interface SettingsAppOptions {
  resumeOnStart: boolean;
  startAtLogin: boolean;
  tray: boolean;
  autoUpdates: boolean;
  hideMenu: boolean;
  restartOnConfigChanges: boolean;
}

export interface SettingsSnapshot {
  plugins: SettingsPluginItem[];
  appOptions: SettingsAppOptions;
}

const CHANNELS = {
  list: 'cadence:settings:list',
  togglePlugin: 'cadence:settings:toggle-plugin',
  setPluginOption: 'cadence:settings:set-plugin-option',
  setAppOption: 'cadence:settings:set-app-option',
} as const;

const ALLOWED_APP_OPTIONS = new Set<keyof SettingsAppOptions>([
  'resumeOnStart',
  'startAtLogin',
  'tray',
  'autoUpdates',
  'hideMenu',
  'restartOnConfigChanges',
]);

async function buildSnapshot(): Promise<SettingsSnapshot> {
  const registered = await allPlugins();
  const stored = config.plugins.getPlugins() ?? {};

  const plugins: SettingsPluginItem[] = Object.entries(registered)
    .map(([id, def]) => {
      const defaults = def.config ?? { enabled: false };
      const saved = (stored[id] ?? {}) as Partial<PluginConfig>;
      const merged = deepmerge(defaults, saved) as Record<string, unknown>;
      const name =
        typeof def.name === 'function' ? def.name() : (def.name ?? id);
      const description =
        typeof def.description === 'function'
          ? def.description()
          : (def.description ?? '');

      return {
        id,
        name: String(name || id),
        description: String(description || ''),
        enabled: Boolean(merged.enabled),
        restartNeeded: Boolean(def.restartNeeded),
        config: merged,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const options = config.get('options') ?? {};
  const appOptions: SettingsAppOptions = {
    resumeOnStart: Boolean(options.resumeOnStart),
    startAtLogin: Boolean(options.startAtLogin),
    tray: Boolean(options.tray),
    autoUpdates: Boolean(options.autoUpdates),
    hideMenu: Boolean(options.hideMenu),
    restartOnConfigChanges: Boolean(options.restartOnConfigChanges),
  };

  return { plugins, appOptions };
}

let registered = false;

export function startSettingsBackend(): void {
  if (registered) return;
  registered = true;

  ipcMain.handle(CHANNELS.list, async () => buildSnapshot());

  ipcMain.handle(
    CHANNELS.togglePlugin,
    async (_event, id: string, enabled: boolean) => {
      if (typeof id !== 'string' || !id) return buildSnapshot();
      if (enabled) config.plugins.enable(id);
      else config.plugins.disable(id);
      return buildSnapshot();
    },
  );

  ipcMain.handle(
    CHANNELS.setPluginOption,
    async (_event, id: string, key: string, value: unknown) => {
      if (typeof id !== 'string' || !id || typeof key !== 'string' || !key) {
        return buildSnapshot();
      }
      if (key === 'enabled') {
        if (value) config.plugins.enable(id);
        else config.plugins.disable(id);
      } else {
        config.plugins.setOptions(id, { [key]: value }, ['enabled']);
      }
      return buildSnapshot();
    },
  );

  ipcMain.handle(
    CHANNELS.setAppOption,
    async (_event, key: string, value: unknown) => {
      if (ALLOWED_APP_OPTIONS.has(key as keyof SettingsAppOptions)) {
        config.set(`options.${key}`, value);
      }
      return buildSnapshot();
    },
  );
}

export function stopSettingsBackend(): void {
  if (!registered) return;
  registered = false;
  ipcMain.removeHandler(CHANNELS.list);
  ipcMain.removeHandler(CHANNELS.togglePlugin);
  ipcMain.removeHandler(CHANNELS.setPluginOption);
  ipcMain.removeHandler(CHANNELS.setAppOption);
}
