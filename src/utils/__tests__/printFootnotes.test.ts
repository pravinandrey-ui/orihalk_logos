import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import { buildManuscriptExport } from '../manuscriptExport';

const book = () =>
  makeBook({
    chapters: [
      makeChapter({
        id: 'ch-1',
        number: 1,
        title: 'Глава',
        content: 'Тихо[^1].\n\n[^1]: пояснение',
      }),
    ],
  });

describe('печать/PDF со сносками и без', () => {
  it('по умолчанию HTML содержит метку и блок сносок', () => {
    const html = buildManuscriptExport(book(), 'html').content ?? '';
    expect(html).toContain('footnote-ref');
    expect(html).toContain('aside class="footnotes"');
    expect(html).toContain('пояснение');
  });

  it('includeFootnotes: false убирает метки и пояснения', () => {
    const html = buildManuscriptExport(book(), 'html', { includeFootnotes: false }).content ?? '';
    expect(html).not.toContain('footnote-ref');
    expect(html).not.toContain('<aside class="footnotes"');
    expect(html).not.toContain('пояснение');
    expect(html).toContain('Тихо.');
  });
});
