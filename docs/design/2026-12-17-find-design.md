# Find across the pull request

**Date:** 2026-12-17
**Status:** approved design (reviewed in conversation), implemented
**Size:** small: one pure module in `src/web/lib`, a find bar, highlights in rows and cards

## Why

The browser's own find only sees the DOM, and marrow keeps a lot out of it on purpose:
hunks the abridgement folded, files dropped whole, and files collapsed to their header. On
a large pull request, ⌘F said "0 matches" for code that was in the diff, which is a
shortfall presented as an answer.

## What was asked for

> "allow cmd+f to search across changes in a pr"

Then, on being asked: search everything and open a hidden match when you land on it. Match
file paths, findings, and comments and threads as well as code.

## Decisions

| Decision | Choice | Why |
|---|---|---|
| Key | ⌘F / Ctrl+F, taken from the browser with `preventDefault`, even from inside a text box; not while a modal dialog is open | Native find cannot see folds, and two finds on one key is worse than one. |
| Scope | Every hunk of every file in page order (`buildCorpus`), not `buildPage`'s visible blocks; file paths; findings, draft comments and threads as currently filtered | "Nothing is hidden" applies to search too. Cards follow the toggles because a match must point at something the page can show. |
| Matching | Plain substring; case-insensitive unless the query has a capital | Smart case is what editors do; regex is not worth a mode. |
| Typing | Matches update after a 100ms pause; the first match at or after the cursor becomes current, and the page scrolls to it only if it is already on the page | A half-typed query must not unfold anything. |
| Enter | Lands on the current match (opening its hunk or file first), then steps; ⇧↵ steps back; both wrap. ⌘G / ⇧⌘G do the same. | Opening is the deliberate act. |
| Opening | Adds `${fileIndex}:${hunkIndex}` to `revealed` and drops the file from `collapsed` (`revealFor`), using the same `hunkShown` rule `buildBlocks` uses | One visibility rule, so search and the page cannot disagree about what is hidden. |
| Count | `3 of 12 · 4 hidden`; `No matches` in `danger` | The hidden count says why a match is not on screen yet. |
| Highlight | Lines and paths: a substring wash, the current match stronger with a ring. Cards: an outline, stronger when current. | Marking text inside rendered Markdown is not worth what it costs. |
| Escape | Closes the bar and clears every mark; what it opened stays open | The reader went there on purpose. |

## Rejected

- Letting native find through on a second ⌘F. It finds a different set of things, and the
  count would silently disagree with the bar's.
- Revealing everything that matches as you type. A one-letter query would unfold the
  whole pull request.
