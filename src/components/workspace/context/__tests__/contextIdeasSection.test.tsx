import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeChapter } from '../../../../test/factories';
import { ContextIdeasSection } from '../ContextIdeasSection';

/**
 * Markup-контракт ввода своей идеи (docs/TESTING.md §2, без jsdom).
 *
 * Идея — длинный текст: однострочный input обрезал её визуально и подменял
 * Enter отправкой. Здесь держим textarea, его высоту и подсказку по клавишам.
 */
function render(): string {
  const chapter = makeChapter({ id: 'ideas-ch-1', number: 1, title: 'Первая' });
  return renderToStaticMarkup(
    <ContextIdeasSection
      chapter={chapter}
      nextChapter={null}
      ideas={[]}
      selected={new Set()}
      onToggle={() => undefined}
      inWork={new Set()}
      onCarryNext={() => undefined}
      onCarryCurrent={() => undefined}
      metaChatEnabled={false}
    />
  );
}

describe('ContextIdeasSection', () => {
  it('своя идея вводится в многострочную area с подсказкой', () => {
    const markup = render();
    expect(markup).toContain('<textarea');
    expect(markup).not.toContain('<input');
    expect(markup).toContain('rows="3"');
    expect(markup).toContain('aria-label="Своя идея"');
    expect(markup).toContain('resize-y');
    expect(markup).toContain('Своя идея для следующей главы');
    expect(markup).toContain('Cmd/Ctrl+Enter');
  });

  it('пустая идея не может быть добавлена кнопкой', () => {
    const markup = render();
    const buttonAt = markup.indexOf('data-testid="author-idea-add"');
    expect(buttonAt).toBeGreaterThanOrEqual(0);
    const tag = markup.slice(markup.lastIndexOf('<button', buttonAt), markup.indexOf('>', buttonAt) + 1);
    expect(tag).toContain('disabled');
  });
});
