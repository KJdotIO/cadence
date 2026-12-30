/** Reads and writes what an audio file says about itself. */
import { basename, extname } from 'node:path';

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

/** "Artist - Title.mp3" is how many files are named when they say nothing. */
const fromName = (path: string): Pick<Details, 'title' | 'artists'> => {
  const name = basename(path, extname(path));
  const [first, ...rest] = name.split(' - ');
  return rest.length > 0
    ? { artists: [first.trim()], title: rest.join(' - ').trim() }
    : { artists: [], title: name };
};

/** A file that can't be read still has a name. */
export const readFacts = (path: string): FileFacts => {
  const named = fromName(path);
  try {
    return open(path, ({ tag, properties }) => ({
      title: tag.title?.trim() || named.title,
      artists: tag.performers.length > 0 ? tag.performers : named.artists,
      album: tag.album?.trim() ?? '',
      duration: Math.round((properties?.durationMilliseconds ?? 0) / 1000),
      hasArt: tag.pictures.length > 0,
    }));
  } catch {
    return { ...named, album: '', duration: 0, hasArt: false };
  }
};

/** Everything the editor shows. */
export const readDetails = (path: string): Details => {
  const named = fromName(path);
  return open(path, ({ tag }) => ({
    title: tag.title?.trim() || named.title,
    artists: tag.performers.length > 0 ? tag.performers : named.artists,
    album: tag.album ?? '',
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
