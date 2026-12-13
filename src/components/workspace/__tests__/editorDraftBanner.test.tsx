import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditorDraftBanner } from '../EditorDraftBanner';
import { saveEditorDraft } from '../../../utils/editorDrafts';
import { stubWebStorage } from '../../../test/helpers/storage';
import { makeBook, makeChapter } from '../../../test/factories';

/**
 * Баннер восстановления: показывает несохранённый черновик открытой главы и
 * молчит, когда восстанавливать нечего (нет черновика или текст совпал).
 */
beforeEach(() => {
  stubWebStorage();
});

function render(bookId: string, chapter: ReturnType<typeof makeChapter>): string {
  return renderToStaticMarkup(<EditorDraftBanner bookId={bookId} chapter={chapter} />);
}

describe('EditorDraftBanner', () => {
  it('предлагает восстановить или удалить несохранённый текст', () => {
    const book = makeBook();
    const chapter = makeChapter({ number: 7, content: 'Старый текст главы.' });
    saveEditorDraft(book.id, chapter.id, 'Старый текст главы. Новый хвост.');

    const markup = render(book.id, chapter);

    expect(markup).toContain('data-testid="editor-draft-banner"');
    expect(markup).toContain('Найдена несохранённая версия главы 7');
    expect(markup).toContain('Восстановить');
    expect(markup).toContain('Удалить');
  });

  it('не показывается, когда черновик совпадает с текстом главы', () => {
    const book = makeBook();
    const chapter = makeChapter({ content: 'Уже сохранено.' });
    saveEditorDraft(book.id, chapter.id, 'Уже сохранено.');

    expect(render(book.id, chapter)).toBe('');
  });

  it('не показывается без черновика', () => {
    const book = makeBook();
    expect(render(book.id, makeChapter({ content: 'Текст.' }))).toBe('');
  });
});
