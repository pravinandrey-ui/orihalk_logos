import type { AuthorStyleProfile } from '../../../../data/schemas';
import type { GenreReferenceEntry } from '../../../../data/genreReference';

/**
 * Кандидат на импорт: то, что модель вернула, в форме записи Библиотеки.
 *
 * Тип живёт отдельно от списков: его собирает мастер (`LibraryImportWizard`), а
 * рисуют два места — строка списка и панель описания. Здесь же поля «было»,
 * чтобы дифф «было → станет» считался по данным, а не по разметке.
 */
export interface ImportCandidate {
  /** Устойчивый ключ кандидата. */
  key: string;
  /** Отображаемое имя. */
  title: string;
  /** Имя совпадает с существующей записью — показываем «Станет правкой». */
  override?: boolean;
  /** Профиль для карточки автора или пресета. */
  profile?: AuthorStyleProfile;
  /** Текущий профиль того же имени — для диффа «было → станет». */
  profileBefore?: AuthorStyleProfile;
  /** Жанр «станет» (эффективная запись справочника + оверлей). */
  genreAfter?: GenreReferenceEntry;
  /** Жанр «было» — для диффа обогащения. */
  genreBefore?: GenreReferenceEntry | null;
}

/** Цель обогащения: имя записи и одна строка пояснения под ним. */
export interface ImportTargetItem {
  id: string;
  label: string;
  hint?: string;
}
