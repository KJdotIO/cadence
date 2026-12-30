/** Reads and writes what an audio file says about itself. */
import { basename, dirname, extname, relative, sep } from 'node:path';

import {
  ByteVector,
  File as TagFile,
  Picture,
  PictureType,
} from 'node-taglib-sharp';

import type { Details } from '@/engine/types';

export type FileFacts = Pick<Details, 'title' | 'artists' | 'album'> & {
  /** Seconds. */
  duration: number;
  hasArt: boolean;
};

const open = <T>(path: string, work: (file: TagFile) => T): T => {
  const file = TagFile.createFromPath(path);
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
      hasArt: tag.pictures.length > 0,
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
    lyrics: tag.lyrics ?? '',
  }));
};

export const readLyrics = (path: string): string | null => {
  try {
    return open(path, ({ tag }) => tag.lyrics?.trim() || null);
  } catch {
    return null;
  }
};

export const readArt = (
  path: string,
): { data: Uint8Array; type: string } | null => {
  try {
    return open(path, ({ tag }) => {
      const picture = tag.pictures[0];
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

/** Changes the file itself. `cover` is a JPEG in base64, `''` to remove the
 *  cover, or `null` to leave it. */
export const writeDetails = (
  path: string,
  details: Details,
  cover: string | null,
): void =>
  open(path, (file) => {
    const { tag } = file;
    tag.title = details.title;
    tag.performers = details.artists;
    tag.album = details.album;
    tag.albumArtists = list(details.albumArtist);
    tag.genres = list(details.genre);
    tag.year = details.year;
    tag.track = details.track;
    tag.lyrics = details.lyrics;
    if (cover !== null) {
      tag.pictures = cover
        ? [
            Picture.fromFullData(
              ByteVector.fromByteArray(Buffer.from(cover, 'base64')),
              PictureType.FrontCover,
              'image/jpeg',
              'Cover',
            ),
          ]
        : [];
    }
    file.save();
  });
