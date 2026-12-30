import changelog from '../../CHANGELOG.md?raw';

/**
 * "What's new" (plan step F3): `CHANGELOG.md`, the release notes, shown in
 * the app as it is in the repository, in a sheet over the whole screen.
 */

export interface NotesBlock {
  readonly kind: 'title' | 'version' | 'topic' | 'item' | 'text';
  readonly text: string;
}

const PREFIXES = [
  ['### ', 'topic'],
  ['## ', 'version'],
  ['# ', 'title'],
  ['- ', 'item'],
] as const;

/** The notes' lines as blocks: headings, "- " items (indented lines continue them) and plain text. HTML comments are left out. */
export function parseNotes(markdown: string): NotesBlock[] {
  const out: NotesBlock[] = [];
  for (const line of markdown.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const last = out[out.length - 1];
    const prefix = PREFIXES.find(([p]) => line.startsWith(p));
    if (prefix) out.push({ kind: prefix[1], text: line.slice(prefix[0].length).trim() });
    else if (/^\s/.test(line) && last?.kind === 'item') out[out.length - 1] = { kind: 'item', text: `${last.text} ${line.trim()}` };
    else out.push({ kind: 'text', text: line.trim() });
  }
  return out;
}

const TAGS = { title: 'h1', version: 'h2', topic: 'h3', item: 'li', text: 'p' } as const;

function renderNotes(blocks: readonly NotesBlock[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const b of blocks) {
    const e = document.createElement(TAGS[b.kind]);
    e.textContent = b.text;
    if (b.kind !== 'item') {
      out.push(e);
      continue;
    }
    let list = out[out.length - 1];
    if (list?.tagName !== 'UL') out.push((list = document.createElement('ul')));
    list.append(e);
  }
  return out;
}

export interface NotesSheet {
  readonly element: HTMLDialogElement;
  open(): void;
}

export function createNotesSheet(markdown: string = changelog): NotesSheet {
  const blocks = parseNotes(markdown);
  const element = document.createElement('dialog');
  element.id = 'notes';
  element.setAttribute('aria-labelledby', 'notes-title');
  const title = document.createElement('h1');
  title.id = 'notes-title';
  title.textContent = blocks.find((b) => b.kind === 'title')?.text ?? "What's new";
  const close = document.createElement('button');
  close.type = 'button';
  close.id = 'notes-close';
  close.textContent = 'Close';
  close.addEventListener('click', () => element.close());
  const head = document.createElement('header');
  head.append(title, close);
  const body = document.createElement('div');
  body.id = 'notes-body';
  body.tabIndex = 0; // scrollable by keyboard
  body.append(...renderNotes(blocks.filter((b) => b.kind !== 'title')));
  element.append(head, body);
  return {
    element,
    open() {
      if (!element.open) element.showModal();
      body.scrollTop = 0;
    },
  };
}
