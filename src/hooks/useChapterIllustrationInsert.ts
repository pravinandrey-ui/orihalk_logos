import { useCallback, useRef, useState } from 'react';
import { assetDataUri, type BookAsset } from '../types/cover';
import { cachedAsset, putAsset } from '../utils/storage/assetStore';
import { MAX_ILLUSTRATION_SIDE, readImageFile } from '../utils/imageIngest';
import { reportError } from '../utils/errorReporter';
import { useBookAssets } from './useAsset';

interface Options {
  bookId: string | null;
  /**
   * Куда вставить маркер. Редактор выбирает API по своему режиму (разметка или
   * WYSIWYG), поэтому хук не знает про редакторы и остаётся про файл и store.
   */
  insert: (assetId: string, caption: string) => void;
}

interface ChapterIllustrationInsert {
  /** Иллюстрации книги: из них берутся байты и счётчик поднятых вложений. */
  illustrations: BookAsset[];
  /** Резолвер для редактора: id вложения → `data:`-URI. */
  resolveImage: (assetId: string) => string | undefined;
  /** Открыть выбор файла (кнопка «Иллюстрация» на панели форматирования). */
  pickImage: () => void;
  handleImageFile: (event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  /** Текст ошибки чтения или квоты — показывается инлайн, а не тостом. */
  imageError: string | null;
  imageInputRef: React.RefObject<HTMLInputElement | null>;
}

/**
 * Вставка иллюстрации в главу: файл → уменьшенная копия → вложение в `assets` →
 * маркер в позиции каретки.
 *
 * Байты не попадают в книгу: в текст едет только `![[img:<id>|Подпись]]`, а
 * картинка живёт отдельной записью. Редактор получает резолвер (id →
 * `data:`-URI) и счётчик поднятых вложений: когда картинки дочитались из
 * хранилища, WYSIWYG пересобирает дерево и вместо «файл не найден» появляется
 * кадр.
 *
 * Вынесено из `ChapterEditor` отдельным хуком: вставка картинки — своё состояние
 * и своя подписка на хранилище, а не ещё одна ветка редактора (тот был у
 * бюджета размера — тогда 500 строк, сейчас порог 1500).
 */
export function useChapterIllustrationInsert({
  bookId,
  insert,
}: Options): ChapterIllustrationInsert {
  const illustrations = useBookAssets(bookId, 'illustration');
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  // Свежий колбэк без пересоздания хука: вставка зависит от режима редактора.
  const insertRef = useRef(insert);
  insertRef.current = insert;

  const resolveImage = useCallback(
    (assetId: string): string | undefined => {
      if (!bookId) return undefined;
      const asset = cachedAsset(bookId, assetId);
      return asset ? assetDataUri(asset) : undefined;
    },
    [bookId]
  );

  const pickImage = useCallback(() => {
    setImageError(null);
    imageInputRef.current?.click();
  }, []);

  const handleImageFile = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file || !bookId) return;
      try {
        const ingested = await readImageFile(file, MAX_ILLUSTRATION_SIDE);
        const asset: BookAsset = {
          id: `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          bookId,
          kind: 'illustration',
          mime: ingested.mime,
          name: file.name,
          width: ingested.width,
          height: ingested.height,
          sizeBytes: ingested.sizeBytes,
          createdAt: Date.now(),
          data: ingested.data,
        };
        const result = await putAsset(asset);
        if (!result.ok) {
          // Квота: текст ошибки уже человеческий — «что удалить и куда выгрузить».
          setImageError(result.error ?? 'Не удалось сохранить иллюстрацию.');
          return;
        }
        // Подпись по умолчанию — имя файла без расширения: её видит читатель,
        // поэтому она правится в любой момент (панель «Иллюстрации главы»).
        const caption = file.name.replace(/\.[^.]+$/, '').slice(0, 120);
        insertRef.current(asset.id, caption);
      } catch (error) {
        reportError(error, 'chapter-illustration');
        setImageError('Не удалось прочитать файл изображения. Попробуйте другой файл.');
      }
    },
    [bookId]
  );

  return { illustrations, resolveImage, pickImage, handleImageFile, imageError, imageInputRef };
}
