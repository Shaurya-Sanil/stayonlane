// Reads the project report their AI wrote: the few bits of markdown it was
// asked to use (templates/report-request.md). Everything else stays plain
// text, so nothing in a report can become HTML or a script on the page.

export type ReportBlock =
  | { kind: 'heading'; level: 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] };

export function reportBlocks(markdown: string): ReportBlock[] {
  const blocks: ReportBlock[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
      paragraph = [];
    }
  };
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const item = /^[-*]\s+(.+)$/.exec(line)?.[1];
    if (heading) {
      endParagraph();
      blocks.push({
        kind: 'heading',
        // The page's own title is the only first-level heading.
        level: (heading[1]?.length ?? 2) <= 2 ? 2 : 3,
        text: heading[2] ?? '',
      });
    } else if (item !== undefined) {
      endParagraph();
      const last = blocks.at(-1);
      if (last?.kind === 'list') {
        last.items.push(item);
      } else {
        blocks.push({ kind: 'list', items: [item] });
      }
    } else if (line === '') {
      endParagraph();
      // A blank line also ends a list: the next "-" starts a new one only after other text.
    } else {
      paragraph.push(line);
    }
  }
  endParagraph();
  return blocks;
}

/** "a **b** c" as parts, so the page can make b bold. */
export function boldParts(text: string): { text: string; bold: boolean }[] {
  return text
    .split(/\*\*(.+?)\*\*/)
    .map((part, index) => ({ text: part, bold: index % 2 === 1 }))
    .filter((part) => part.text !== '');
}
