/**
 * Жанровые ориентиры книги: переключение жанра и проекция в `Book.genre`.
 *
 * Правка жанров идёт из нескольких мест (Библия, мастер, модалка стиля), но
 * правило одно: `genre` — **проекция** выбора `styleConfig.selectedGenres`, а не
 * самостоятельное поле. Раньше проекция жила формулой внутри компонента и
 * «пусто → оставить прежнее», из-за чего снять последний жанр было невозможно:
 * книга продолжала утверждать, что она «Проза».
 *
 * Модуль чистый: стор остаётся единственным писателем, а правило проверяется
 * юнит-тестом без React.
 */
import type { BookStyleConfig } from '../types/book';

interface GenreToggleResult {
  /** Новый конфиг стиля: база — **весь** прежний конфиг, меняется только выбор. */
  styleConfig: BookStyleConfig;
  /** Проекция в `Book.genre`; пустая строка — жанров больше нет. */
  genre: string;
}

/** Базовый конфиг, когда стиль книги ещё не настраивался. */
function emptyStyleConfig(): BookStyleConfig {
  return { selectedGenres: [], selectedAuthors: [] };
}

/**
 * Переключает жанр в выборе книги и пересчитывает `genre`.
 *
 * База — существующий конфиг целиком: `updateBookStyle` заменяет конфиг, и без
 * этого правила стиля, «избегать» и гибкость манеры обнулялись бы на каждом
 * клике по жанру. Сняли последний жанр — `genre` становится пустым, а не
 * сохраняет прежнее значение: иначе выбор и факт расходятся.
 */
export function toggleBookGenre(
  styleConfig: BookStyleConfig | undefined | null,
  genre: string
): GenreToggleResult {
  const base = styleConfig ?? emptyStyleConfig();
  const name = (genre ?? '').trim();
  const selected = base.selectedGenres ?? [];
  const next = selected.includes(name)
    ? selected.filter(item => item !== name)
    : [...selected, name];
  return {
    styleConfig: { ...base, selectedGenres: next },
    genre: next.join(', '),
  };
}
