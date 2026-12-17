import { placeByRow } from './anchor.js';
import { hunkRows, hunkShown, type LineRow, type ViewOptions } from './rows.js';
import type { LayoutSection, MeatResult, Side } from './types.js';

/** Anything drawn as a card under a line: a finding, a draft comment, or a GitHub thread. */
export interface FindCard {
  id: string;
  path: string;
  side?: Side;
  line: number | null;
  text: string;
}

interface At { sectionKey: string; fileIndex: number }
interface OnRow extends At { hunkIndex: number; rowKey: string }

export type FindEntry =
  | (At & { kind: 'path'; text: string })
  | (OnRow & { kind: 'line'; text: string })
  | (OnRow & { kind: 'card'; cardId: string; text: string });

export interface FindMatch {
  entry: FindEntry;
  entryIndex: number;
  start: number;
  end: number;
}

export interface MarkRange { start: number; end: number; current: boolean }

/**
 * Everything searchable, in page order, over every hunk rather than the ones on
 * the page: folded hunks and collapsed files are exactly what browser find misses.
 */
export function buildCorpus(meat: MeatResult, sections: LayoutSection[], cards: FindCard[]): FindEntry[] {
  const all: LineRow[] = [];
  const perFile: Array<{ at: At; path: string; rows: LineRow[] }> = [];
  for (const section of sections) {
    for (const layout of section.files) {
      const meatFile = meat.files[layout.fileIndex];
      if (!meatFile) continue;
      const rows = layout.hunks.flatMap((h) => hunkRows(section.key, layout.fileIndex, meatFile, h));
      all.push(...rows);
      perFile.push({ at: { sectionKey: section.key, fileIndex: layout.fileIndex }, path: meatFile.file.path, rows });
    }
  }
  const { byRow } = placeByRow(all, cards);
  const entries: FindEntry[] = [];
  for (const { at, path, rows } of perFile) {
    entries.push({ kind: 'path', ...at, text: path });
    for (const r of rows) {
      const onRow = { ...at, hunkIndex: r.hunkIndex, rowKey: r.key };
      entries.push({ kind: 'line', ...onRow, text: r.line.text });
      for (const card of byRow.get(r.key) ?? []) entries.push({ kind: 'card', ...onRow, cardId: card.id, text: card.text });
    }
  }
  return entries;
}

/** Plain substring, case-insensitive unless the query has a capital in it. A card counts once, since it is outlined rather than marked. */
export function findMatches(corpus: FindEntry[], query: string): FindMatch[] {
  if (query === '') return [];
  const fold = query === query.toLowerCase();
  const needle = fold ? query.toLowerCase() : query;
  const matches: FindMatch[] = [];
  corpus.forEach((entry, entryIndex) => {
    const hay = fold ? entry.text.toLowerCase() : entry.text;
    let from = hay.indexOf(needle);
    while (from !== -1) {
      matches.push({ entry, entryIndex, start: from, end: from + needle.length });
      if (entry.kind === 'card') return;
      from = hay.indexOf(needle, from + needle.length);
    }
  });
  return matches;
}

function collapseKey(entry: FindEntry): string {
  return `${entry.sectionKey}:${entry.fileIndex}`;
}

/** Whether landing on the match has to open something first. A file header is always on the page. */
export function isHidden(entry: FindEntry, meat: MeatResult, view: ViewOptions): boolean {
  if (entry.kind === 'path') return false;
  const meatFile = meat.files[entry.fileIndex];
  if (!meatFile) return false;
  return view.collapsed.has(collapseKey(entry)) || !hunkShown(meatFile, entry.fileIndex, entry.hunkIndex, view);
}

/** The view with the match's hunk and file opened; the same object when nothing needed opening. */
export function revealFor(entry: FindEntry, meat: MeatResult, view: ViewOptions): ViewOptions {
  if (!isHidden(entry, meat, view) || entry.kind === 'path') return view;
  const collapsed = new Set(view.collapsed);
  collapsed.delete(collapseKey(entry));
  const meatFile = meat.files[entry.fileIndex];
  const revealed = meatFile && !hunkShown(meatFile, entry.fileIndex, entry.hunkIndex, view)
    ? new Set([...view.revealed, `${entry.fileIndex}:${entry.hunkIndex}`])
    : view.revealed;
  return { ...view, collapsed, revealed };
}

/** Where stepping starts: the first match at or after the cursor's line, wrapping to the top. */
export function startIndex(matches: FindMatch[], corpus: FindEntry[], cursorKey: string | null, cursorSection: string | null): number {
  if (matches.length === 0) return -1;
  const at = corpus.findIndex((e) => e.kind === 'line' && e.rowKey === cursorKey && e.sectionKey === cursorSection);
  if (at === -1) return 0;
  const i = matches.findIndex((m) => m.entryIndex >= at);
  return i === -1 ? 0 : i;
}

export function step(count: number, i: number, dir: 1 | -1): number {
  if (count === 0) return -1;
  return (((i + dir) % count) + count) % count;
}

export interface FindMarks {
  lines: Map<string, MarkRange[]>;
  paths: Map<string, MarkRange[]>;
  cards: Set<string>;
  currentCard: string | null;
}

export function marksFor(matches: FindMatch[], current: number): FindMarks {
  const marks: FindMarks = { lines: new Map(), paths: new Map(), cards: new Set(), currentCard: null };
  matches.forEach((m, i) => {
    const range = { start: m.start, end: m.end, current: i === current };
    const { entry } = m;
    if (entry.kind === 'card') {
      marks.cards.add(entry.cardId);
      if (range.current) marks.currentCard = entry.cardId;
      return;
    }
    const [map, key] = entry.kind === 'line' ? [marks.lines, entry.rowKey] : [marks.paths, collapseKey(entry)];
    map.set(key, [...(map.get(key) ?? []), range]);
  });
  return marks;
}

export interface Segment<T> { token: T | null; content: string; mark: 'match' | 'current' | null }

/** Cuts highlighted tokens at the match boundaries; the contents still join back to the line. */
export function splitTokens<T extends { content: string }>(text: string, tokens: T[] | null | undefined, ranges: MarkRange[]): Segment<T>[] {
  const source: Array<{ token: T | null; content: string }> = tokens ? tokens.map((t) => ({ token: t, content: t.content })) : [{ token: null, content: text }];
  const cuts = new Set<number>();
  for (const r of ranges) { cuts.add(r.start); cuts.add(r.end); }
  const markAt = (offset: number): Segment<T>['mark'] => {
    const r = ranges.find((x) => offset >= x.start && offset < x.end);
    return r ? (r.current ? 'current' : 'match') : null;
  };
  const out: Segment<T>[] = [];
  let offset = 0;
  for (const { token, content } of source) {
    let from = 0;
    for (let i = 1; i <= content.length; i++) {
      if (i === content.length || cuts.has(offset + i)) {
        if (i > from) out.push({ token, content: content.slice(from, i), mark: markAt(offset + from) });
        from = i;
      }
    }
    offset += content.length;
  }
  return out;
}
