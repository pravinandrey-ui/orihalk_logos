import { useEffect, useState } from 'react';
import type { BookAsset, BookAssetKind } from '../types/cover';
import { cachedAsset, getAsset, listAssets, subscribeAssets } from '../utils/storage/assetStore';

/**
 * Вложение из ленивого store — для UI (иллюстрация в редакторе, превью обложки).
 *
 * Чтение асинхронное: байты не лежат в книге, поэтому первый кадр рисует
 * «нет картинки», а после чтения картинка появляется. Подписка на store нужна,
 * чтобы замена или удаление файла обновляли уже отрисованный узел.
 */
export function useAsset(bookId: string | null, assetId: string | null): BookAsset | null {
  const [asset, setAsset] = useState<BookAsset | null>(() =>
    bookId && assetId ? cachedAsset(bookId, assetId) : null
  );

  useEffect(() => {
    if (!bookId || !assetId) {
      setAsset(null);
      return;
    }
    let alive = true;
    const sync = () => {
      if (alive) setAsset(cachedAsset(bookId, assetId));
    };
    sync();
    void getAsset(bookId, assetId).then(next => {
      if (alive) setAsset(next);
    });
    const unsubscribe = subscribeAssets(sync);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [bookId, assetId]);

  return asset;
}

/** Все вложения книги заданного вида (панель «Иллюстрации главы»). */
export function useBookAssets(
  bookId: string | null,
  kind: BookAssetKind,
  refreshKey = 0
): BookAsset[] {
  const [assets, setAssets] = useState<BookAsset[]>([]);

  useEffect(() => {
    if (!bookId) {
      setAssets([]);
      return;
    }
    let alive = true;
    const load = () => {
      void listAssets(bookId, kind).then(next => {
        if (alive) setAssets(next);
      });
    };
    load();
    const unsubscribe = subscribeAssets(load);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [bookId, kind, refreshKey]);

  return assets;
}
