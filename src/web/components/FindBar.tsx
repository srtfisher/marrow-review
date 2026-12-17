import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.js';

export function FindBar({
  focusNonce, total, current, hidden, onQuery, onStep, onClose,
}: {
  /** Bumped on every ⌘F, so pressing it again with the bar open selects the query. */
  focusNonce: number;
  total: number;
  current: number;
  hidden: number;
  /** `land` asks to go to the first match at once, as Enter does before the pause has passed. */
  onQuery: (query: string, land?: boolean) => void;
  onStep: (dir: 1 | -1) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const sent = useRef('');

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusNonce]);

  // Every line of a large PR is scanned per query; waiting out a burst of typing keeps keystrokes instant.
  useEffect(() => {
    const t = setTimeout(() => { sent.current = value; onQuery(value); }, 100);
    return () => clearTimeout(t);
  }, [value, onQuery]);

  const status = value === '' ? '' : total === 0 ? 'No matches' : `${current + 1} of ${total}${hidden > 0 ? ` · ${hidden} hidden` : ''}`;

  return (
    <div role="search" className="absolute top-2 right-6 z-30 flex items-center gap-1 rounded-md border border-border bg-overlay p-1 shadow-lg">
      <input
        ref={input}
        type="text"
        value={value}
        placeholder="Find in this pull request"
        aria-label="Find in this pull request"
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (sent.current !== value) { sent.current = value; onQuery(value, true); } else onStep(e.shiftKey ? -1 : 1);
          }
          else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'g') { e.preventDefault(); onStep(e.shiftKey ? -1 : 1); }
        }}
        className="w-64 rounded-md border border-border bg-canvas px-2 py-1 text-sm focus:border-accent-emphasis focus:outline-none"
      />
      <span aria-live="polite" className={`min-w-24 px-1 text-xs whitespace-nowrap tabular-nums ${total === 0 && value !== '' ? 'text-danger' : 'text-fg-muted'}`}>{status}</span>
      <button type="button" aria-label="Previous match" title="Previous match (⇧↵)" disabled={total === 0} onClick={() => onStep(-1)} className="rounded p-1 text-fg-muted hover:bg-btn-hover hover:text-fg disabled:opacity-40">
        <Icon name="chevronDown" size={14} className="rotate-180" />
      </button>
      <button type="button" aria-label="Next match" title="Next match (↵)" disabled={total === 0} onClick={() => onStep(1)} className="rounded p-1 text-fg-muted hover:bg-btn-hover hover:text-fg disabled:opacity-40">
        <Icon name="chevronDown" size={14} />
      </button>
      <button type="button" aria-label="Close find" title="Close (esc)" onClick={onClose} className="rounded p-1 text-fg-muted hover:bg-btn-hover hover:text-fg">
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}
