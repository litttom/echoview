import { describe, expect, it } from 'vitest';
import changelog from '../../CHANGELOG.md?raw';
import { parseNotes } from '../../src/app/notes';

describe("What's new", () => {
  it('reads headings, items with continuation lines, and leaves comments out', () => {
    const md = '# New\n<!-- for\nauthors -->\n## Version 2\n### Quiz\n- one\n  more\n- two\n\nplain\n';
    expect(parseNotes(md)).toEqual([
      { kind: 'title', text: 'New' },
      { kind: 'version', text: 'Version 2' },
      { kind: 'topic', text: 'Quiz' },
      { kind: 'item', text: 'one more' },
      { kind: 'item', text: 'two' },
      { kind: 'text', text: 'plain' },
    ]);
  });

  it('CHANGELOG.md has a title, a version and items, in the format the app shows', () => {
    const blocks = parseNotes(changelog);
    expect(blocks[0]).toEqual({ kind: 'title', text: "What's new" });
    expect(blocks[1]?.kind).toBe('version');
    expect(blocks.some((b) => b.kind === 'item')).toBe(true);
    // the app shows plain text: a stray line or Markdown emphasis, code or link would appear raw
    expect(blocks.filter((b) => b.kind === 'text' || /[*`]|\]\(/.test(b.text))).toEqual([]);
  });
});
