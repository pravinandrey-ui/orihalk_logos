/**
 * Книга-цель диалога обложки и его черновик.
 *
 * Два правила, из-за которых это отдельный шов:
 *
 *  - **Адрес, а не «текущая книга».** Команда `open-cover` приходит с карточки в
 *    «Проектах», в том числе для закрытой книги: документ читается по id, а
 *    открытая книга не переключается.
 *  - **Сброс черновика — по факту смены цели.** Раньше эффект зависел от объекта
 *    `book`, а он новый на каждое автосохранение текста: правки обложки
 *    затирались «мимоходом». Ключ сброса — id книги и её сохранённая обложка.
 */
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { Book } from '../../types/book';
import type { BookCover } from '../../types/cover';
import { assetDataUri, defaultCover } from '../../types/cover';
import { useBookStore } from '../../stores/useBookStore';
import { getAsset } from '../../utils/storage/assetStore';
import { readBookById } from '../../utils/storage';

interface CoverTargetApi {
  /** Книга-цель: `null` — адресованная книга ещё читается или не найдена. */
  book: Book | null;
  /** Книга адресована, но документ ещё читается. */
  loading: boolean;
  /** Черновик обложки: правки автора до «Сохранить». */
  draft: BookCover;
  setDraft: Dispatch<SetStateAction<BookCover>>;
  patch: (values: Partial<BookCover>) => void;
  /** Картинка обложки как data-uri (`null` — картинки нет). */
  imageUri: string | null;
  setImageUri: (uri: string | null) => void;
  /** Обложка, с которой диалог открылся: нужна, чтобы понять, что файл — сирота. */
  openedWithRef: MutableRefObject<string | undefined>;
  /** Вложение, загруженное в этой сессии (убирается при отмене). */
  uploadedRef: MutableRefObject<string | undefined>;
}

export function useCoverTarget(
  open: boolean,
  bookId: string | null | undefined,
  /** Сброс состояния, которое принадлежит разметке (подсказка, превью). */
  onReset?: () => void
): CoverTargetApi {
  const currentBook = useBookStore(state => state.currentBook);
  // Адресованная закрытая книга: документ читается по id.
  const [storedBook, setStoredBook] = useState<Book | null>(null);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<BookCover>(() => defaultCover());
  const [imageUri, setImageUri] = useState<string | null>(null);
  const openedWithRef = useRef<string | undefined>(undefined);
  const uploadedRef = useRef<string | undefined>(undefined);

  const book = bookId
    ? currentBook?.id === bookId
      ? currentBook
      : storedBook
    : currentBook;

  // Свежая книга и колбэк сброса для эффекта: `book` — новый объект на каждое
  // автосохранение текста, поэтому в зависимостях он не годится, а смена
  // идентичности колбэка не должна перезапускать сброс черновика.
  const bookRef = useRef<Book | null>(null);
  bookRef.current = book;
  const onResetRef = useRef(onReset);
  onResetRef.current = onReset;

  useEffect(() => {
    if (!open || !bookId || currentBook?.id === bookId) {
      setStoredBook(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void readBookById(bookId)
      .then(loaded => {
        if (!cancelled) setStoredBook(loaded);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, bookId, currentBook?.id]);

  const resetKey = `${book?.id ?? ''}|${book?.cover?.updatedAt ?? ''}|${book?.cover?.assetId ?? ''}`;

  useEffect(() => {
    if (!open || !resetKey) return;
    const target = bookRef.current;
    if (!target) return;
    setDraft(target.cover ?? defaultCover(target.title));
    openedWithRef.current = target.cover?.assetId;
    uploadedRef.current = undefined;
    onResetRef.current?.();
    if (target.cover?.assetId) {
      void getAsset(target.id, target.cover.assetId).then(asset => {
        setImageUri(asset ? assetDataUri(asset) : null);
      });
    } else {
      setImageUri(null);
    }
  }, [open, resetKey]);

  const patch = (values: Partial<BookCover>) => setDraft(prev => ({ ...prev, ...values }));

  return {
    book,
    loading,
    draft,
    setDraft,
    patch,
    imageUri,
    setImageUri,
    openedWithRef,
    uploadedRef,
  };
}
