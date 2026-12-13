import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkupTextEditor } from '../MarkupTextEditor';

/**
 * Поле режима «разметка видна» называется для скринридера так же, как rich-
 * редактор: переключение режима показа не должно менять сущность поля.
 */
describe('MarkupTextEditor', () => {
  it('даёт textarea то же доступное имя «Текст главы», что rich-режим', () => {
    const markup = renderToStaticMarkup(
      <MarkupTextEditor value="Первый абзац." onChange={() => undefined} />
    );
    expect(markup).toContain('<textarea');
    expect(markup).toContain('aria-label="Текст главы"');
    // Зеркальный слой подсветки остаётся декоративным для скринридера.
    expect(markup).toContain('aria-hidden="true"');
  });
});
