import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GenreInfoCard } from '../GenreInfoCard';
import type { GenreReferenceEntry } from '../../../data/genreReference';

const DETECTIVE: GenreReferenceEntry = {
  name: 'Детектив',
  description: 'Загадка и расследование.',
  landmarks: [],
  family: 'Криминал',
  aliases: [],
  source: 'csv',
};

describe('GenreInfoCard: жанровый компас', () => {
  it('показывает обещание, каркас и провалы жанра', () => {
    const markup = renderToStaticMarkup(<GenreInfoCard entry={DETECTIVE} />);
    expect(markup).toContain('Жанровый компас');
    expect(markup).toContain('Честная загадка');
    expect(markup).toContain('Не делать');
  });

  it('в компактном режиме компас не разворачивается', () => {
    const markup = renderToStaticMarkup(<GenreInfoCard entry={DETECTIVE} compact />);
    expect(markup).not.toContain('Жанровый компас');
  });
});
