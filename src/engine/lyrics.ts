import type { LyricLine } from './types';

const stamp = /\[(\d+):(\d+)(?:[.:](\d+))?\]/g;

/** Reads timed lyrics in the LRC format. */
export const parseLrc = (text: string): LyricLine[] => {
  const offset = Number(/\[offset:\s*([+-]?\d+)\s*\]/i.exec(text)?.[1] ?? 0);
  const lines: LyricLine[] = [];
  for (const raw of text.split('\n')) {
    const times = [...raw.matchAll(stamp)];
    if (times.length === 0) continue;
    const words = raw
      .replaceAll(stamp, '')
      .replaceAll(/<\d+:\d+(?:[.:]\d+)?>/g, '')
      .replaceAll(/\s+/g, ' ')
      .trim();
    for (const [, minutes, seconds, fraction = '0'] of times) {
      const time =
        Number(minutes) * 60 + Number(seconds) + Number(`0.${fraction}`);
      // A positive offset means the words come sooner.
      lines.push({ time: Math.max(0, time - offset / 1000), text: words });
    }
  }
  return lines.toSorted((a, b) => a.time - b.time);
};

/** The other way round: plain lines without times, or in the LRC format. */
export const toLrc = (found: { synced: boolean; lines: LyricLine[] }): string =>
  found.lines
    .map(({ time, text }) => {
      if (!found.synced) return text;
      // Whole hundredths first, so that 59.999 does not become 60 seconds.
      const all = Math.round(time * 100);
      const minutes = String(Math.floor(all / 6000)).padStart(2, '0');
      const seconds = ((all % 6000) / 100).toFixed(2).padStart(5, '0');
      return `[${minutes}:${seconds}] ${text}`;
    })
    .join('\n');

/** Reads "1:02.5", "00:01:02.500" or "62.5s" as seconds. */
const seconds = (text: string | undefined): number | undefined => {
  if (!text) return undefined;
  const total = text
    .replace(/s$/, '')
    .split(':')
    .reduce((sum, part) => sum * 60 + Number(part), 0);
  return Number.isFinite(total) ? total : undefined;
};

const signs: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};
const readable = (text: string) =>
  text.replaceAll(/&(#x?[\da-f]+|\w+);/gi, (all, name: string) => {
    if (!name.startsWith('#')) return signs[name] ?? all;
    const code = /^#x/i.test(name)
      ? Number.parseInt(name.slice(2), 16)
      : Number(name.slice(1));
    return code > 0 && code <= 0x10_ff_ff ? String.fromCodePoint(code) : all;
  });

/**
 * Reads timed lyrics in the TTML format, one line for each paragraph. Parts
 * with a role are background voices, translations or spellings, and are left
 * out.
 */
export const parseTtml = (text: string): LyricLine[] => {
  const lines: LyricLine[] = [];
  // Cut at each end first. A search for the end from every start would take
  // for ever in a long text without ends.
  for (const part of text.split('</p>').slice(0, -1)) {
    const [, attributes, inside] = /<p\b([^<>]*)>([\s\S]*)/.exec(part) ?? [];
    if (inside === undefined) continue;
    const time = seconds(/\bbegin="([^"]+)"/.exec(attributes)?.[1]);
    const end = seconds(/\bend="([^"]+)"/.exec(attributes)?.[1]);
    if (time === undefined) continue;
    let words = '';
    /** How deep we are inside a part that is left out. */
    let aside = 0;
    for (const [piece] of inside.matchAll(/<[^<>]+>|[^<]+/g)) {
      if (piece.startsWith('</')) aside = Math.max(0, aside - 1);
      else if (!piece.startsWith('<')) words += aside > 0 ? '' : piece;
      else if (piece.endsWith('/>')) words += ' ';
      else if (aside > 0 || /\brole="/.test(piece)) aside++;
    }
    words = readable(words).replaceAll(/\s+/g, ' ').trim();
    if (words) lines.push({ time, text: words, ...(end && { end }) });
  }
  return lines.toSorted((a, b) => a.time - b.time);
};

/** Shorter breaks than this are breaths, not breaks. */
export const BREAK = 7;

type Passage = { from: number; to: number; sung: boolean };

/**
 * Splits a song into sung passages and instrumental ones. Some timed lyrics do
 * not say when a line ends. Then its length is estimated from its words, and
 * rather too long: dots while somebody sings are worse than dots that are late.
 */
export const passages = (lines: LyricLine[], duration: number): Passage[] => {
  const out: Passage[] = [];
  if (duration <= 0) return out;
  const push = (from: number, to: number, sung: boolean) => {
    if (to - from < 0.05) return;
    const last = out.at(-1);
    if (last?.sung === sung) last.to = to;
    else out.push({ from, to, sung });
  };

  let end = 0;
  for (const [i, line] of lines.entries()) {
    if (!line.text || line.time >= duration) continue;
    if (line.time - end >= BREAK) push(end, line.time, false);
    const from = line.time - end >= BREAK ? line.time : end;
    const next = lines[i + 1]?.time ?? duration;
    const spoken = line.end ?? line.time + Math.max(4, line.text.length * 0.13);
    // Up to the next line when it comes soon, otherwise the estimate.
    end = Math.min(duration, next - spoken < BREAK ? next : spoken);
    push(from, end, true);
  }
  if (out.length === 0) return out;
  push(end, duration, duration - end < BREAK);
  return out;
};

/** The line being sung at a moment, or -1 before the first one. */
export const lineAt = (lines: LyricLine[], time: number): number => {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle].time <= time) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
};
