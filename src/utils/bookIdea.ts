/**
 * Идея книги из ответа модели: нормализация и согласованность.
 *
 * Мета-агент «Идея книги» отвечает JSON'ом, который заполняет мастер настройки.
 * Модель — не схема: она может вернуть жанр вне списка, двадцать пять глав для
 * рассказа, `min` больше `max` или тег предупреждения, которого нет в списке.
 * Поэтому ответ приводится к состоянию, которое мастер реально умеет хранить, а
 * каждое исправление попадает в `fixes` — превью показывает их автору, вместо
 * того чтобы молча подменять значения.
 *
 * Модуль чистый: без React и без обращений к сторам, поэтому покрывается
 * юнит-тестами и переиспользуется и в API-, и в чат-канале.
 */
import type { BookKind, ChapterWordRange, TargetAudienceAge } from '../types/book';
import { TARGET_AUDIENCE_AGE_LABELS } from '../types/book';
import { canonicalizeGenre } from '../data/genreAliases';
import { CONTENT_WARNING_TAGS } from '../data/audienceOptions';
import { AuthorStyleV5Schema, type AuthorStyleV5 } from '../data/schemas';
import { normalizeBookKind, workTypeProfile } from '../data/workTypes';
import {
  CHAPTER_WORD_MAX,
  CHAPTER_WORD_MIN,
  DEFAULT_CHAPTER_WORD_RANGE,
  DEFAULT_TARGET_CHAPTER_COUNT,
} from './chapterVolume';
import { asRecord, asString } from './jsonValue';
import type { CreativeBrief } from '../types/creativeBrief';
import { normalizeIdeaBrief } from './bookIdeaBrief';

/** Лимит жанров: столько же, сколько принимает композер стиля. */
const BOOK_IDEA_GENRES_MAX = 4;

/** Пределы длины строк: длиннее мастер всё равно не покажет. */
const LIMITS = { title: 120, logline: 400, tone: 200, synopsis: 3000 } as const;

/** Возрастные категории — порядок и значения из общего списка. */
const AGE_VALUES: TargetAudienceAge[] = ['children', 'ya', 'adult', 'na'];

/** Значение идеи, готовое к заполнению мастера. */
export interface BookIdeaValue {
  title: string;
  kind: BookKind;
  logline: string;
  synopsis: string;
  genres: string[];
  age: TargetAudienceAge;
  tone: string;
  chapterCount: number;
  chapterWordRange: ChapterWordRange;
  contentWarnings: string[];
  /**
   * Профиль стиля v5 из того же ответа. `undefined` — модель его не дала или он
   * не прошёл проверку (`fixes`: «Стиль отброшен»), идея от этого не страдает.
   */
  style?: AuthorStyleV5;
  /**
   * Замысел из того же ответа: конфликт, арка, финал, повороты, крючки,
   * персонажи и локации. `undefined` — модель его не дала (или ответ пришёл из
   * чата без замысла); тогда шаг «Запуск» работает как раньше — замысел
   * прорабатывается отдельно.
   */
  brief?: CreativeBrief;
}

/** Что именно пришлось привести к состоянию мастера. */
type IdeaFix =
  | { kind: 'chapters'; from: number; to: number; reason: 'story' | 'limit' }
  | { kind: 'wordRange'; from: ChapterWordRange; to: ChapterWordRange }
  | { kind: 'genre'; from: string; to: string | null }
  | { kind: 'genreLimit'; tags: string[] }
  | { kind: 'age'; from: string; to: TargetAudienceAge }
  | { kind: 'warnings'; tags: string[] }
  /** Профиль стиля не совпал со схемой v5 и отброшен целиком. */
  | { kind: 'style' };

/** Группы полей превью: автор сам решает, что применить. */
export interface BookIdeaApplyGroups {
  /** Название, тип, логлайн/синопсис, жанры, тон. */
  idea: boolean;
  /** Возрастная категория и контент-предупреждения. */
  audience: boolean;
  /** Число глав и объём главы. */
  volume: boolean;
  /** Профиль стиля v5: свой автор в Библиотеке + комбинация стиля книги. */
  style: boolean;
  /** Замысел: сразу готовая основа структуры книги (шаг «Запуск»). */
  brief: boolean;
}

export const DEFAULT_IDEA_GROUPS: BookIdeaApplyGroups = {
  idea: true,
  audience: true,
  volume: true,
  style: true,
  brief: true,
};

export interface BookIdeaNormalization {
  value: BookIdeaValue;
  fixes: IdeaFix[];
  /** Чего в ответе не хватило — подсказки, а не ошибки. */
  warnings: string[];
}

/** Пустое значение: ответа нет или он неприменим. */
export function emptyBookIdea(): BookIdeaValue {
  return {
    title: '',
    kind: 'book',
    logline: '',
    synopsis: '',
    genres: [],
    age: 'adult',
    tone: '',
    chapterCount: DEFAULT_TARGET_CHAPTER_COUNT,
    chapterWordRange: { ...DEFAULT_CHAPTER_WORD_RANGE },
    contentWarnings: [],
  };
}

/** Пустая идея — применять нечего (кнопка «Применить» не даёт пустоты). */
export function hasBookIdeaContent(value: BookIdeaValue): boolean {
  return Boolean(
    value.title ||
      value.logline ||
      value.synopsis ||
      value.genres.length > 0 ||
      value.style ||
      value.brief
  );
}

function clampWords(value: number): number {
  return Math.min(CHAPTER_WORD_MAX, Math.max(CHAPTER_WORD_MIN, Math.round(value)));
}

/** Строка без переносов и лишних пробелов, обрезанная до предела. */
function plainText(value: unknown, limit: number): string {
  return asString(value).replace(/\s+/g, ' ').trim().slice(0, limit);
}

/**
 * Число из ответа модели: строка тоже считается числом. Нормализация работает и
 * с сырым объектом (когда терпимая схема не совпала), а `"12"` там — обычное дело.
 */
function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(',', '.').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/** Список из ответа модели: массив или строка через запятую/точку с запятой. */
function toList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    return value
      .split(/[,;\n]/)
      .map(part => part.trim())
      .filter(Boolean);
  }
  return [];
}

/** Возрастная категория: значение или человеческая подпись («Взрослая»). */
function resolveAge(raw: string): TargetAudienceAge | null {
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  const direct = AGE_VALUES.find(age => age === value);
  if (direct) return direct;
  const byLabel = AGE_VALUES.find(age => TARGET_AUDIENCE_AGE_LABELS[age].toLowerCase() === value);
  return byLabel ?? null;
}

/**
 * Профиль стиля из ответа модели.
 *
 * Схема v5 строгая (tempo — один из четырёх, `antiPatterns` 1–5, `sampleQuote`
 * требует источник), поэтому проверка идёт здесь, а не в терпимой схеме ответа:
 * не прошло — стиль отбрасывается целиком, идея остаётся. Имя профиля
 * принудительно равно названию книги: «свой автор» в Библиотеке называется так
 * же, как история, под которую он подобран.
 */
function normalizeIdeaStyle(raw: unknown, title: string): AuthorStyleV5 | null {
  const record = asRecord(raw);
  if (!record) return null;
  const parsed = AuthorStyleV5Schema.safeParse({
    ...record,
    // Ранг ставит пресет манеры, здесь он нужен только схеме профиля.
    rank: 1,
    name: asString(record.name).trim() || title || 'Авторский стиль',
  });
  if (!parsed.success) return null;
  return { ...parsed.data, name: title || parsed.data.name };
}

interface NormalizeBookIdeaOptions {
  /**
   * Жанры, из которых модели разрешено выбирать (эффективный каталог Библиотеки).
   * Без списка жанры только канонизируются — отсекать нечем.
   */
  knownGenres?: readonly string[];
}

/**
 * Приводит ответ модели к состоянию мастера. Никогда не бросает: непонятное
 * поле становится дефолтом, а причина попадает в `fixes`/`warnings`.
 */
export function normalizeBookIdea(
  raw: unknown,
  options: NormalizeBookIdeaOptions = {}
): BookIdeaNormalization {
  const source = asRecord(raw) ?? {};
  const fixes: IdeaFix[] = [];
  const warnings: string[] = [];

  // Тип: книга / рассказ / сборник; всё незнакомое — книга (нормализация одна,
  // в профиле типа произведения).
  const kind: BookKind = normalizeBookKind(asString(source.kind).trim().toLowerCase());

  // Название читаем рано: им же называется профиль стиля.
  const title = plainText(source.title, LIMITS.title);

  // Профиль стиля v5: строгая схема, битый — отбрасываем целиком.
  const style = normalizeIdeaStyle(source.style, title);
  if (!style && source.style && typeof source.style === 'object') {
    fixes.push({ kind: 'style' });
  }

  // Жанры: канон + отсечение по списку + лимит композера.
  const knownLower = options.knownGenres?.length
    ? new Set(options.knownGenres.map(genre => genre.toLowerCase()))
    : null;
  const genres: string[] = [];
  const seenGenres = new Set<string>();
  const excessGenres: string[] = [];
  for (const rawGenre of toList(source.genres)) {
    const text = asString(rawGenre).trim();
    if (!text) continue;
    const canonical = canonicalizeGenre(text, { silent: true });
    if (!canonical) continue;
    const key = canonical.toLowerCase();
    if (knownLower && !knownLower.has(key)) {
      fixes.push({ kind: 'genre', from: text, to: null });
      continue;
    }
    if (seenGenres.has(key)) continue;
    seenGenres.add(key);
    if (canonical !== text) fixes.push({ kind: 'genre', from: text, to: canonical });
    genres.push(canonical);
  }
  if (genres.length > BOOK_IDEA_GENRES_MAX) {
    excessGenres.push(...genres.splice(BOOK_IDEA_GENRES_MAX));
    fixes.push({ kind: 'genreLimit', tags: excessGenres });
  }
  if (genres.length === 0) {
    warnings.push('В ответе нет жанров из списка — выберите их вручную на шаге «Идея и стиль».');
  }

  // Возрастная категория: неизвестное значение — «взрослая».
  const rawAge = asString(source.age).trim();
  const age = resolveAge(rawAge) ?? 'adult';
  if (rawAge && resolveAge(rawAge) === null) fixes.push({ kind: 'age', from: rawAge, to: age });

  // Число глав: дефолт, если не задано; иначе границы типа произведения
  // (у сборника — 24 рассказа × 2 главы, у рассказа — 3).
  const profile = workTypeProfile(kind);
  const maxChapters = profile.perKindLimits.maxChapters;
  const rawCount = Math.round(toNumber(source.chapterCount));
  const chapterCount = Math.min(maxChapters, Math.max(1, rawCount > 0 ? rawCount : DEFAULT_TARGET_CHAPTER_COUNT));
  if (rawCount > 0 && chapterCount !== rawCount) {
    fixes.push({
      kind: 'chapters',
      from: rawCount,
      to: chapterCount,
      reason: kind === 'story' ? 'story' : 'limit',
    });
  }

  // Объём главы: `min` и `max` меняются местами, а не отбрасываются.
  const fallbackRange = profile.defaults.chapterWordRange;
  const rawMin = Math.round(toNumber(source.chapterWordMin));
  const rawMax = Math.round(toNumber(source.chapterWordMax));
  let chapterWordRange: ChapterWordRange;
  if (rawMin > 0 && rawMax > 0) {
    let min = clampWords(rawMin);
    let max = clampWords(rawMax);
    if (min > max) [min, max] = [max, min];
    if (min === max) max = Math.min(CHAPTER_WORD_MAX, min + 100);
    chapterWordRange = { min, max };
    if (min !== rawMin || max !== rawMax) {
      fixes.push({ kind: 'wordRange', from: { min: rawMin, max: rawMax }, to: chapterWordRange });
    }
  } else {
    chapterWordRange = { ...fallbackRange };
    if (rawMin > 0 || rawMax > 0) {
      fixes.push({
        kind: 'wordRange',
        from: { min: rawMin, max: rawMax },
        to: chapterWordRange,
      });
    }
  }

  // Контент-предупреждения: только теги из фиксированного списка.
  const tagByLower = new Map(CONTENT_WARNING_TAGS.map(tag => [tag.toLowerCase(), tag]));
  const contentWarnings: string[] = [];
  const droppedTags: string[] = [];
  for (const rawTag of toList(source.contentWarnings)) {
    const text = asString(rawTag).trim();
    if (!text) continue;
    const tag = tagByLower.get(text.toLowerCase());
    if (!tag) {
      droppedTags.push(text);
      continue;
    }
    if (!contentWarnings.includes(tag)) contentWarnings.push(tag);
  }
  if (droppedTags.length > 0) fixes.push({ kind: 'warnings', tags: droppedTags });

  // Замысел: тот же ответ, что принёс идею. Разделы нормализуются как текст и
  // списки; пустой замысел не появляется вообще.
  const brief = normalizeIdeaBrief(source.brief);

  const logline = plainText(source.logline, LIMITS.logline);
  const synopsis = asString(source.synopsis).trim().slice(0, LIMITS.synopsis);
  if (!title) warnings.push('Модель не предложила название — впишите его на шаге «Идея и стиль».');
  if (!logline && !synopsis) warnings.push('В ответе нет логлайна и синопсиса — идею придётся дописать.');

  return {
    value: {
      title,
      kind,
      logline,
      synopsis,
      genres,
      age,
      tone: plainText(source.tone, LIMITS.tone),
      chapterCount,
      chapterWordRange,
      contentWarnings,
      style: style ?? undefined,
      brief: brief ?? undefined,
    },
    fixes,
    warnings,
  };
}


/** Диапазон для чипа исправления: `800–1600`. */
function formatRange(range: ChapterWordRange): string {
  return `${range.min}–${range.max}`;
}

/**
 * Человекочитаемые подписи исправлений — их показывает блок «Поправлено для
 * совместимости». Формулировки короткие: чип живёт в одну строку.
 */
export function describeIdeaFixes(fixes: readonly IdeaFix[]): string[] {
  return fixes.map(fix => {
    switch (fix.kind) {
      case 'chapters':
        return fix.reason === 'story'
          ? `Глав: ${fix.from} → ${fix.to} (рассказ)`
          : `Глав: ${fix.from} → ${fix.to} (предел книги)`;
      case 'wordRange':
        return `Объём главы: ${formatRange(fix.from)} → ${formatRange(fix.to)}`;
      case 'genre':
        return fix.to
          ? `Жанр «${fix.from}» → «${fix.to}»`
          : `Жанр «${fix.from}» убран: его нет в списке`;
      case 'genreLimit':
        return `Убраны лишние жанры: ${fix.tags.map(tag => `«${tag}»`).join(', ')}`;
      case 'age':
        return `Аудитория: «${fix.from}» → «${TARGET_AUDIENCE_AGE_LABELS[fix.to]}»`;
      case 'warnings':
        return `Убраны незнакомые предупреждения: ${fix.tags.map(tag => `«${tag}»`).join(', ')}`;
      case 'style':
        return 'Стиль отброшен: не совпал со схемой';
    }
    return '';
  });
}
