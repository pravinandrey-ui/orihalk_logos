import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextChapterEstimateCard } from '../NextChapterEstimateCard';
import { makeBook } from '../../../test/factories';
import { stubWebStorage } from '../../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

describe('NextChapterEstimateCard', () => {
  it('показывает вход, ответ и итог сметы', () => {
    const markup = renderToStaticMarkup(<NextChapterEstimateCard book={makeBook()} />);
    expect(markup).toContain('data-testid="analytics-next-estimate"');
    expect(markup).toContain('Смета следующей главы');
    expect(markup).toContain('Вход');
    expect(markup).toContain('Ответ');
    expect(markup).toContain('Итого');
  });
});
