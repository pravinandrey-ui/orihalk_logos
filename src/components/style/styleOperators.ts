import type {
  AuthorStylePreset,
  AuthorStyleProfile,
  QuoteSource,
  StyleOperators,
} from '../../data/schemas';
import type { BookStyleConfig } from '../../types/book';
import { applyMannerToStyleConfig } from './useMannerSelection';

/**
 * Чистые помощники операторов стиля v5: без JSX и без компонентов, чтобы файл
 * `StyleOperatorTable.tsx` экспортировал только компоненты (Fast Refresh).
 */

/** Источник образца с учётом пользовательского текста книги. */
export function effectiveQuoteSource(
  profile: AuthorStyleProfile,
  userQuote?: string
): QuoteSource | 'user' {
  if (userQuote && userQuote.trim()) return 'user';
  return profile.style.quoteSource ?? 'paraphrase';
}

/**
 * Имя поля образца по источнику — единственное место этих подписей.
 *
 * Источник — это **название поля**, а не бейдж рядом с текстом: панель описания
 * и так читается парами «метка / значение». `QuoteBadge` остался в строках
 * списков, где источник — статус записи.
 */
export function quoteFieldLabel(source: QuoteSource | 'user'): string {
  if (source === 'public-domain') return 'Фрагмент в общественном достоянии';
  if (source === 'user' || source === 'user-provided') return 'Ваш образец';
  return 'Пример фраз';
}

/**
 * Пресет → **стиль книги**: одна манера вместо текущей.
 *
 * Единственный путь записи: всё (пресет Библиотеки, жанровая манера, манера из
 * ответа модели) применяется здесь и попадает в книгу через `updateBookStyle`.
 * Жанры книги сохраняются, образцы удалённой манеры вычищаются — иначе они
 * висели бы без владельца.
 */
export function applyPresetToBookStyle(
  styleConfig: BookStyleConfig | undefined,
  preset: AuthorStylePreset
): BookStyleConfig {
  return applyMannerToStyleConfig(styleConfig, preset);
}

/**
 * Переименовать манеру в стиле книги вслед за пресетом Библиотеки.
 *
 * Связь «книга → манера» держится на **имени**, поэтому переименование записи
 * без этой правки потеряло бы манеру книги. Меняется только совпавшее имя;
 * конфиг не мутируется — при несовпадении возвращается тот же объект, и
 * вызывающий слой не пишет книгу зря.
 */
export function renameProfileAuthor(
  styleConfig: BookStyleConfig | undefined,
  from: string,
  to: string
): BookStyleConfig | undefined {
  if (!styleConfig || from === to) return styleConfig;

  let changed = false;
  const selectedAuthors = styleConfig.selectedAuthors.map(author => {
    if (author.authorName !== from) return author;
    changed = true;
    return {
      ...author,
      authorName: to,
      ...(author.styleProfile ? { styleProfile: { ...author.styleProfile, name: to } } : {}),
    };
  });

  return changed ? { ...styleConfig, selectedAuthors } : styleConfig;
}

/** Пустой набор операторов для формы создания пресета. */
export function emptyStyleOperators(): StyleOperators {
  return {
    syntax: '',
    lexicon: '',
    metaphor: '',
    pov: '',
    tonality: '',
    tempo: 'средний',
    quoteSource: 'paraphrase',
    sampleQuote: undefined,
    antiPatterns: [''],
  };
}
