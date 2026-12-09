import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { columnLabelStyle, cssString, MAX_COLUMNS, ownColumnStyle } from './table-labels';

// M16 plan section 6, part a. A list is one table in the page, shown as cards when its frame is
// narrow: each cell reads its column's name from a custom property the table sets once. These
// tests hold the naming, and read the source to see that no list is left out. How the cards look
// and what a screen reader hears is checked in the browser (e2e/m16-responsive.spec.ts).

const root = fileURLToPath(new URL('../', import.meta.url));

function sources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sources(path));
    else if (entry.name.endsWith('.tsx')) found.push(path);
  }
  return found;
}

const files = [...sources('app'), ...sources('components')].map((path) => ({
  path: relative('.', path),
  text: readFileSync(join(root, path), 'utf8'),
}));
const css = readFileSync(join(root, 'app/globals.css'), 'utf8');

/** The source from each table's opening tag to its closing one. */
function tables(text: string, open: RegExp, close: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(open)) {
    const end = text.indexOf(close, match.index);
    found.push(text.slice(match.index, end === -1 ? undefined : end));
  }
  return found;
}

/** The items of the array literal that opens at `from` (a `[`), split at its own commas. */
function topLevelItems(text: string, from: number): string[] {
  const items: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let item = '';
  for (let index = from; index < text.length; index += 1) {
    const char = text[index]!;
    if (quote) {
      item += char;
      if (char === '\\') {
        index += 1;
        item += text[index] ?? '';
      } else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    if (char === '[' || char === '(' || char === '{') {
      depth += 1;
      if (depth === 1) continue;
    }
    if (char === ']' || char === ')' || char === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
    if (char === ',' && depth === 1) {
      items.push(item.trim());
      item = '';
      continue;
    }
    item += char;
  }
  if (item.trim()) items.push(item.trim());
  return items;
}

describe('M16 NFR-DEV a list reads as cards on a narrow card', () => {
  it('writes a column name as a CSS string', () => {
    expect(cssString('Amount')).toBe('"Amount"');
    expect(cssString('Paid "in full"')).toBe('"Paid \\"in full\\""');
    expect(cssString('A\\B')).toBe('"A\\\\B"');
    expect(cssString('Still to\npay GRA')).toBe('"Still to pay GRA"');
  });

  it('numbers the columns from 1 in the order they are shown', () => {
    expect(columnLabelStyle(['Received', 'Tenant and unit', 'Amount'])).toEqual({
      '--col-1': '"Received"',
      '--col-2': '"Tenant and unit"',
      '--col-3': '"Amount"',
    });
  });

  it('leaves out a column that is not shown, so the ones after it move up', () => {
    const canBank = false;
    expect(columnLabelStyle(['Collector', canBank && 'Banking', null, undefined, 'Held'])).toEqual({
      '--col-1': '"Collector"',
      '--col-2': '"Held"',
    });
  });

  it('keeps a column with an empty name in its place', () => {
    expect(columnLabelStyle(['Name', '', 'Role'])).toEqual({
      '--col-1': '"Name"',
      '--col-2': '""',
      '--col-3': '"Role"',
    });
  });

  it(`refuses more than ${MAX_COLUMNS} columns, the number the stylesheet knows`, () => {
    const names = Array.from({ length: MAX_COLUMNS + 1 }, (_, i) => `Column ${i + 1}`);
    expect(() => columnLabelStyle(names)).toThrow();
    expect(() => columnLabelStyle(names.slice(0, MAX_COLUMNS))).not.toThrow();
  });

  it('a cell after a spanning cell takes the name of the column it says it is', () => {
    expect(ownColumnStyle(undefined)).toBeUndefined();
    expect(ownColumnStyle(3)).toEqual({ '--label': "var(--col-3, '')" });
    expect(ownColumnStyle(3, { width: 10 })).toEqual({ '--label': "var(--col-3, '')", width: 10 });
    expect(() => ownColumnStyle(0)).toThrow();
    expect(() => ownColumnStyle(MAX_COLUMNS + 1)).toThrow();
  });

  it('in a row with a spanning cell, every cell after it says which column it is', () => {
    const unnamed: string[] = [];
    for (const file of files) {
      for (const row of file.text.matchAll(/<tr\b[\s\S]*?<\/tr>/g)) {
        const cells = row[0].split(/(?=<(?:Td|Th|td|th)\b)/).slice(1);
        const spanning = cells.findIndex((cell) =>
          /\bcolSpan=/.test(cell.slice(0, cell.indexOf('>'))),
        );
        if (spanning === -1) continue;
        for (const cell of cells.slice(spanning + 1)) {
          const opening = cell.slice(0, cell.indexOf('>') + 1);
          if (!/\b(column|colSpan)=/.test(opening)) unnamed.push(`${file.path}: ${opening}`);
        }
      }
    }
    expect(unnamed).toEqual([]);
  });

  it('the stylesheet hands each column’s name to the cell at that place', () => {
    expect(css).toContain('@utility rows-as-cards');
    for (let column = 1; column <= MAX_COLUMNS; column += 1) {
      expect(css).toContain(`:nth-child(${column}) {\n    --label: var(--col-${column}, '');`);
    }
    expect(css).not.toContain(`--col-${MAX_COLUMNS + 1}`);
  });

  it('every shared table with a header row names its columns', () => {
    const unnamed: string[] = [];
    for (const file of files) {
      if (file.path.endsWith('components/ui/table.tsx')) continue;
      for (const table of tables(file.text, /<Table\b/g, '</Table>')) {
        if (!table.includes('<thead')) continue;
        const opening = table.slice(0, table.indexOf('<thead'));
        if (!/\blabels=\{/.test(opening)) unnamed.push(file.path);
      }
    }
    expect(unnamed).toEqual([]);
  });

  it('a table names as many columns as its header row has, in the same words', () => {
    // A wrong name beside an amount is the worst thing a card could show. Where the names and the
    // header cells are both written out (no spread, no map), they are compared one for one.
    const wrong: string[] = [];
    let compared = 0;
    for (const file of files) {
      if (file.path.endsWith('components/ui/table.tsx')) continue;
      for (const table of tables(file.text, /<Table\b/g, '</Table>')) {
        const start = table.indexOf('labels={[');
        const head = /<thead[\s\S]*?<\/thead>/.exec(table)?.[0];
        if (start === -1 || !head) continue;
        const names = topLevelItems(table, start + 'labels={'.length);
        if (names.some((name) => name.startsWith('...')) || head.includes('.map(')) continue;
        const cells = [...head.matchAll(/<Th\b[^>]*>([\s\S]*?)<\/Th>/g)].map((cell) => cell[1]!);
        compared += 1;
        if (names.length !== cells.length) {
          wrong.push(`${file.path}: ${names.length} names for ${cells.length} header cells`);
          continue;
        }
        names.forEach((name, index) => {
          // The last quoted text in the entry: 'Amount', or the name in `canBank && 'Banking'`.
          const quoted = [...name.matchAll(/'((?:[^'\\]|\\.)*)'/g)].at(-1)?.[1];
          const cell = cells[index]!.replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          // A header cell built from code, or with no words of its own, is not compared.
          if (quoted === undefined || quoted === '' || /[{}]/.test(cell) || cell === '') return;
          if (quoted !== cell) wrong.push(`${file.path}: “${quoted}” names the column “${cell}”`);
        });
      }
    }
    expect(wrong).toEqual([]);
    expect(compared).toBeGreaterThan(40);
  });

  it('every table written by hand uses the same card layout', () => {
    const plain: string[] = [];
    for (const file of files) {
      if (file.path.endsWith('components/ui/table.tsx')) continue;
      for (const table of tables(file.text, /<table\b/g, '</table>')) {
        const opening = table.slice(0, table.indexOf('>'));
        if (!/\{\.\.\.\w+Cards\}/.test(opening)) plain.push(file.path);
      }
    }
    expect(plain).toEqual([]);
  });
});

describe('M16 NFR-A a list keeps its table roles at every width', () => {
  // Some browsers stop treating a table as one once its rows are laid out as blocks, so every
  // part says what it is.
  it.each([
    ['row group', /<(thead|tbody|tfoot)\b(?![^>]*\brole="rowgroup")/g],
    ['row', /<tr\b(?![^>]*\brole="row")/g],
    ['cell', /<td\b(?![^>]*\brole="cell")/g],
    ['header cell', /<th\b(?![^>]*\brole=)/g],
  ])('no %s in a list is written without its role', (_name, bare) => {
    const missing: string[] = [];
    for (const file of files) {
      if (file.path.endsWith('components/ui/table.tsx')) continue;
      const count = [...file.text.matchAll(bare)].length;
      if (count > 0) missing.push(`${file.path}: ${count}`);
    }
    expect(missing).toEqual([]);
  });

  it('the shared table, header cell and cell carry theirs', () => {
    const table = files.find((file) => file.path.endsWith('components/ui/table.tsx'))!.text;
    expect(table).toContain('role="table"');
    expect(table).toContain("role={scope === 'row' ? 'rowheader' : 'columnheader'}");
    expect(table).toContain('role="cell"');
  });

  it('the header row stays for a screen reader when it is not shown', () => {
    const cards = css.slice(css.indexOf('@utility rows-as-cards'));
    const head = cards.slice(
      cards.indexOf('& > thead {'),
      cards.indexOf('}', cards.indexOf('& > thead {')),
    );
    expect(head).toContain('clip-path: inset(50%)');
    expect(head).not.toContain('display: none');
    expect(head).not.toContain('visibility: hidden');
  });
});
