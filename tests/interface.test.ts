import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  _electron as electron,
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test as base,
} from '@playwright/test';
import { createServer } from 'vite';

/**
 * The interface, with the demo's made-up music. Electron stands in for the
 * browser: it is the one that the app has, and it is here already.
 */

const WIDE = [1200, 800] as const;

const test = base.extend<
  { size: readonly [width: number, height: number] },
  { address: string; app: ElectronApplication }
>({
  size: [WIDE, { option: true }],
  address: [
    // Playwright insists on the braces.
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use, { parallelIndex }) => {
      const server = await createServer({
        configFile: path.resolve('src/ui/vite.config.mts'),
        // Servers that start together on a fresh install spoil a shared cache.
        cacheDir: path.resolve(`node_modules/.vite/test-${parallelIndex}`),
        logLevel: 'error',
        server: { port: 0 },
      });
      await server.listen();
      await use(`${server.resolvedUrls!.local[0]}demo/`);
      await server.close();
    },
    { scope: 'worker' },
  ],
  // Starting Electron costs more than most tests, so a worker starts it once.
  app: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-test-'));
      const app = await electron.launch({
        args: [
          path.join(import.meta.dirname, 'window.cjs'),
          `--user-data-dir=${profile}`,
        ],
      });
      await use(app);
      await app.close();
      fs.rmSync(profile, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],
  page: async ({ address, app, size }, use) => {
    const opened = app.waitForEvent('window');
    await app.evaluate(
      ({ BrowserWindow }, { url, width, height }) => {
        // A session of its own, in memory: nothing is left from other tests.
        const window = new BrowserWindow({
          show: false,
          useContentSize: true,
          width,
          height,
          webPreferences: {
            backgroundThrottling: false,
            partition: `test-${Date.now()}-${Math.random()}`,
          },
        });
        void window.loadURL(url);
      },
      { url: address, width: size[0], height: size[1] },
    );
    const page = await opened;
    await use(page);
    await page.close();
  },
});
test.describe.configure({ mode: 'parallel' });

const PLAYLIST = 'Evening, windows open';
const open = async (page: Page, name = PLAYLIST) => {
  await page.locator('.sidebar .place', { hasText: name }).click();
  await expect(page.locator('.row[id]').first()).toBeVisible();
};
/** Opens a playlist and plays its first song. */
const play = async (page: Page) => {
  await open(page);
  await page.locator('.row[id]').first().click();
  await expect(page.getByLabel('Pause').first()).toBeVisible();
};
const room = (page: Page) => page.locator('.room');
const menu = (page: Page) => page.getByRole('menu');

test('all of the song in the bar opens Now Playing, also a long name', async ({
  page,
}) => {
  await open(page);
  await page.locator('.row[id]', { hasText: 'A Very Long' }).first().click();
  const title = page.locator('.bar .slide').first();
  await expect(title).toHaveAttribute('data-slides', '');
  const box = (await title.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(room(page)).toHaveAttribute('data-state', 'open');
});

test('Now Playing can be opened again while it closes', async ({ page }) => {
  await play(page);
  await page.getByLabel('Open Now Playing').click();
  await page.getByLabel('Close Now Playing').click();
  await page.evaluate(() => {
    const detail = { type: 'show', panel: 'art' };
    window.dispatchEvent(new CustomEvent('shell', { detail }));
  });
  await page.waitForTimeout(500);
  await expect(room(page)).toHaveAttribute('data-state', 'open');
});

test('closing Now Playing gives the keyboard back to the songs', async ({
  page,
}) => {
  await play(page);
  await page.getByLabel('Open Now Playing').click();
  await page.getByLabel('Close Now Playing').click();
  await expect(room(page)).toHaveCount(0);
  await expect(page.locator('.rows')).toBeFocused();
});

test('changing the volume does not draw the cover again', async ({ page }) => {
  await play(page);
  await page.getByLabel('Open Now Playing').click();
  const cover = await page.locator('.room-cover img').elementHandle();
  await page.locator('.room .slider').press('ArrowDown');
  await page.waitForTimeout(100);
  expect(await cover?.evaluate((image) => image.isConnected)).toBe(true);
});

test('a drag in the queue ends when the song changes', async ({ page }) => {
  await play(page);
  await page.locator('.bar').getByLabel('Queue').click();
  const box = (await page.locator('.queue-row').nth(1).boundingBox())!;
  const [x, y] = [box.x + 20, box.y + 20];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60, { steps: 3 });
  const lifted = page.locator('.queue-row[data-lifted]');
  await expect(lifted).toHaveCount(1);
  await page.evaluate(() =>
    document
      .querySelector<HTMLElement>('.room [aria-label="Next song"]')!
      .click(),
  );
  await expect(lifted).toHaveCount(0);
  const now = await page.locator('.room h1').innerText();
  await page.mouse.move(x, y + 100, { steps: 3 });
  await expect(lifted).toHaveCount(0);
  await page.mouse.up();
  // Letting go is not a click on what is under the pointer.
  await expect(page.locator('.room h1')).toHaveText(now);
});

test('⌘L shows the song that plays, wherever the list was left', async ({
  page,
}) => {
  await open(page, 'Liked Music');
  const scroller = page.locator('.page-scroll');
  await scroller.evaluate((element) => (element.scrollTop = 20_000));
  const row = page.locator('.row[id]:not([data-off])').nth(12);
  await row.click();
  await expect(page.locator('.row[data-playing]')).toBeInViewport();
  await scroller.evaluate((element) => (element.scrollTop = 0));
  await expect(page.locator('.row[data-playing]')).toHaveCount(0);
  await page.locator('.sidebar .place', { hasText: 'Home' }).click();
  await page.keyboard.press('Meta+l');
  await expect(page.locator('.row[data-playing]')).toBeInViewport();
});

test('an album loads without saying that it did not', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.body.textContent.includes('didn’t load')) {
        document.title = 'failed';
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.locator('.row-album .link').first().click();
  await expect(page.locator('.cover h1')).toHaveText('Harbour Lights');
  await expect(page).not.toHaveTitle('failed');
});

test('the keyboard goes from line to line in lyrics, past the breaks', async ({
  page,
}) => {
  await play(page);
  await page.keyboard.press('Space');
  await page.locator('.bar').getByLabel('Lyrics').click();
  // The song starts with a break.
  const stop = page.locator('.lyrics-line[tabindex="0"]');
  await expect(stop).toHaveCount(1);
  await stop.focus();
  const lines = page.locator('.lyrics-line');
  const total = await lines.count();
  for (let i = 1; i < total; i++) await page.keyboard.press('ArrowDown');
  await expect(lines.last()).toBeFocused();
  for (let i = 1; i < total; i++) await page.keyboard.press('ArrowUp');
  await expect(lines.first()).toBeFocused();
});

test('a song has its menu without a mouse', async ({ page }) => {
  await play(page);
  const rows = page.locator('.rows');
  await rows.press('ArrowDown');
  await rows.press('Control+Enter');
  await expect(menu(page)).toContainText('Go to artist');
  await page.keyboard.press('Escape');
  await expect(rows).toBeFocused();
});

test('a new page has the keyboard at its heading, and a title', async ({
  page,
}) => {
  await open(page);
  await page.locator('.row-album .link').first().click();
  await expect(page.locator('.cover h1')).toBeFocused();
  await expect(page).toHaveTitle('Harbour Lights · Cadence');
  // Space is still for the music.
  await page.locator('.row[id]').first().click();
  await page.keyboard.press('Space');
  await expect(page.getByLabel('Play', { exact: true }).last()).toBeVisible();
});

test('the first stop goes past the sidebar', async ({ page }) => {
  await page.locator('.sidebar .place').first().focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByText('Skip to content')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('h1')).toBeFocused();
});

test('a press on a playlist can be taken back', async ({ page }) => {
  const list = page.locator('.sidebar .place', { hasText: PLAYLIST });
  await list.hover();
  await page.mouse.down();
  await page.mouse.move(700, 300);
  await page.mouse.up();
  await expect(list).not.toHaveAttribute('aria-current', 'page');
});

test('clearing the history asks for as long as it takes', async ({ page }) => {
  await play(page);
  await page.keyboard.press('Meta+,');
  const clear = page.getByLabel('Clear listening history');
  const sure = page.getByRole('button', { name: 'Clear history?' });
  await page.clock.install();
  await clear.click();
  await page.clock.fastForward(5500);
  await expect(sure).toBeVisible();
  await page.locator('h1').click();
  await expect(sure).toHaveCount(0);
  await expect(clear).toBeVisible();
});

test('a menu that the keyboard opens is ready for Enter', async ({ page }) => {
  await play(page);
  await page.getByLabel('Open Now Playing').click();
  await page.getByLabel('Close Now Playing').click();
  await page.locator('.sidebar .place', { hasText: PLAYLIST }).focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu(page).getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(
    page.locator('.sidebar .place', { hasText: PLAYLIST }),
  ).toBeFocused();
});

test('a song in the queue moves without a drag, and back with ⌘Z', async ({
  page,
}) => {
  await play(page);
  await page.locator('.bar').getByLabel('Queue').click();
  const rows = page.locator('.queue-row');
  const titles = () =>
    rows.locator('.queue-text > :first-child').allInnerTexts();
  const [now, first, second] = await titles();
  await rows.nth(1).click({ button: 'right' });
  await expect(menu(page).getByText('Move up')).toHaveCount(0);
  await menu(page).getByText('Move down').click();
  await expect
    .poll(async () => (await titles()).slice(0, 3))
    .toEqual([now, second, first]);
  await expect(page.locator('.queue [role="status"]')).toContainText(
    `${first}, 2 of`,
  );
  await page.locator('.queue-list').focus();
  await page.keyboard.press('Meta+z');
  await expect
    .poll(async () => (await titles()).slice(0, 3))
    .toEqual([now, first, second]);
  await rows.nth(1).hover();
  await rows.nth(1).getByTitle('Remove', { exact: true }).click();
  await expect.poll(async () => (await titles())[1]).toBe(second);
  await expect(page.locator('.toast')).toContainText(`${first} removed`);
});

test('⌘Z works at once after a choice in a menu', async ({ page }) => {
  await play(page);
  await page.locator('.bar').getByLabel('Queue').click();
  const rows = page.locator('.queue-row');
  const titles = () =>
    rows.locator('.queue-text > :first-child').allInnerTexts();
  const before = (await titles()).slice(0, 3);
  await rows.nth(1).click({ button: 'right' });
  // Both in one go, so that the menu has no time to close.
  await menu(page)
    .getByText('Move down')
    .evaluate((item) => {
      const press = { bubbles: true, key: 'z', metaKey: true };
      item
        .closest('[role="menuitem"]')!
        .addEventListener('click', () =>
          queueMicrotask(() =>
            item.dispatchEvent(new KeyboardEvent('keydown', press)),
          ),
        );
    });
  await menu(page).getByText('Move down').click();
  await expect(page.locator('.queue [role="status"]')).not.toBeEmpty();
  await expect.poll(async () => (await titles()).slice(0, 3)).toEqual(before);
});

test('Escape closes a menu before it closes Now Playing', async ({ page }) => {
  await play(page);
  await page.locator('.bar').getByLabel('Queue').click();
  const row = page.locator('.queue-row').nth(1);
  await row.click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  // The menu can be open before it has the keyboard.
  await page.evaluate(() => {
    const press = { bubbles: true, cancelable: true, key: 'Escape' };
    document.body.dispatchEvent(new KeyboardEvent('keydown', press));
  });
  await expect(menu(page)).toHaveCount(0);
  await expect(room(page)).toBeVisible();
});

test('the menus of Now Playing open with a click', async ({ page }) => {
  await play(page);
  await page.locator('.bar').getByLabel('Queue').click();
  const row = page.locator('.queue-row').nth(1);
  const now = await page.locator('.room h1').innerText();
  await row.hover();
  await row.getByTitle('More').click();
  await expect(menu(page)).toContainText('Remove from queue');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  // It is not a press on the song.
  await expect(page.locator('.room h1')).toHaveText(now);
  await room(page).getByLabel(`More for ${now}`).click();
  await expect(menu(page)).toContainText('Go to album');
  await expect(menu(page)).not.toContainText('Remove from queue');
});

test('a song in the queue gets its heart there', async ({ page }) => {
  await play(page);
  await page.locator('.bar').getByLabel('Queue').click();
  const now = await page.locator('.room h1').innerText();
  const row = page.locator('.queue-row').nth(2);
  await row.hover();
  await row.getByTitle('Like').click();
  await expect(row).toHaveAccessibleName(/, liked$/);
  await page.mouse.move(0, 0);
  await expect(row.getByTitle('Remove like')).toBeVisible();
  // It is not a press on the song.
  await expect(page.locator('.room h1')).toHaveText(now);
});

test('a song goes into a new playlist, and into one that is there', async ({
  page,
}) => {
  await play(page);
  const row = page.locator('.row[id]').nth(1);
  const title = await row.locator('.row-title .clip').innerText();
  const add = async (name: string) => {
    await row.hover();
    await row.getByLabel(`More for ${title}`).click();
    await menu(page).getByText('Add to playlist').click();
    await menu(page).last().getByText(name).click();
  };
  await add('New playlist');
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused();
  // Space is a letter here, and not the music's.
  await page.keyboard.type('Late trains');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.locator('.sidebar .place', { hasText: 'Late trains' }),
  ).toBeVisible();
  await add('Things that grow');
  await expect(page.locator('.toast')).toContainText('already in');
});

test('an empty playlist is made, filled, edited and deleted', async ({
  page,
}) => {
  await open(page);
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'New playlist' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Late trains');
  await dialog.getByLabel('Description').fill('The last one home');
  // It has a cover of ours from the start, and another can be chosen.
  const ours = dialog.getByRole('radiogroup', { name: 'Cover' });
  await expect(ours.getByRole('radio', { checked: true })).toHaveCount(1);
  await expect(dialog.locator('.form-cover img').last()).toBeVisible();
  // One of your own takes its place.
  await dialog.getByLabel('Choose cover').setInputFiles('assets/tray.png');
  await expect(ours.getByRole('radio', { checked: true })).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'Private' }).press('ArrowRight');
  await expect(dialog).toContainText('Anyone with the link');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.locator('h1')).toHaveText('Late trains');
  await expect(page.locator('.cover')).toContainText('Unlisted');
  // The one before it fades out under it.
  const cover = page.locator('.cover-art img').last();
  await expect(cover).toHaveAttribute('src', /^data/);

  // Nothing is in it, so songs to add are there already.
  const finder = page.getByRole('complementary', { name: 'Add songs' });
  const offers = finder.getByRole('button', { name: /^Add / });
  await expect(finder).toContainText('From Liked Music');
  // What was added stays where it was, and can be taken out again there.
  await offers.first().click();
  await expect(page.locator('.row[id]')).toHaveCount(1);
  await expect(offers.first()).toHaveAttribute('aria-pressed', 'true');
  await offers.first().click();
  await expect(page.locator('.row[id]')).toHaveCount(0);
  await expect(offers.first()).toHaveAttribute('aria-pressed', 'false');
  await offers.first().click();
  await expect(page.locator('.row[id]')).toHaveCount(1);
  await finder.getByRole('textbox').fill('low');
  const other = finder.getByRole('button', { name: /^Add Low Water/ }).first();
  await other.click();
  await expect(other).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.row[id]')).toHaveCount(2);
  // Pressed again, it goes.
  await other.click();
  await expect(page.locator('.row[id]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(finder).toHaveCount(0);

  await page.getByLabel('Edit playlist').click();
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await expect(name).toHaveValue('Late trains');
  await name.fill('Night buses');
  await expect(ours.getByLabel('Current cover')).toBeChecked();
  await ours.getByTitle('Grid').click();
  const old = await cover.getAttribute('src');
  await name.press('Enter');
  await expect(page.locator('h1')).toHaveText('Night buses');
  // YouTube gets a picture of the drawing.
  await expect(cover).not.toHaveAttribute('src', old!);
  await expect(cover).toHaveAttribute('src', /^data:image\/jpeg/);

  await page.locator('.cover').getByLabel('More for Night buses').click();
  await menu(page).getByText('Delete playlist').click();
  const asks = page.getByRole('alertdialog');
  await expect(asks.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await asks.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('h1')).toHaveText('Library');
  await expect(page.locator('.sidebar')).not.toContainText('Night buses');
});

test('you choose what friends see on Discord', async ({ page }) => {
  await open(page);
  await page.locator('.sidebar').getByText('Settings').click();
  const group = page.getByRole('region', { name: 'Discord' });
  const preview = group.getByRole('group', { name: 'Preview' });
  await expect(preview).toHaveCount(0);
  await group.getByRole('switch', { name: 'Show what you’re playing' }).check();
  await expect(preview).toContainText('Get Cadence');
  await group.getByRole('switch', { name: 'Get Cadence' }).uncheck();
  await expect(preview).not.toContainText('Get Cadence');
  await group.getByText('Artist', { exact: true }).last().click();
  await expect(group.getByRole('radio', { name: 'Artist' })).toBeChecked();
});

test('what was typed stays when a playlist cannot be saved', async ({
  address,
  page,
}) => {
  await page.goto(`${address}?state=refused`);
  await page.getByRole('button', { name: 'New playlist' }).click();
  const dialog = page.getByRole('dialog');
  const name = dialog.getByRole('textbox', { name: 'Name' });
  await name.fill('Late trains');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('wasn’t created');
  await expect(name).toHaveValue('Late trains');
});

test('things go in and out of the sidebar', async ({ page }) => {
  const sidebar = page.locator('.sidebar');
  const place = (name: string) => sidebar.locator('.place', { hasText: name });
  const pick = async (from: Locator, item: string) => {
    await from.click({ button: 'right' });
    await menu(page).getByText(item).click();
    await expect(menu(page)).toHaveCount(0);
  };
  await pick(place('Deep work'), 'Remove from sidebar');
  await expect(place('Deep work')).toHaveCount(0);
  await page.locator('.toast').getByText('Undo').click();
  await expect(place('Deep work')).toBeVisible();
  await pick(place('Deep work'), 'Remove from sidebar');
  await pick(place('Explore'), 'Remove from sidebar');
  await expect(place('Explore')).toHaveCount(0);

  await place('Library').click();
  const album = page.locator('.page .tile', { hasText: 'Harbour Lights' });
  await pick(album.first(), 'Add to sidebar');
  await expect(sidebar.getByRole('heading')).toHaveText('Your music');
  await expect(place('Harbour Lights')).toBeVisible();
});

test('the sidebar is edited in its place', async ({ page }) => {
  const sidebar = page.locator('.sidebar');
  const shown = () => sidebar.locator('div.side-row > .place').allInnerTexts();
  const first = async (count: number) =>
    (await shown()).slice(0, count).map((text) => text.split('\n')[0]);
  await sidebar.getByLabel('Edit sidebar').click();
  await sidebar.getByLabel('Remove Explore').click();
  await sidebar.getByLabel('Remove Podcasts').click();
  await sidebar.getByLabel('Remove Deep work').click();
  await sidebar.getByLabel('Add Deep work').click();
  await sidebar.getByLabel('Add Maren Vale').first().click();
  await expect
    .poll(() => first(4))
    .toEqual(['Home', 'Library', 'Maren Vale', 'Liked Music']);

  // A drag moves it, and letting go does not open it.
  await sidebar.locator('.sidebar-list').evaluate((list) => {
    list.scrollTop = 0;
  });
  const row = sidebar.locator('div.side-row', { hasText: 'Maren Vale' });
  // Once it is where it goes.
  await row.hover({ position: { x: 80, y: 20 } });
  const box = (await row.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 75, { steps: 5 });
  await expect(row).toHaveAttribute('data-lifted', 'held');
  await page.mouse.up();
  await expect
    .poll(() => first(4))
    .toEqual(['Home', 'Library', 'Liked Music', 'Maren Vale']);
  await expect(page.locator('h1')).toHaveText('Home');

  // The keyboard moves it back, and stays with it.
  await sidebar.getByRole('button', { name: 'Maren Vale Artist' }).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(sidebar.getByRole('status')).toHaveText(/^Maren Vale, 1 of/);
  await expect(
    sidebar.getByRole('button', { name: 'Maren Vale Artist' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sidebar.getByLabel('Remove Maren Vale')).toHaveCount(0);
  await expect.poll(() => first(3)).toEqual(['Home', 'Library', 'Maren Vale']);
});

test('the sidebar says what is cut off, and which keys do the same', async ({
  page,
}) => {
  const place = (name: string) =>
    page.locator('.sidebar .place', { hasText: name });
  await place('Search').hover();
  await expect(page.locator('.tip')).toHaveText('Search⌘K');
  await place('A playlist with a name').hover();
  await expect(page.locator('.tip')).toContainText('reasonably expect it to');
  await place('Deep work').hover();
  await expect(page.locator('.tip')).toHaveCount(0);
});

test('the sidebar folds, and its covers still have names', async ({ page }) => {
  await open(page);
  const sidebar = page.locator('.sidebar');
  const list = sidebar.getByRole('button', { name: 'Deep work' });
  await page.getByLabel(/^Collapse sidebar/).click();
  await expect
    .poll(async () => (await sidebar.boundingBox())!.width)
    .toBeLessThan(90);
  await list.hover();
  await expect(page.locator('.tip')).toContainText('Deep work');
  await list.click();
  await expect(page.locator('h1')).toHaveText('Deep work');
  // The heading beside it is hidden, and may not take the click.
  await sidebar.getByRole('button', { name: 'New playlist' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByLabel(/^Expand sidebar/).click();
  await expect(page.locator('.tip')).toHaveCount(0);
});

test('a song leaves a playlist, and ⌘Z brings it back', async ({ page }) => {
  await open(page);
  const titles = page.locator('.row[id] .row-title .clip');
  const before = (await titles.allInnerTexts()).slice(0, 3);
  await titles.nth(1).click({ button: 'right' });
  await menu(page).getByText('Remove from playlist').click();
  await expect(titles.nth(1)).toHaveText(before[2]);
  await expect(menu(page)).toHaveCount(0);
  await page.keyboard.press('Meta+z');
  await expect(titles.nth(1)).toHaveText(before[1]);
});

test('Tab into a list shows which song Enter will play', async ({ page }) => {
  await open(page);
  await page.locator('.cover-more').last().focus();
  await page.keyboard.press('Tab');
  const chosen = page.locator('.row[aria-selected="true"]');
  await expect(chosen).toBeInViewport();
  const title = await chosen.locator('.row-title .clip').innerText();
  await page.keyboard.press('Enter');
  await expect(page.locator('.bar-names')).toContainText(title);
});

test('a song that is not available cannot be queued', async ({ page }) => {
  await open(page);
  await page.locator('.row[data-off]').first().click({ button: 'right' });
  await expect(menu(page).getByText('Go to album')).toBeVisible();
  await expect(menu(page).getByText('Play next')).toHaveCount(0);
  await expect(menu(page).getByText('Add to queue')).toHaveCount(0);
});

test('a menu closes when another page opens', async ({ page }) => {
  await open(page);
  await page.locator('.row[id]').first().click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('Meta+k');
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByRole('combobox')).toBeFocused();
});

test('⌘F and ⌘K work with caps lock on, and from the filter', async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press('Meta+F');
  await expect(page.getByLabel('Filter this playlist')).toBeFocused();
  await page.keyboard.press('Meta+K');
  await expect(page.getByRole('combobox')).toBeFocused();
});

test('an empty player offers what was played last', async ({ page }) => {
  const again = page.getByRole('button', { name: 'Play again' });
  await expect(again).toContainText(PLAYLIST);
  await again.click();
  await expect(page.getByLabel('Pause').first()).toBeVisible();
  await expect(again).toHaveCount(0);
});

test.describe('in a window without room for the volume', () => {
  test.use({ size: [900, 640] });

  test('it opens above its button, and stays for a drag', async ({ page }) => {
    const slider = page.locator('.bar .slider');
    await expect(slider).toBeHidden();
    const button = page.locator('.bar').getByLabel('Mute');
    await button.hover();
    await expect(slider).toBeVisible();
    const from = (await button.boundingBox())!;
    const to = (await slider.boundingBox())!;
    const middle = to.y + to.height / 2;
    await page.mouse.move(from.x + 10, middle, { steps: 20 });
    await expect(slider).toBeVisible();
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 4, middle - 100, { steps: 5 });
    await expect(slider).toHaveAttribute('aria-valuenow', '25');
    await page.mouse.up();
    await expect(slider).toBeHidden();
    await page.mouse.move(300, 300);
    // Tab goes from the button to the slider, though it was not there.
    await page.locator('.bar').getByLabel('Position in song').focus();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await expect(slider).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(slider).toBeFocused();
  });
});

test.describe('in the smallest window at 200%', () => {
  test.use({ size: [380, 260] });

  test('the main controls and the names of songs are there', async ({
    page,
  }) => {
    await play(page);
    const whole = async (one: Locator) => {
      await one.scrollIntoViewIfNeeded();
      await expect(one).toBeInViewport({ ratio: 1 });
    };
    const title = page.locator('.row-title .clip').first();
    expect((await title.boundingBox())!.width).toBeGreaterThan(50);
    await whole(page.locator('.bar').getByLabel('Pause'));
    await whole(page.locator('.sidebar').getByText('Settings').locator('..'));
    await page.getByLabel('Open Now Playing').click();
    for (const name of ['Lyrics', 'Next song', 'Position', 'Mute']) {
      await whole(room(page).getByLabel(name).first());
    }
  });
});

test.describe('in the smallest window', () => {
  test.use({ size: [760, 520] });

  test('Now Playing has room for its buttons', async ({ page }) => {
    await play(page);
    await page.getByLabel('Open Now Playing').click();
    const spare = await page
      .locator('.room .controls')
      .evaluate((one) => one.clientWidth - one.scrollWidth);
    expect(spare).toBe(0);
  });

  test('you can read what went wrong', async ({ page, address }) => {
    await page.goto(`${address}?state=refused`);
    await open(page);
    await page.locator('.row[id]').first().click();
    const error = page.locator('.bar-error');
    await expect(error).toBeVisible();
    expect((await error.boundingBox())!.width).toBeGreaterThan(80);
  });
});

test('first run focuses sign in on the first Tab and handles offline', async ({
  address,
  page,
}) => {
  await page.goto(`${address}?state=signed-out`);
  const signIn = page.getByRole('button', { name: 'Sign in to YouTube Music' });
  await expect(signIn).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cadence');
  await page.keyboard.press('Tab');
  await expect(signIn).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.locator('.welcome').getByRole('status')).toContainText(
    'offline',
  );
});

test.describe('first run in the smallest window at 200%', () => {
  test.use({ size: [380, 260] });

  test('the heading and sign-in button stay in view', async ({
    address,
    page,
  }) => {
    await page.goto(`${address}?state=signed-out`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cadence' }),
    ).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole('button', { name: 'Sign in to YouTube Music' }),
    ).toBeInViewport({ ratio: 1 });
  });
});

test('Follow and Following keep equal button width', async ({ page }) => {
  await page.getByRole('button', { name: 'Search' }).click();
  const field = page.getByRole('combobox', { name: 'Search' });
  await field.fill('Oda Finch');
  await field.press('Enter');
  await page
    .locator('.shelf')
    .filter({ hasText: 'Artists' })
    .locator('.tile-open')
    .first()
    .click();
  const save = page.locator('.button.save');
  await expect(save).toBeVisible();
  await expect(save).toBeEnabled();
  const firstBox = (await save.boundingBox())!;
  await save.click();
  await expect(save).toHaveAttribute('aria-label', /^Follow /);
  const secondBox = (await save.boundingBox())!;
  expect(Math.abs(secondBox.width - firstBox.width)).toBeLessThan(0.5);
});

test('search puts Artists and Albums side by side when wide and stacked when narrow', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Search' }).click();
  const field = page.getByRole('combobox', { name: 'Search' });
  await field.fill('Maren');
  await field.press('Enter');
  const artists = page.locator('.search-pair .shelf').filter({
    has: page.getByRole('heading', { name: 'Artists' }),
  });
  const albums = page.locator('.search-pair .shelf').filter({
    has: page.getByRole('heading', { name: 'Albums' }),
  });
  await expect(artists).toBeVisible();
  await expect(albums).toBeVisible();

  // Wide (1200×800): side by side in two equal columns.
  const aWide = (await artists.boundingBox())!;
  const bWide = (await albums.boundingBox())!;
  expect(Math.abs(aWide.y - bWide.y)).toBeLessThan(2);
  expect(bWide.x).toBeGreaterThan(aWide.x + aWide.width);
  expect(Math.abs(aWide.width - bWide.width)).toBeLessThan(2);

  // Narrow (760×520): stacked in one column.
  await page.setViewportSize({ width: 760, height: 520 });
  await expect
    .poll(async () => {
      const a = (await artists.boundingBox())!;
      const b = (await albums.boundingBox())!;
      return b.y > a.y + a.height / 2;
    })
    .toBe(true);
});

test('shows a dismissible sidebar update pill and lists the release in Settings', async ({
  address,
  page,
}) => {
  await page.goto(`${address}?state=update`);
  const pill = page.locator('.sidebar-update');
  await expect(pill).toBeVisible();
  await expect(pill).toContainText('Cadence 1.3.0 ready');
  await expect(
    pill.getByRole('button', { name: 'Restart', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.again.update-notice')).toHaveCount(0);

  await pill.getByRole('button', { name: 'Dismiss update notice' }).click();
  await expect(pill).toHaveCount(0);

  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('Cadence 1.3.0 is available')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Restart to update' }),
  ).toBeVisible();

  const toggle = page.getByRole('switch', { name: /Check for updates/ });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByText('Cadence 1.3.0 is available')).toHaveCount(0);
});

test('switches accounts from the sidebar and keeps each account’s queue and playlists', async ({
  page,
}) => {
  await play(page);
  await expect(page.locator('.bar')).toContainText('Slow Tide');

  // Switch from Maren Vale to Oda Finch using the sidebar menu.
  await page.getByRole('button', { name: 'Account: Maren Vale' }).click();
  await expect(menu(page)).toContainText('Maren Vale');
  await expect(menu(page)).toContainText('Oda Finch');
  await menu(page)
    .getByRole('menuitemradio', { name: /Oda Finch/ })
    .click();

  await expect(
    page.getByRole('button', { name: 'Account: Oda Finch' }),
  ).toBeVisible();
  await expect(
    page.locator('.sidebar .place', { hasText: 'Morning coffee' }),
  ).toBeVisible();
  await expect(
    page.locator('.sidebar .place', { hasText: 'Evening, windows open' }),
  ).toHaveCount(0);
  await expect(page.locator('.bar')).not.toContainText('Slow Tide');

  // Switch back to Maren Vale: her song returns paused in the bar.
  await page.getByRole('button', { name: 'Account: Oda Finch' }).click();
  await menu(page)
    .getByRole('menuitemradio', { name: /Maren Vale/ })
    .click();
  await expect(page.locator('.bar')).toContainText('Slow Tide');
  await expect(page.getByLabel('Play', { exact: true }).first()).toBeVisible();
  await expect(
    page.locator('.sidebar .place', { hasText: 'Evening, windows open' }),
  ).toBeVisible();
});

test('manages, adds and removes accounts in Settings with confirmation while sharing settings', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  const group = page.getByRole('region', { name: 'Accounts' });
  await expect(group).toContainText('Maren Vale');
  await expect(group).toContainText('Oda Finch');

  // Change a shared setting before switching.
  const shuffle = page.getByRole('switch', {
    name: /Avoid recent songs when shuffling/,
  });
  const before = await shuffle.isChecked();
  await shuffle.click();
  await expect(shuffle).toBeChecked({ checked: !before });

  // Switch to Oda Finch from Settings: focus must not fall to document.body,
  // and inactive accounts must not be labelled "Signed in".
  await expect(group).not.toContainText('Signed in');
  await group.getByRole('button', { name: 'Switch to Oda Finch' }).click();
  await expect(
    page.getByRole('button', { name: 'Account: Oda Finch' }),
  ).toBeVisible();
  await expect(
    page.evaluate(() => document.activeElement !== document.body),
  ).resolves.toBe(true);
  await expect(shuffle).toBeChecked({ checked: !before });

  // Add a third account.
  await group.getByRole('button', { name: 'Add account' }).click();
  await expect(
    page.getByRole('button', { name: 'Account: Ines Okoro' }),
  ).toBeVisible();
  await expect(group).toContainText('Ines Okoro');

  // Removing asks for confirmation with Cancel focused first.
  await group.getByRole('button', { name: 'Remove Ines Okoro' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Remove “Ines Okoro”?');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(group).toContainText('Ines Okoro');

  // Confirm removal.
  await group.getByRole('button', { name: 'Remove Ines Okoro' }).click();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(group).not.toContainText('Ines Okoro');
  await expect(
    page.getByRole('button', { name: 'Account: Maren Vale' }),
  ).toBeVisible();

  // Removing the remaining accounts returns to the welcome screen.
  await group.getByRole('button', { name: 'Remove Oda Finch' }).click();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(group).not.toContainText('Oda Finch');

  await group.getByRole('button', { name: 'Remove Maren Vale' }).click();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(
    page.getByRole('button', { name: 'Sign in to YouTube Music' }),
  ).toBeVisible();
});

test('sidebar puts account and Settings on one row, manages focus, and offers removal', async ({
  page,
}) => {
  // Account trigger and Settings icon button share one horizontal row.
  const accountBtn = page.getByRole('button', { name: 'Account: Maren Vale' });
  const settingsBtn = page.getByRole('button', { name: 'Settings' });
  const aBox = (await accountBtn.boundingBox())!;
  const sBox = (await settingsBtn.boundingBox())!;
  expect(Math.abs(aBox.y - sBox.y)).toBeLessThan(2);
  expect(sBox.x).toBeGreaterThan(aBox.x + aBox.width - 1);

  // "Manage accounts…" opens Settings, scrolls to Accounts and focuses its heading.
  await accountBtn.click();
  await menu(page).getByRole('menuitem', { name: 'Manage accounts…' }).click();
  const heading = page.getByRole('heading', { name: 'Accounts' });
  await expect(heading).toBeInViewport();
  await expect(heading).toBeFocused();
  await expect(settingsBtn).toHaveAttribute('aria-current', 'page');

  // "Remove account…" in the sidebar menu opens the same confirmation dialog.
  await accountBtn.click();
  await menu(page).getByRole('menuitem', { name: 'Remove account…' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Remove “Maren Vale”?');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('switching accounts clears search input and remounts Home without placeholders', async ({
  page,
}) => {
  // Open Search and type a query on Maren Vale.
  await page.getByRole('button', { name: 'Search' }).click();
  const field = page.getByRole('combobox', { name: 'Search' });
  await field.fill('Harbour');
  await expect(field).toHaveValue('Harbour');

  // Switch to Oda Finch: Search page remounts cleanly (or switches to Home with content).
  await page.getByRole('button', { name: 'Account: Maren Vale' }).click();
  await menu(page)
    .getByRole('menuitemradio', { name: /Oda Finch/ })
    .click();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('combobox', { name: 'Search' })).toHaveValue('');

  // Open Home and verify shelves render (not stuck on placeholders).
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.locator('.shelf').first()).toBeVisible();
});

test('an expired account with empty library keeps the account switcher reachable', async ({
  address,
  page,
}) => {
  await page.goto(`${address}?state=expired`);
  await expect(
    page.getByRole('button', { name: 'Account: Maren Vale' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Sign in again' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Sign in to YouTube Music' }),
  ).toHaveCount(0);
});

test('Review 3 #3: failed cookie cleanup notice stays visible on the welcome screen after removing the last account', async ({
  address,
  page,
}) => {
  await page.goto(`${address}?state=cleanup-fail`);
  await page.getByRole('button', { name: 'Settings' }).click();
  const group = page.getByRole('region', { name: 'Accounts' });
  const dialog = page.getByRole('alertdialog');

  await group.getByRole('button', { name: 'Remove Oda Finch' }).click();
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await group.getByRole('button', { name: 'Remove Maren Vale' }).click();
  await dialog.getByRole('button', { name: 'Remove' }).click();

  await expect(
    page.getByRole('button', { name: 'Sign in to YouTube Music' }),
  ).toBeVisible();
  await expect(page.locator('.toast')).toContainText(
    'Couldn’t finish clearing sign-in data',
  );
});

test('Retry restarts the stalled song in the bar', async ({
  page,
  address,
}) => {
  await page.goto(`${address}?state=stalled`);
  await play(page);
  const bar = page.locator('.bar');
  await expect(
    bar.getByRole('button', { name: 'Skip', exact: true }),
  ).toBeVisible();
  await bar.getByRole('button', { name: 'Retry' }).click();
  await expect(bar.getByLabel('Pause')).toBeVisible();
});

test('a song menu blocks an artist on Home and Settings restores them', async ({
  page,
}) => {
  await open(page);
  await page.locator('.row[id]').first().click({ button: 'right' });
  await menu(page).getByText('Don’t play this artist').click();
  await page.locator('.sidebar').getByText('Home', { exact: true }).click();
  const picks = page.getByRole('region', { name: 'Quick picks' });
  await expect(picks).toBeVisible();
  await expect(picks.getByText('Slow Tide')).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page
    .getByRole('button', { name: 'Blocked artists 1', exact: true })
    .click();
  await page.getByRole('button', { name: 'Unblock Maren Vale' }).click();
  await expect(page.getByText('No blocked artists')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.sidebar').getByText('Home', { exact: true }).click();
  await expect(picks.getByText('Slow Tide').first()).toBeVisible();
});

test('the Videos filter plays the selected performance by its ID', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Search' }).click();
  const field = page.getByRole('combobox', { name: 'Search' });
  await field.fill('Maren');
  await field.press('Enter');
  await expect(page.getByRole('region', { name: 'Videos' })).toBeVisible();
  await page
    .getByRole('group', { name: 'Show', exact: true })
    .getByText('Videos')
    .click();
  const video = page.locator('.tiles [data-card="video-0"]');
  await video.locator('.tile-open').click();
  await expect(video).toHaveAttribute('data-on', '');
  await expect(page.locator('.bar')).toContainText('Slow Tide (Live)');
});

test('an episode resumes on Home with skip controls, speed and a menu', async ({
  page,
  address,
}) => {
  await page.goto(`${address}?state=podcast`);
  const shelf = page.getByRole('region', { name: 'Continue listening' });
  await expect(shelf).toContainText('6:27 left');
  await shelf.locator('.episode-open').click();
  const bar = page.locator('.bar');
  await bar.getByRole('button', { name: 'Forward 30 seconds' }).click();
  await expect(bar).toContainText('2:35');
  await bar.getByRole('button', { name: 'Back 15 seconds' }).click();
  await expect(bar).toContainText('2:20');
  await bar.getByRole('button', { name: 'Playback speed' }).click();
  await expect(bar).toContainText('1.25×');
  await shelf
    .getByRole('button', { name: 'More for On touring by ferry' })
    .click();
  await menu(page).getByText('Start again').click();
  await expect(bar).toContainText('0:00');
  await expect(shelf).toHaveCount(0);
  await bar.getByRole('button', { name: 'Forward 30 seconds' }).click();
  await bar.getByLabel('Pause').click();
  await shelf.locator('.row-more').click();
  await menu(page).getByText('Mark as played').click();
  await expect(shelf).toHaveCount(0);
  await play(page);
  await expect(bar.getByRole('button', { name: 'Playback speed' })).toHaveCount(
    0,
  );
});

test('global timing changes the line seek point', async ({ page }) => {
  await play(page);
  await page.keyboard.press('Space');
  await page.keyboard.press('Meta+,');
  await expect(page.locator('.timing-preview [data-now]')).not.toBeEmpty();
  await page.getByRole('button', { name: 'Earlier' }).click();
  await expect(page.locator('.timing output')).toHaveText('0.1 s earlier');
  await page.locator('.bar').getByLabel('Lyrics').click();
  await expect(page.locator('.lyrics-timing')).toHaveCount(0);
  await page.locator('.lyrics-line').first().press('Enter');
  await expect(page.locator('.seek-room .seek-time').first()).toHaveText(
    '0:13',
  );
});

test('untimed lyrics have no timing controls', async ({ page }) => {
  await open(page);
  await page.locator('.row[id]', { hasText: 'Violet Hour' }).first().click();
  await page.locator('.bar').getByLabel('Lyrics').click();
  await expect(page.locator('.lyrics-plain')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Lyrics timing' })).toHaveCount(
    0,
  );
});

test('filters a long list of blocked artists in place', async ({
  page,
  address,
}) => {
  await page.goto(`${address}?state=blocked`);
  // The demo loads the app after the page, and only the app hears the shortcut.
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.keyboard.press('Meta+,');
  await page.getByRole('button', { name: 'Blocked artists 13' }).click();
  const filter = page.getByLabel('Filter blocked artists');
  await filter.fill('finch');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: /Unblock/ })).toHaveCount(1);
  await dialog.getByLabel('Unblock Oda Finch').click();
  await expect(dialog.getByText('No matches')).toBeVisible();
});

test('opens a saved show, plays an episode and finds shows from both searches', async ({
  page,
  address,
}) => {
  await page.goto(`${address}?state=podcast`);
  const podcasts = page
    .locator('.sidebar')
    .getByText('Podcasts', { exact: true });
  await podcasts.click();
  await expect(
    page.getByRole('heading', { name: 'Continue listening' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'New episodes' }),
  ).toBeVisible();
  const show = page
    .locator('.tile-open')
    .filter({ hasText: 'The Slow Talk' })
    .first();
  await show.click();
  await expect(page.locator('h1')).toHaveText('The Slow Talk');
  await page.locator('.row[id]').first().click();
  await expect(page.locator('.podcast-speed').first()).toBeVisible();
  await podcasts.click();
  await page.locator('.sidebar').getByText('Search', { exact: true }).click();
  const field = page.getByRole('combobox');
  await field.fill('Slow Talk');
  await expect(
    page.getByRole('option').filter({ hasText: 'The Slow Talk' }),
  ).toBeVisible();
  await field.press('Enter');
  await expect(page.getByRole('heading', { name: 'Podcasts' })).toBeVisible();
  await page.locator('.chip').getByText('Podcasts', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Shows' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Episodes' })).toBeVisible();
  await show.click();
  await expect(page.locator('h1')).toHaveText('The Slow Talk');
});

test('a held word follows paused seeks and respects reduced motion', async ({
  page,
  address,
}) => {
  await page.goto(`${address}?state=held`);
  await play(page);
  await page.keyboard.press('Space');
  await page.locator('.bar').getByLabel('Lyrics').click();
  await page.locator('.lyrics-line').first().press('Enter');
  const slider = page.locator('.seek-room .seek-bar');
  await slider.press('ArrowRight');
  const held = page.locator('.lyrics-line[aria-current] .lyrics-hold');
  await expect(held).toHaveText('One');
  const state = () =>
    held.evaluate((el) =>
      el
        .querySelector('.lyrics-letter')!
        .getAnimations()
        .map((a) => [a.playState, Math.round(Number(a.currentTime))]),
    );
  await expect.poll(state).toEqual([['paused', 800]]);
  await slider.press('ArrowLeft');
  await expect(held).toHaveText('on');
  await expect.poll(state).toEqual([['paused', -1900]]);
  await page.locator('.lyrics-line').nth(1).press('Enter');
  const previous = page.locator('.lyrics-line').first().locator('.lyrics-hold');
  await expect
    .poll(() =>
      previous.evaluate(
        (el) =>
          el
            .querySelector('.lyrics-letter')!
            .getAnimations()[0]
            ?.effect?.getComputedTiming().progress,
      ),
    )
    .toBeGreaterThan(0.75);
  await expect(held).toHaveText('One');
  // Each letter has its own lift, and the line is still read as words.
  await expect(held.locator('.lyrics-letter')).toHaveCount(3);
  await expect(page.locator('.lyrics-line').nth(1)).toHaveAccessibleName(
    /^One window/,
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(state).toEqual([]);
});

test('narrows the settings to what you type', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Meta+,');
  const field = page.getByLabel('Search settings');
  await field.fill('shuffl');
  await expect(
    page.getByRole('switch', { name: /when shuffling/ }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Appearance' })).toBeHidden();
  await field.fill('zzzz');
  await expect(page.getByText('No settings match')).toBeVisible();
});

test('an episode has chapters and a transcript', async ({ page, address }) => {
  await page.goto(`${address}?state=podcast`);
  await page.locator('.episode-open').first().click();
  await page.getByLabel('Open Now Playing').click();
  await page.getByRole('button', { name: /^Chapters/ }).click();
  await page.getByRole('menuitem', { name: /What the crew sang/ }).click();
  await expect(page.locator('.room')).toContainText('4:00');
  await page.locator('.room').getByLabel('Transcript').click();
  const transcript = page.locator('.transcript');
  await expect(transcript).toContainText('YouTube captions');
  const search = page.getByLabel('Search transcript');
  await search.fill('harbour');
  await expect(transcript.locator('mark').first()).toHaveText(/harbour/i);
  await search.fill('zzzz');
  await expect(transcript).toContainText('No matches');
  await search.press('Escape');
  await expect(transcript.locator('.transcript-time').first()).toBeVisible();
  await transcript.getByRole('button', { name: 'Copy all' }).click();
  await expect(page.locator('.toast')).toContainText('Transcript copied');
});

test('moves the lyrics of one song without changing the setting', async ({
  page,
}) => {
  await play(page);
  await page.locator('.bar').getByLabel('Lyrics').click();
  await page.getByRole('button', { name: 'Adjust timing' }).click();
  await page.locator('.lyrics-nudge').getByText('Later').click();
  await expect(page.locator('.lyrics-nudge output')).toHaveText('0.5 s later');
  await page.keyboard.press('Meta+,');
  await expect(page.locator('.timing output')).toHaveText('Not moved');
});

test('toasts adapt to Now Playing dark mode and show an error dot', async ({
  page,
}) => {
  await play(page);
  await page.getByLabel('Open Now Playing').click();
  await expect(page.locator('.toast')).toHaveAttribute('data-dark', '');
  await page.locator('.room').getByLabel('Queue').click();
  const second = page.locator('.queue-row').nth(1);
  await second.hover();
  await second.getByTitle('Remove', { exact: true }).click();
  await expect(page.locator('.toast')).toHaveAttribute('data-shown', '');
  await expect(page.locator('.toast')).toHaveAttribute('data-dark', '');
  await expect(page.locator('.toast button')).toHaveText('Undo');
  await page.keyboard.press('Escape');
  await expect(page.locator('.toast')).not.toHaveAttribute('data-dark', '');

  // Trigger an error toast by trying to play a song while offline.
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.locator('.rows .row').first().dblclick();
  await expect(page.locator('.toast')).toHaveAttribute('data-tone', 'error');
  await expect(page.locator('.toast .toast-dot')).toBeVisible();
});
