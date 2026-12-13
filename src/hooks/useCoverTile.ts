import { useEffect, useState } from 'react';
import type { BookMetadata } from '../types/book';
import { assetDataUri, type BookAsset } from '../types/cover';
import { getAsset, subscribeAssets } from '../utils/storage/assetStore';

/** id миниатюры обложки книги: запись и чтение не должны разойтись. */
export function coverThumbAssetId(bookId: string): string {
  return `${bookId}-thumb`;
}

/**
 * `data:`-URI миниатюры обложки для карточки книги.
 *
 * Индекс знает только `hasCover`; сама картинка лежит отдельной записью
 * (`kind: 'cover-thumb'`). Поэтому карточка сначала спрашивает «есть ли
 * обложка», а потом лениво дочитывает миниатюру — иначе каждое открытие
 * «Проектов» тянуло бы все обложки библиотеки.
 */
export function useCoverTile(book: Pick<BookMetadata, 'id' | 'hasCover'>): string | null {
  const [uri, setUri] = useState<string | null>(null);

  useEffect(() => {
    if (!book.hasCover) {
      setUri(null);
      return;
    }
    let alive = true;
    const load = () => {
      void getAsset(book.id, coverThumbAssetId(book.id)).then((asset: BookAsset | null) => {
        if (alive) setUri(asset ? assetDataUri(asset) : null);
      });
    };
    load();
    const unsubscribe = subscribeAssets(load);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [book.id, book.hasCover]);

  return uri;
}
