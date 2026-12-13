import type { AuthorStyleProfile } from './schemas';
import { canonicalizeGenres } from './genreAliases';
import { getGenreInfo, type GenreReferenceEntry } from './genreReference';
import { TargetAudience, TARGET_AUDIENCE_AGE_LABELS } from '../types/book';

/**
 * Стилевая инструкция книги: **манера** (пресет) + жанровое руководство +
 * целевая аудитория.
 *
 * Каталога авторов здесь больше нет: единственный носитель манеры — пресет
 * (`AuthorStylePreset`), который по схеме операторов равен профилю. Книга хранит
 * снимок профиля (`selectedAuthors[].styleProfile`), поэтому генерация не зависит
 * ни от какого справочника, а блока без снимка просто нет — резолва «по имени»,
 * как раньше, не существует.
 *
 * Заголовок блока — «Манера: <название>» без процентов и весов: манера одна,
 * весов больше нет. Формулировки намеренно говорят «опора на манеру», а не
 * «стиль автора»: результат не выдаётся за текст названного автора.
 */

/** Компактная выжимка операторов стиля для карточек и поиска. */
export interface StyleOperator {
  label: string;
  value: string;
}

/** Шесть подписанных строк-операторов для карточки манеры/пресета. */
export function getStyleOperators(profile: AuthorStyleProfile): StyleOperator[] {
  const style = profile.style;
  return [
    { label: 'Синтаксис', value: style.syntax },
    { label: 'Лексика', value: style.lexicon },
    { label: 'Метафорика', value: style.metaphor },
    { label: 'Темп', value: style.tempo },
    { label: 'Точка зрения', value: style.pov },
    { label: 'Тональность', value: style.tonality },
  ];
}

/** Однострочная выжимка манеры для карточек и поиска. */
export function getStyleSummary(profile: AuthorStyleProfile): string {
  return `${profile.style.tonality}; темп ${profile.style.tempo}; ${profile.style.syntax}`;
}

/* ------------------------------------------------------------------ */
/* Жанровое руководство (описания и ориентиры в промптах)              */
/* ------------------------------------------------------------------ */

/** Кап ориентиров в промпте: не раздуваем стилевую инструкцию. */
const GENRE_GUIDANCE_MAX_LANDMARKS = 4;
/** Кап описаний в промпте. */
const GENRE_GUIDANCE_MAX_DESCRIPTION = 160;

/**
 * Блок «жанровое руководство»: по выбранным жанрам — краткое описание и
 * ориентиры из справочника. Жанры без справочной записи (свои) пропускаются;
 * пустой выбор → пустая строка, поэтому поведение книг без жанров не меняется.
 *
 * `resolver` — необязательный резолвер эффективной инфы жанра (справочник +
 * оверлей Библиотеки). Без него поведение то же.
 */
export function renderGenreGuidance(
  genres: readonly string[],
  resolver?: (name: string) => GenreReferenceEntry | null
): string {
  const canonical = canonicalizeGenres(genres as string[]);
  if (canonical.length === 0) return '';
  const resolve = resolver ?? getGenreInfo;
  const lines: string[] = [];
  for (const name of canonical) {
    const info = resolve(name);
    if (!info) continue;
    const description = info.description.trim();
    const shortDescription =
      description.length > GENRE_GUIDANCE_MAX_DESCRIPTION
        ? `${description.slice(0, GENRE_GUIDANCE_MAX_DESCRIPTION).trim()}…`
        : description;
    const landmarks = info.landmarks.slice(0, GENRE_GUIDANCE_MAX_LANDMARKS).join('; ');
    const detail = [shortDescription, landmarks ? `ориентиры: ${landmarks}` : '']
      .filter(Boolean)
      .join(' · ');
    lines.push(detail ? `    - ${name}: ${detail}` : `    - ${name}`);
  }
  if (lines.length === 0) return '';
  return `- Жанровое руководство (традиция жанра, на которую опираться):\n${lines.join('\n')}\nОриентиры называют традицию, не образец для копирования: чужие имена, факты и узнаваемые ходы в текст не переноси.`;
}

/* ------------------------------------------------------------------ */
/* Манера в промпте                                                    */
/* ------------------------------------------------------------------ */

/** Максимум символов для образца стиля в промпте. */
const MAX_QUOTE_CHARS = 500;

const QUOTE_SOURCE_LABEL: Record<string, string> = {
  'public-domain': 'фрагмент, общественное достояние',
  paraphrase: 'описание стиля',
  'user-provided': 'образец пользователя',
};

function clampQuote(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > MAX_QUOTE_CHARS ? `${trimmed.slice(0, MAX_QUOTE_CHARS).trim()}…` : trimmed;
}

/**
 * Блок одной манеры: заголовок «Манера: <название>» и фиксированный порядок
 * операторов (Синтаксис → Лексика → Метафорика → Темп → Точка зрения →
 * Тональность → Образец → Избегать). Образец пользователя приоритетнее образца
 * пресета.
 */
export function renderMannerBlock(
  profile: AuthorStyleProfile,
  name?: string,
  userQuote?: string
): string {
  const displayName = (name || profile.name).trim();
  const style = profile.style;
  const lines = [
    `Синтаксис: ${style.syntax}`,
    `Лексика: ${style.lexicon}`,
    `Метафорика: ${style.metaphor}`,
    `Темп: ${style.tempo}`,
    `Точка зрения: ${style.pov}`,
    `Тональность: ${style.tonality}`,
  ];

  const overrideQuote = userQuote?.trim();
  const quoteText = overrideQuote || style.sampleQuote?.trim();
  if (quoteText) {
    const label =
      QUOTE_SOURCE_LABEL[overrideQuote ? 'user-provided' : (style.quoteSource ?? '')] ?? '';
    lines.push(`Образец${label ? ` (${label})` : ''}: «${clampQuote(quoteText)}»`);
  }
  if (style.antiPatterns.length > 0) {
    lines.push(`Избегать: ${style.antiPatterns.join('; ')}`);
  }
  return `- Манера: «${displayName}»:\n${lines.map(line => `    - ${line}`).join('\n')}`;
}

/** Мера в книге: имя записи и снимок профиля (весов больше нет). */
export interface StyleInstructionManner {
  name: string;
  styleProfile?: AuthorStyleProfile;
}

/**
 * Блок целевой аудитории: возрастная категория, ожидания читателя и
 * контент-предупреждения. Пустая аудитория → пустая строка.
 */
export function renderTargetAudience(audience?: TargetAudience): string {
  if (!audience) return '';
  const lines: string[] = [];
  if (audience.age) {
    lines.push(`- Возрастная категория: ${TARGET_AUDIENCE_AGE_LABELS[audience.age]}.`);
  }
  const expectation = audience.readerExpectation?.trim();
  if (expectation) lines.push(`- Ожидания читателя: ${expectation}`);
  const warnings = (audience.contentWarnings || []).map(w => w.trim()).filter(Boolean);
  if (warnings.length > 0) {
    lines.push(
      `- Контент-предупреждения (учти при подаче, не сглаживай без нужды): ${warnings.join(', ')}`
    );
  }
  if (lines.length === 0) return '';
  return `\n[ЦЕЛЕВАЯ АУДИТОРИЯ]\n${lines.join('\n')}`;
}

/**
 * Собирает стилевую инструкцию для системного/пользовательского промпта.
 *
 * `manners` — записи книги (`selectedAuthors`). Берётся **первая резолвимая**:
 * манера одна, поэтому и блок один. Записи без снимка профиля (книги до v5)
 * пропускаются — остаётся жанр, и это мягкая деградация, а не ошибка.
 *
 * `userQuotes` — пользовательские образцы по имени манеры (перебивают образец
 * пресета). `genreResolver` — резолвер эффективной инфы жанра (справочник +
 * оверлей Библиотеки).
 */
export function buildStyleInstruction(
  manners: StyleInstructionManner[] = [],
  selectedGenres: string[] = [],
  customInstructions?: string,
  userQuotes?: Record<string, string>,
  targetAudience?: TargetAudience,
  genreResolver?: (name: string) => GenreReferenceEntry | null
): string {
  const manner = (manners ?? []).find(
    item => item && item.styleProfile
  );
  const hasManner = !!manner?.styleProfile;
  const hasCustom = !!(customInstructions && customInstructions.trim());
  const audienceSection = renderTargetAudience(targetAudience);
  const hasAudience = audienceSection.length > 0;

  if (!hasManner && selectedGenres.length === 0 && !hasCustom && !hasAudience) return '';

  const parts: string[] = [];

  if (selectedGenres.length > 0) {
    parts.push(`- Жанровые рамки и атмосфера: ${selectedGenres.join(', ')}.`);
    const guidance = renderGenreGuidance(selectedGenres, genreResolver);
    if (guidance) parts.push(guidance);
  }

  if (manner?.styleProfile) {
    parts.push(renderMannerBlock(manner.styleProfile, manner.name, userQuotes?.[manner.name]));
    parts.push(
      'Манеру не выдавай за текст названных авторов: не цитируй их произведения и не подписывай текст их именами. Опора — на приёмы и интонацию, не на дословность.'
    );
  }

  if (hasCustom) {
    parts.push(`- Дополнительные пожелания к языку и тону: ${customInstructions!.trim()}`);
  }

  // Только аудитория (без стиля) — отдаём её как самостоятельный блок.
  if (parts.length === 0) return audienceSection.replace(/^\n/, '');

  const closing = hasManner
    ? 'Соблюдай эту манеру повествования, темпа речи и плотности образов на протяжении всего текста.'
    : 'Держи заданную жанровую и стилевую рамку, но не превращай её в шаблон.';
  const styleBlock = `\n[СТИЛЕВОЙ ПРОФИЛЬ И ЯЗЫКОВАЯ ПАЛИТРА ПРОИЗВЕДЕНИЯ]\n${parts.join('\n')}\n${closing}`;
  return `${styleBlock}${audienceSection}`;
}
