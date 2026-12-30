import { describe, expect, it } from 'vitest';
import changelog from '../../CHANGELOG.md?raw';
import { parseNotes } from '../../src/app/notes';

describe("What's new", () => {
  it('reads headings, items with continuation lines, and leaves comments out', () => {
    const md = '# New\n<!-- for\nauthors -->\n## 2 May 2027\n### Quiz\n- one\n  more\n- two\n\nplain\n';
    expect(parseNotes(md)).toEqual([
      { kind: 'title', text: 'New' },
      { kind: 'date', text: '2 May 2027' },
      { kind: 'topic', text: 'Quiz' },
      { kind: 'item', text: 'one more' },
      { kind: 'item', text: 'two' },
      { kind: 'text', text: 'plain' },
    ]);
  });

  it('CHANGELOG.md is in the format the app shows, by date, newest first', () => {
    const blocks = parseNotes(changelog);
    expect(blocks[0]).toEqual({ kind: 'title', text: "What's new" });
    expect(blocks[1]?.kind).toBe('date');
    const dates = blocks.filter((b) => b.kind === 'date').map((b) => b.text);
    for (const d of dates) expect(d).toMatch(/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
    const times = dates.map((d) => Date.parse(d));
    expect(times).not.toContain(NaN);
    expect(times).toEqual([...new Set(times)].sort((a, b) => b - a));
    expect(blocks.some((b) => b.kind === 'item')).toBe(true);
    // the app shows plain text: a stray line or Markdown emphasis, code or link would appear raw
    expect(blocks.filter((b) => b.kind === 'text' || /[*`]|\]\(/.test(b.text))).toEqual([]);
  });
});
