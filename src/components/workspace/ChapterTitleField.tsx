import React, { useEffect, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Input } from '../ui/input';
import { NO_AUTOFILL_PROPS } from '../ui/fieldSemantics';
import { Chapter } from '../../types/book';
import { isChapterTitleTooLong, normalizeChapterTitle } from '../../utils/chapterTitle';

/**
 * Название главы — часть содержания, а не хром: живёт по центру колонки
 * редактора и рендерится в том числе в режиме фокусировки.
 *
 * Поле свободно для ввода, а нормализация — на blur (`normalizeChapterTitle` —
 * единственный нормализатор в приложении). Длинное название подрезается до 7
 * слов и сразу показывается уже сокращённым: `title` предупреждает об этом до
 * сохранения.
 *
 * Кнопки «Название по тексту» нет: название приходит из плана/генерации
 * (`updateChapterContent(suggestedTitle)`) или вводится руками — два входа на
 * одно поле только шумели рядом с заголовком.
 */
export const ChapterTitleField: React.FC<{ chapter: Chapter; compact?: boolean }> = ({
  chapter,
  compact = false,
}) => {
  const updateChapterTitle = useBookStore(state => state.updateChapterTitle);
  const [title, setTitle] = useState(chapter.title);

  // Синхронизация при смене главы, генерации и откате версии.
  useEffect(() => {
    setTitle(chapter.title);
  }, [chapter.title]);

  const handleBlur = () => {
    const normalized = normalizeChapterTitle(title, chapter.title);
    if (normalized !== title) setTitle(normalized);
    if (normalized && normalized !== chapter.title) {
      updateChapterTitle(chapter.id, normalized, { source: 'author' });
    }
  };

  return (
    <Input
      // Chrome видел здесь пару «текстовое поле + поле с точками» (ключ API) и
      // предлагал сохранить логин. Явная семантика «не логин» это снимает.
      {...NO_AUTOFILL_PROPS}
      name="chapter-title"
      value={title}
      onChange={e => setTitle(e.target.value)}
      onBlur={handleBlur}
      aria-label="Название главы"
      placeholder="Название главы…"
      data-testid="chapter-title-field"
      title={
        isChapterTitleTooLong(title)
          ? 'Название сокращается до 7 слов при сохранении'
          : undefined
      }
      // Одно поле — одна рамка: базовый `Input` несёт `focus-visible:ring-2`, и
      // вместе с `focus:border-primary/40` получался второй контур. Гасим кольцо
      // целиком (вместе с offset, иначе строка «прыгает» на 2px при фокусе).
      className={
        compact
          ? // Телефон: кегль меньше, поле живёт в скроллящейся ленте текста.
            'h-9 min-w-0 rounded-xl border-transparent bg-transparent px-1 text-center font-serif text-lg font-semibold text-zinc-900 shadow-none hover:border-zinc-200 focus:border-primary/40 focus-visible:ring-0 focus-visible:ring-offset-0 dark:text-zinc-50 dark:hover:border-zinc-700'
          : 'h-11 min-w-0 shrink-0 rounded-xl border-transparent bg-transparent px-3 text-center font-serif text-2xl font-semibold text-zinc-900 shadow-none hover:border-zinc-200 focus:border-primary/40 focus-visible:ring-0 focus-visible:ring-offset-0 dark:text-zinc-50 dark:hover:border-zinc-700'
      }
    />
  );
};
