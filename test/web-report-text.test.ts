// The report their AI wrote, as the page shows it: a few bits of markdown,
// and never HTML (docs/SPEC.md section 19.4).

import { describe, expect, it } from 'vitest';
import { boldParts, reportBlocks } from '../src/web/lib/report-text.js';

describe('reportBlocks', () => {
  it('reads headings, paragraphs and lists', () => {
    expect(reportBlocks('# Title\n\nOne\nline.\n\n- a\n- b\n\n### Small\n')).toEqual([
      { kind: 'heading', level: 2, text: 'Title' },
      { kind: 'paragraph', text: 'One line.' },
      { kind: 'list', items: ['a', 'b'] },
      { kind: 'heading', level: 3, text: 'Small' },
    ]);
  });

  it('keeps HTML as plain text', () => {
    expect(reportBlocks('<script>x</script>')).toEqual([
      { kind: 'paragraph', text: '<script>x</script>' },
    ]);
  });
});

describe('boldParts', () => {
  it('splits out the bold words', () => {
    expect(boldParts('a **b** c')).toEqual([
      { text: 'a ', bold: false },
      { text: 'b', bold: true },
      { text: ' c', bold: false },
    ]);
  });
});
