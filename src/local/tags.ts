/** Reads and writes what an audio file says about itself. */
import {
  constants,
  copyFileSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, relative, sep } from 'node:path';

import type { Details } from '@/engine/types';
import type { File as TagFile } from 'node-taglib-sharp';

const load = createRequire(import.meta.url);
/** Large, and only wanted once there is a file of somebody's, so it waits. */
const taglib = () =>
  load('node-taglib-sharp') as typeof import('node-taglib-sharp');

export type FileFacts = Pick<Details, 'title' | 'artists' | 'album'> & {
  /** Seconds. */
  duration: number;
  hasArt: boolean;
};

const open = <T>(path: string, work: (file: TagFile) => T): T => {
  const file = taglib().File.createFromPath(path);
  try {
    return work(file);
  } finally {
    file.dispose();
  }
};

/** What uploads add to a title, and no release calls itself. */
export const tidyTitle = (title: string): string =>
  title
    .replaceAll(
      /[([][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|hd|4k|mv)\b[^)\]]*[)\]]/gi,
      '',
    )
    .replaceAll(/\s+/g, ' ')
    .trim() || title;

/** What a file's name says, and the folders around it, for a file that says
 *  nothing itself. "01. Artist - Title.mp3", or "Artist/Album/Title.mp3". */
const fromName = (
  path: string,
  root?: string,
): Pick<Details, 'title' | 'artists' | 'album'> => {
  const name = tidyTitle(
    basename(path, extname(path))
      .replaceAll('_', ' ')
      // A track number: "01 ", "01. " or "01 - ". "99 Luftballons" keeps its own.
      .replace(/^(0\d|\d{1,2}(?=\s*[.-]\s))\s*[.-]?\s+/, '')
      .trim(),
  );
  const [first, ...rest] = name.split(' - ');
  const folders = root ? relative(root, dirname(path)).split(sep) : [];
  const [artist, album] = folders.length >= 2 ? folders.slice(-2) : [];
  return rest.length > 0
    ? {
        artists: [first.trim()],
        title: rest.join(' - ').trim(),
        album: album ?? '',
      }
    : { artists: artist ? [artist] : [], title: name, album: album ?? '' };
};

/** A file that can't be read still has a name. */
export const readFacts = (path: string, root?: string): FileFacts => {
  const named = fromName(path, root);
  try {
    return open(path, ({ tag, properties }) => ({
      title: tag.title?.trim() || named.title,
      artists: tag.performers.length > 0 ? tag.performers : named.artists,
      album: tag.album?.trim() || named.album,
      duration: Math.round((properties?.durationMilliseconds ?? 0) / 1000),
      hasArt: frontOf(tag.pictures) !== undefined,
    }));
  } catch {
    return { ...named, duration: 0, hasArt: false };
  }
};

/** Everything the editor shows. */
export const readDetails = (path: string, root?: string): Details => {
  const named = fromName(path, root);
  return open(path, ({ tag }) => ({
    title: tag.title?.trim() || named.title,
    artists: tag.performers.length > 0 ? tag.performers : named.artists,
    album: tag.album || named.album,
    albumArtist: tag.albumArtists.join('; '),
    genre: tag.genres.join('; '),
    year: tag.year || 0,
    track: tag.track || 0,
  }));
};

export const readLyrics = (path: string): string | null => {
  try {
    return open(path, ({ tag }) => tag.lyrics?.trim() || null);
  } catch {
    return null;
  }
};

/** The picture that stands for the song. A file can carry others, and
 *  attachments that only look like pictures. */
const frontOf = (pictures: TagFile['tag']['pictures']) => {
  const { PictureType } = taglib();
  return (
    pictures.find((one) => one.type === PictureType.FrontCover) ??
    pictures.find((one) => one.type !== PictureType.NotAPicture)
  );
};

export const readArt = (
  path: string,
): { data: Uint8Array; type: string } | null => {
  try {
    return open(path, ({ tag }) => {
      const picture = frontOf(tag.pictures);
      if (!picture) return null;
      return {
        data: picture.data.toByteArray(),
        type: picture.mimeType || 'image/jpeg',
      };
    });
  } catch {
    return null;
  }
};

const list = (words: string) =>
  words
    .split(';')
    .map((one) => one.trim())
    .filter(Boolean);

/** The note in a file that Cadence downloaded, or `null`. */
export const readNote = (path: string): string | null => {
  try {
    return open(path, ({ tag }) => tag.comment ?? null);
  } catch {
    return null;
  }
};

/**
 * Changes the file itself. `cover` is a JPEG in base64, `''` to remove the
 * cover, or `null` to leave it. A copy is changed and then takes the file's
 * place, so that a full disk or a crash can't leave half a file.
 */
export const writeDetails = (
  path: string,
  details: Details,
  cover: string | null,
  note?: string,
): void => {
  // A folder of its own, so that no file of somebody's can be in the way. It is
  // hidden, so that a scan passes it by.
  const work = mkdtempSync(join(dirname(path), '.cadence-edit-'));
  const copy = join(work, `edit${extname(path)}`);
  try {
    const { ByteVector, Picture, PictureType } = taglib();
    // Shares the disk's blocks where the disk can, and copies where it can't.
    copyFileSync(path, copy, constants.COPYFILE_FICLONE);
    open(copy, (file) => {
      const { tag } = file;
      tag.title = details.title;
      tag.performers = details.artists;
      tag.album = details.album;
      tag.albumArtists = list(details.albumArtist);
      tag.genres = list(details.genre);
      tag.year = details.year;
      tag.track = details.track;
      if (note !== undefined) tag.comment = note;
      if (cover !== null) {
        const all = tag.pictures;
        const front =
          all.find((one) => one.type === PictureType.FrontCover) ??
          all.find((one) => one.type === PictureType.Other);
        const others = all.filter((one) => one !== front);
        const chosen = cover
          ? [
              Picture.fromFullData(
                ByteVector.fromByteArray(Buffer.from(cover, 'base64')),
                PictureType.FrontCover,
                'image/jpeg',
                'Cover',
              ),
            ]
          : [];
        tag.pictures = [...chosen, ...others];
      }
      file.save();
    });
    renameSync(copy, path);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};
