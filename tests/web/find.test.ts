import { test, expect, describe } from 'bun:test';
import { layoutSections } from '../../src/core/group/layout.js';
import { buildCorpus, findMatches, isHidden, marksFor, revealFor, splitTokens, startIndex, step, type FindCard } from '../../src/web/lib/find.js';
import { buildPage, navRows, type ViewOptions } from '../../src/web/lib/rows.js';
import { meatOf } from '../core/group/meat.js';

const view = (over: Partial<ViewOptions> = {}): ViewOptions => ({
  fullDiff: false, revealAll: false, revealed: new Set(), collapsed: new Set(), ...over,
});

const meat = meatOf({
  'src/a.ts': [['const kept = 1', true], ['import { Folded } from "x"', false], ['const other = 2', true]],
  'pnpm-lock.yaml': [['lockfileVersion: 9', false]],
});
const sections = layoutSections(meat, []);
const corpus = (cards: FindCard[] = []) => buildCorpus(meat, sections, cards);
const visibleKeys = (v: ViewOptions) => navRows(buildPage(meat, sections, v)).map((r) => r.key);

describe('findMatches', () => {
  test('finds a line inside a folded hunk and flags it hidden', () => {
    const [m] = findMatches(corpus(), 'folded');
    expect(m!.entry.kind).toBe('line');
    expect(isHidden(m!.entry, meat, view())).toBe(true);
  });

  test('a line on the page is not hidden', () => {
    const [m] = findMatches(corpus(), 'kept');
    expect(isHidden(m!.entry, meat, view())).toBe(false);
  });

  test('finds lines in a dropped file and in a collapsed file', () => {
    const [lock] = findMatches(corpus(), 'lockfileVersion');
    expect(isHidden(lock!.entry, meat, view())).toBe(true);
    const [kept] = findMatches(corpus(), 'kept');
    const sectionKey = kept!.entry.sectionKey;
    expect(isHidden(kept!.entry, meat, view({ collapsed: new Set([`${sectionKey}:0`]) }))).toBe(true);
  });

  test('a lowercase query ignores case, one with a capital does not', () => {
    expect(findMatches(corpus(), 'folded')).toHaveLength(1);
    expect(findMatches(corpus(), 'Folded')).toHaveLength(1);
    expect(findMatches(corpus(), 'FOLDED')).toHaveLength(0);
  });

  test('an empty query matches nothing', () => {
    expect(findMatches(corpus(), '')).toEqual([]);
  });

  test('every occurrence in a line counts', () => {
    expect(findMatches(corpus(), 'o').filter((m) => m.entry.kind === 'line' && m.entry.text === 'const other = 2')).toHaveLength(2);
  });

  test('matches a file path', () => {
    const paths = findMatches(corpus(), 'pnpm').filter((m) => m.entry.kind === 'path');
    expect(paths).toHaveLength(1);
    expect(isHidden(paths[0]!.entry, meat, view())).toBe(false);
  });

  test('a card matches once, on the row it is anchored to', () => {
    const card: FindCard = { id: 'f1', path: 'src/a.ts', side: 'RIGHT', line: 11, text: 'Unused import, unused import' };
    const cards = findMatches(corpus([card]), 'unused');
    expect(cards).toHaveLength(1);
    const entry = cards[0]!.entry;
    expect(entry.kind === 'card' && [entry.cardId, entry.rowKey]).toEqual(['f1', '0:1:0']);
  });

  test('a card anchored to no line in the diff is not searched', () => {
    const card: FindCard = { id: 'f1', path: 'src/a.ts', side: 'RIGHT', line: 999, text: 'Unused import' };
    expect(findMatches(corpus([card]), 'unused')).toEqual([]);
  });
});

describe('revealFor', () => {
  test('opening a folded match puts its row on the page', () => {
    const [m] = findMatches(corpus(), 'folded');
    const opened = revealFor(m!.entry, meat, view());
    expect(m!.entry.kind === 'line' && visibleKeys(opened)).toContain('0:1:0');
    expect(isHidden(m!.entry, meat, opened)).toBe(false);
  });

  test('opening a match in a collapsed file expands the file', () => {
    const [m] = findMatches(corpus(), 'kept');
    const key = `${m!.entry.sectionKey}:0`;
    const opened = revealFor(m!.entry, meat, view({ collapsed: new Set([key]) }));
    expect(opened.collapsed.has(key)).toBe(false);
    expect(visibleKeys(opened)).toContain('0:0:0');
  });

  test('leaves the view alone when the match is already on the page', () => {
    const v = view();
    const [m] = findMatches(corpus(), 'kept');
    expect(revealFor(m!.entry, meat, v)).toBe(v);
  });
});

describe('stepping', () => {
  test('starts at the first match at or after the cursor, wrapping to the top', () => {
    const c = corpus();
    const matches = findMatches(c, 'const');
    const sectionKey = matches[0]!.entry.sectionKey;
    expect(startIndex(matches, c, '0:2:0', sectionKey)).toBe(1);
    expect(startIndex(matches, c, '1:0:0', sections.at(-1)!.key)).toBe(0);
    expect(startIndex(matches, c, null, null)).toBe(0);
  });

  test('wraps both ways', () => {
    expect(step(3, 2, 1)).toBe(0);
    expect(step(3, 0, -1)).toBe(2);
    expect(step(0, 0, 1)).toBe(-1);
  });
});

describe('marks', () => {
  test('groups ranges by row and by file header, and names the current card', () => {
    const card: FindCard = { id: 'f1', path: 'src/a.ts', side: 'RIGHT', line: 1, text: 'a const here' };
    const matches = findMatches(corpus([card]), 'const');
    const marks = marksFor(matches, 1);
    expect(marks.lines.get('0:0:0')).toEqual([{ start: 0, end: 5, current: false }]);
    expect(marks.currentCard).toBe('f1');
  });
});

describe('splitTokens', () => {
  const tokens = [{ content: 'const ' }, { content: 'value' }, { content: ' = 1' }];

  test('cuts tokens at match edges and keeps the text whole', () => {
    const out = splitTokens('const value = 1', tokens, [{ start: 4, end: 8, current: true }]);
    expect(out.map((s) => s.content).join('')).toBe('const value = 1');
    expect(out.filter((s) => s.mark).map((s) => s.content).join('')).toBe('t va');
    expect(out.find((s) => s.content === 'va')!.token).toBe(tokens[1]!);
  });

  test('without highlighting, splits the plain text', () => {
    const out = splitTokens('abcabc', null, [{ start: 0, end: 1, current: false }, { start: 3, end: 4, current: true }]);
    expect(out.map((s) => [s.content, s.mark])).toEqual([['a', 'match'], ['bc', null], ['a', 'current'], ['bc', null]]);
  });

  test('with no ranges, returns the tokens as they were', () => {
    expect(splitTokens('const value = 1', tokens, []).map((s) => s.content)).toEqual(['const ', 'value', ' = 1']);
  });
});
