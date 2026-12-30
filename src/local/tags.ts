/** Reads and writes what an audio file says about itself. */
import { basename, extname } from 'node:path';

import { File as TagFile } from 'node-taglib-sharp';

export type Tags = {
  title: string;
  artists: string[];
  album: string;
};

export type FileFacts = Tags & {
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
const fromName = (path: string): Pick<Tags, 'title' | 'artists'> => {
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

/** Changes the file itself. */
export const writeTags = (path: string, tags: Tags): void =>
  open(path, (file) => {
    file.tag.title = tags.title;
    file.tag.performers = tags.artists;
    file.tag.album = tags.album;
    file.save();
  });
