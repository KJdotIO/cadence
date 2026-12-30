import { expect, test } from '@playwright/test';

import {
  lineAt,
  paragraphs,
  parseCaptions,
  parseLrc,
  parseTtml,
  passages,
  restoreWords,
  shiftLines,
} from './lyrics';

test('reads times, repeated times, offsets and empty lines', () => {
  const lines = parseLrc(
    '[ar:Somebody]\n[offset:500]\n[00:10.50]One\n[00:20.00][00:30.5] Two <00:21.00>more\n[00:40]\nnot a line',
  );
  expect(lines).toEqual([
    { time: 10, text: 'One' },
    { time: 19.5, text: 'Two more' },
    { time: 30, text: 'Two more' },
    { time: 39.5, text: '' },
  ]);
});

test('finds the line being sung', () => {
  const lines = parseLrc('[00:05.00]a\n[00:10.00]b\n[00:15.00]c');
  expect(lineAt(lines, 0)).toBe(-1);
  expect(lineAt(lines, 5)).toBe(0);
  expect(lineAt(lines, 14.9)).toBe(1);
  expect(lineAt(lines, 99)).toBe(2);
});

test('marks the introduction, a break and the ending', () => {
  const lines = parseLrc(
    '[00:20.00]a line of words\n[00:24.00]another line\n[00:60.00]after the solo',
  );
  const parts = passages(lines, 100);
  expect(parts.map((part) => part.sung)).toEqual([
    false,
    true,
    false,
    true,
    false,
  ]);
  expect(parts[0]).toEqual({ from: 0, to: 20, sung: false });
  expect(parts[2].to).toBe(60);
  expect(parts.at(-1)?.to).toBe(100);
});

test('the passages always cover the song without holes', () => {
  const lines = parseLrc('[00:01.00]a\n[00:03.00]b\n[00:09.00]\n[00:50.00]c');
  const parts = passages(lines, 52);
  expect(parts[0].from).toBe(0);
  expect(parts.at(-1)?.to).toBe(52);
  for (const [i, part] of parts.entries()) {
    if (i > 0) expect(part.from).toBe(parts[i - 1].to);
  }
});

test('a song without timed words has no passages', () => {
  expect(passages([], 200)).toEqual([]);
  expect(passages([{ time: 0, text: '' }], 200)).toEqual([]);
});

test('reads lines that say when they end, without the background', () => {
  const lines = parseTtml(
    `<tt><body><div><p begin="00:00:10.500" end="0:12.25" ttm:agent="v1"><span begin="10.5" end="11">Rock</span> <span begin="11" end="12">&amp; ro</span><span>ll</span><span ttm:role="x-bg"><span begin="12">(oh</span> <span>yeah)</span></span></p>
    <p begin="1:02.5" end="65s">It&#39;s<br/>over</p><p begin="70" end="71"><span ttm:role="x-bg">ah</span></p></div></body></tt>`,
  );
  expect(lines).toEqual([
    { time: 10.5, end: 12.25, text: 'Rock & roll' },
    { time: 62.5, end: 65, text: "It's over" },
  ]);
});

test('a long line without an end does not count as a break', () => {
  const words = 'a line that somebody sings slowly and holds for a while';
  const known = passages(
    [
      { time: 0, end: 4, text: words },
      { time: 14, text: 'next' },
    ],
    18,
  );
  expect(known.map(({ from, to, sung }) => [from, to, sung])).toEqual([
    [0, 4, true],
    [4, 14, false],
    [14, 18, true],
  ]);
  const unknown = passages(
    [
      { time: 0, text: words },
      { time: 14, text: 'next' },
    ],
    18,
  );
  expect(unknown.every((part) => part.sung)).toBe(true);
});

test('reads a long text without ends before the test runs out of time', () => {
  expect(parseTtml('<p begin="1s">'.repeat(200_000))).toEqual([]);
  expect(parseTtml(`${'<p '.repeat(200_000)}</p>`)).toEqual([]);
});

test('keeps the time of each word, apart from background voices', () => {
  const [line] = parseTtml(
    '<p begin="1.0" end="3.0"><span begin="1.0" end="1.5">We&apos;re</span> <span begin="1.5" end="3.0">here</span><span ttm:role="x-bg"><span begin="2" end="3">(here)</span></span></p>',
  );
  expect(line.text).toBe("We're here");
  expect(line.words).toEqual([
    { time: 1, end: 1.5, text: "We're " },
    { time: 1.5, end: 3, text: 'here' },
  ]);
});

test('has no word times when only part of a line has them', () => {
  const [line] = parseTtml(
    '<p begin="1.0"><span begin="1.0" end="1.5">One</span> two</p>',
  );
  expect(line).toEqual({ time: 1, text: 'One two' });
});

test('nudges lines and words together without changing the original times', () => {
  const lines = [
    {
      time: 0.05,
      end: 2,
      text: 'Line',
      words: [{ time: 1, end: 2, text: 'Line' }],
    },
  ];
  expect(shiftLines(lines, -100)).toEqual([
    {
      time: 0,
      end: 1.9,
      text: 'Line',
      words: [{ time: 0.9, end: 1.9, text: 'Line' }],
    },
  ]);
  expect(shiftLines(lines, 100)[0].words?.[0].time).toBe(1.1);
  expect(shiftLines(lines, 0)).toBe(lines);
  expect(lines[0].time).toBe(0.05);
});

test('restores only masked words and keeps the original punctuation and times', () => {
  const line = {
    time: 10,
    end: 14,
    text: 'Take ****, then ****!',
    words: ['Take ', '****, ', 'then ', '****!'].map((text, i) => ({
      time: 10 + i,
      end: 11 + i,
      text,
    })),
  };
  const copy = { time: 10.5, text: 'take tea then biscuits' };
  const fixed = restoreWords(line, [copy]);
  expect(fixed.text).toBe('Take tea, then biscuits!');
  expect(fixed.words?.[1]).toEqual({ text: 'tea, ', time: 11, end: 12 });
  expect(fixed.words?.[3]).toEqual({ text: 'biscuits!', time: 13, end: 14 });
  expect(
    restoreWords(line, [copy, { ...copy, text: 'Take milk then biscuits' }]),
  ).toBe(line);
  for (const text of [
    'Take tea and biscuits',
    'Take tea then',
    'Take **** then biscuits',
    'Take two teas then biscuits',
  ]) {
    expect(restoreWords(line, [{ ...copy, text }])).toBe(line);
  }
  expect(restoreWords(line, [{ ...copy, time: 19 }])).toBe(line);
  const short = { time: 10, text: '****', words: [line.words[1]] };
  expect(restoreWords(short, [{ time: 10, text: 'Tea' }])).toBe(short);
});

test('fills half-masked words, and allows one other word to differ', () => {
  const line = (text: string) => ({
    time: 10,
    text,
    words: [{ text, time: 10, end: 12 }],
  });
  const half = line("I'm a sun**** kind of day, ah");
  expect(
    restoreWords(half, [
      { time: 10.2, text: "I'm a sunshining kind of day, yah" },
      { time: 11, text: "I'm a sunshinin' kind of day, ah" },
    ]).text,
  ).toBe("I'm a sunshining kind of day, ah");
  expect(
    restoreWords(half, [{ time: 10, text: "I'm a moonshine kind of day, ah" }]),
  ).toBe(half);
});

test('puts machine captions into sentences with a time for each word', () => {
  const xml =
    '<timedtext><body>' +
    '<p t="1000" d="4000" w="1"><s ac="0">We</s><s t="200" ac="0"> don&#39;t</s></p>' +
    '<p t="1500" d="100" w="1" a="1">\n</p>' +
    '<p t="9000" d="1000" w="1"><s ac="0">stop.</s></p>' +
    '</body></timedtext>';
  const lines = parseCaptions(xml);
  expect(lines.map((line) => line.text)).toEqual(["We don't", 'stop.']);
  expect(lines[0].words?.map((word) => [word.time, word.end])).toEqual([
    [1, 1.2],
    [1.2, 2.1],
  ]);
});

test('keeps the lines of captions that a person wrote', () => {
  expect(parseCaptions('<p t="2000" d="1500">Hello &amp; welcome</p>')).toEqual(
    [{ time: 2, end: 3.5, text: 'Hello & welcome' }],
  );
});

test('sets talk out in paragraphs by chapter and speaker', () => {
  const lines = parseCaptions(
    '<p t="1000" d="900"><s>Hello</s><s t="200"> there.</s></p>' +
      '<p t="2000" d="900"><s>&gt;&gt; Hi.</s></p>' +
      '<p t="3000" d="900"><s>Right,</s></p>' +
      '<p t="10000" d="900"><s>next.</s></p>',
  );
  expect(lines.map((line) => [line.text, line.turn])).toEqual([
    ['Hello there.', undefined],
    ['Hi. Right,', true],
    ['next.', undefined],
  ]);
  const made = paragraphs(lines, [
    { time: 0, title: 'Start' },
    { time: 9.5, title: 'Later' },
  ]);
  expect(made.map((one) => [one.first, one.title])).toEqual([
    [0, 'Start'],
    [1, undefined],
    [2, 'Later'],
  ]);
});
