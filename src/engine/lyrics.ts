import type { LyricLine } from './types';

// Keep the source untouched. The seek bar, line links and word fills all
// use the same times as the lyrics panel.
export const shiftLines = (lines: LyricLine[], offset: number): LyricLine[] => {
  if (!offset) return lines;
  const shift = (time: number) => Math.max(0, time + offset / 1000);
  return lines.map((line) => ({
    ...line,
    time: shift(line.time),
    ...(line.end !== undefined && { end: shift(line.end) }),
    ...(line.words && {
      words: line.words.map((word) => ({
        ...word,
        time: shift(word.time),
        end: shift(word.end),
      })),
    }),
  }));
};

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
export const readable = (text: string) =>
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
    const timed: NonNullable<LyricLine['words']> = [];
    let word: (typeof timed)[number] | null = null;
    /** False once some of the line has no time of its own. */
    let whole = true;
    const add = (text: string) => {
      words += text;
      if (word) word.text += text;
      else if (timed.length > 0 && !text.trim()) timed.at(-1)!.text += text;
      else if (text.trim()) whole = false;
    };
    for (const [piece] of inside.matchAll(/<[^<>]+>|[^<]+/g)) {
      if (piece.startsWith('</')) {
        if (aside > 0) aside--;
        else if (word) {
          timed.push(word);
          word = null;
        }
      } else if (!piece.startsWith('<')) {
        if (aside === 0) add(piece);
      } else if (piece.endsWith('/>')) add(' ');
      else if (aside > 0 || /\brole="/.test(piece)) aside++;
      else {
        const from = seconds(/\bbegin="([^"]+)"/.exec(piece)?.[1]);
        const to = seconds(/\bend="([^"]+)"/.exec(piece)?.[1]);
        if (from !== undefined && to !== undefined) {
          word = { time: from, end: to, text: '' };
        }
      }
    }
    words = readable(words).replaceAll(/\s+/g, ' ').trim();
    if (!words) continue;
    const sung = timed.map((one) => ({
      ...one,
      text: readable(one.text).replaceAll(/\s+/g, ' '),
    }));
    lines.push({
      time,
      text: words,
      ...(end && { end }),
      ...(whole && sung.length > 0 && { words: sung }),
    });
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

export const masked = (line: LyricLine): boolean =>
  !!line.words?.length && /\*{2,}/.test(line.text);

// An asterisk is part of its word, as in "mother****".
const tokens = (text: string) =>
  text.match(/[\p{L}\p{M}\p{N}*]+(?:['’–-][\p{L}\p{M}\p{N}*]+)*/gu) ?? [];
const normal = (word: string) => word.toLowerCase().replaceAll('’', "'");
/** Copies write "motherfucking" and "motherfuckin'" for the same word. */
const spoken = (word: string) => normal(word).replace(/ing$/, 'in');

/** What `word` says under each mask in `part`, or `null` if it is another
 *  word. A plain scan: a pattern made from somebody's text could hang. */
const unmask = (part: string, word: string): string[] | null => {
  const pieces = normal(part).split(/\*{2,}/);
  const whole = normal(word);
  const last = pieces.at(-1)!;
  const end = whole.length - last.length;
  if (!whole.startsWith(pieces[0]) || !whole.endsWith(last)) return null;
  const found: string[] = [];
  let from = pieces[0].length;
  for (let i = 1; i < pieces.length; i++) {
    // Every mask hides at least one letter.
    const to =
      i === pieces.length - 1 ? end : whole.indexOf(pieces[i], from + 1);
    if (to <= from || to > end) return null;
    // As the copy writes it, with its capitals.
    found.push(word.slice(from, to));
    from = to + pieces[i].length;
  }
  return found;
};

/** What a copy of the line says under each mask, or `null` if it is another
 *  line. One other word may differ, such as "ah" and "yah", in a long line. */
const under = (original: string[], words: string[]): string[] | null => {
  if (words.length !== original.length) return null;
  const found: string[] = [];
  let differ = 0;
  for (const [i, part] of original.entries()) {
    if (!part.includes('**')) {
      if (normal(part) !== normal(words[i])) differ++;
      continue;
    }
    const hidden = unmask(part, words[i]);
    if (!hidden) return null;
    found.push(...hidden);
  }
  return differ <= (original.length >= 6 ? 1 : 0) ? found : null;
};

// Two or more other words must identify the line. Copies that disagree about
// a hidden word leave it hidden.
export const restoreWords = (
  line: LyricLine,
  reference: LyricLine[],
): LyricLine => {
  if (!masked(line) || !line.words) return line;
  const original = tokens(line.text);
  if (original.filter((token) => !token.includes('*')).length < 2) return line;
  const readings = reference
    .filter(
      (other) =>
        Math.abs(other.time - line.time) <= 2 && !other.text.includes('*'),
    )
    .toSorted(
      (a, b) => Math.abs(a.time - line.time) - Math.abs(b.time - line.time),
    )
    .flatMap((other) => {
      const found = under(original, tokens(other.text));
      return found ? [found] : [];
    });
  if (new Set(readings.map((one) => one.map(spoken).join(' '))).size !== 1)
    return line;
  const replacements = readings[0];
  let index = 0;
  const words = line.words.map((word) => ({
    ...word,
    text: word.text.replaceAll(
      /\*{2,}/g,
      (mask) => replacements[index++] ?? mask,
    ),
  }));
  const text = words
    .map((word) => word.text)
    .join('')
    .trim();
  if (index !== replacements.length || text.includes('*')) return line;
  return { ...line, text, words };
};

const entities: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&amp;': '&',
};
const spokenText = (markup: string) =>
  markup
    .replaceAll(/&(?:lt|gt|quot|amp|#39);/g, (found) => entities[found])
    // How captions mark that somebody else starts to speak.
    .replaceAll('>>', '')
    .replaceAll(/\s+/g, ' ')
    .trim();
const millis = (head: string, name: 't' | 'd') =>
  Number(new RegExp(` ${name}="(\\d+)"`).exec(head)?.[1] ?? 0);

/** How long one spoken word stays lit at most, when a pause follows it. */
const SPOKEN = 0.9;

/**
 * Reads YouTube's captions (its `srv3` XML) as lines to follow along with.
 * Machine captions say when each word is said, so they are put together into
 * sentences. Captions that a person wrote keep their own lines. The text is
 * from elsewhere, so it is split apart rather than matched as a whole.
 */
export const parseCaptions = (xml: string): LyricLine[] => {
  const written: LyricLine[] = [];
  const said: { time: number; text: string; turn: boolean }[] = [];
  // How captions mark that somebody else starts to speak.
  let turned = false;
  const speaks = (markup: string) => /(>|&gt;){2}/.test(markup);
  for (const chunk of xml.split('</p>')) {
    const start = chunk.lastIndexOf('<p ');
    const open = chunk.indexOf('>', start);
    if (start < 0 || open < 0) continue;
    const head = chunk.slice(start, open);
    if (head.includes(' a="1"')) continue;
    const time = millis(head, 't');
    const body = chunk.slice(open + 1);
    if (!body.includes('<s')) {
      const text = spokenText(body);
      const end = (time + millis(head, 'd')) / 1000;
      turned ||= speaks(body);
      if (!text) continue;
      written.push({
        time: time / 1000,
        text,
        end,
        ...(turned && { turn: true }),
      });
      turned = false;
      continue;
    }
    for (const part of body.split('</s>')) {
      const from = part.lastIndexOf('<s');
      const to = part.indexOf('>', from);
      if (from < 0 || to < 0) continue;
      const text = spokenText(part.slice(to + 1));
      const offset = millis(part.slice(from, to), 't');
      turned ||= speaks(part.slice(to + 1));
      if (!text) continue;
      said.push({ time: (time + offset) / 1000, text, turn: turned });
      turned = false;
    }
  }
  if (said.length === 0) return written;

  const lines: LyricLine[] = [];
  let words: NonNullable<LyricLine['words']> = [];
  let length = 0;
  let turn = false;
  for (const [i, { time, text, turn: starts }] of said.entries()) {
    if (words.length === 0) turn = starts;
    const next = said[i + 1];
    const end = Math.min(next?.time ?? time + SPOKEN, time + SPOKEN);
    words.push({ time, end, text: `${text} ` });
    length += text.length + 1;
    const sentence = length >= 30 && /[.?!]$/.test(text);
    const held =
      next && !next.turn && !sentence && length < 90 && next.time - time <= 3;
    if (held) continue;
    words.at(-1)!.text = text;
    lines.push({
      ...(turn && { turn: true }),
      time: words[0].time,
      end,
      words,
      text: words.map((word) => word.text).join(''),
    });
    words = [];
    length = 0;
  }
  return lines;
};

export type Paragraph = {
  time: number;
  /** The chapter that starts here. */
  title?: string;
  /** Where its first line stands among all the lines. */
  first: number;
  lines: LyricLine[];
};

/** Past this many letters the next sentence starts a new paragraph, and past
 *  the second it starts one even in the middle of a sentence. */
const FULL = 350;
const LONGEST = 700;

/** Talk set out to be read: a new paragraph for each chapter, each change of
 *  speaker, a long pause, or enough said. */
export const paragraphs = (
  lines: LyricLine[],
  chapters: { time: number; title: string }[] = [],
): Paragraph[] => {
  const made: Paragraph[] = [];
  let length = 0;
  let chapter = 0;
  for (const [i, line] of lines.entries()) {
    let title: string | undefined;
    // A chapter starts with the first line that is mostly inside it.
    const until = lines[i + 1]?.time ?? Infinity;
    const middle = Math.min(line.time + 2, (line.time + until) / 2);
    while (chapters[chapter] && chapters[chapter].time <= middle)
      title = chapters[chapter++].title;
    const before = lines[i - 1];
    const fresh =
      !before ||
      title !== undefined ||
      line.turn ||
      line.time - (before.end ?? before.time) > 3 ||
      (length >= FULL && /[.?!]$/.test(before.text)) ||
      length >= LONGEST;
    if (fresh) {
      made.push({ time: line.time, title, first: i, lines: [] });
      length = 0;
    }
    made.at(-1)!.lines.push(line);
    length += line.text.length + 1;
  }
  return made;
};
