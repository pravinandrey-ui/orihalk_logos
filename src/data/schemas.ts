import { z } from 'zod';
import { canonicalizeGenres, canonicalizeTechniques } from './genreAliases';

/**
 * Схемы пресетов и стилевых профилей — «чистый v5».
 *
 * Профиль один для всех носителей манеры: жанрового пресета, своего пресета из
 * Библиотеки и ответа модели. Поля фиксированы: операторы стиля, образец
 * (`sampleQuote`) и `antiPatterns`. Исторический v4 (плоские жанры +
 * `style_description`) не поддерживается — старые записи в v5 переводились при
 * переносе, а правки пользователя живут в оверлее Библиотеки
 * (`src/utils/catalogOverlay.ts`).
 */

/** Источник образца стиля: определяет, можно ли воспроизводить текст дословно. */
export const QuoteSourceSchema = z.enum(['public-domain', 'user-provided', 'paraphrase']);
export type QuoteSource = z.infer<typeof QuoteSourceSchema>;

/** Темп повествования — один из четырёх фиксированных операторов. */
export const TempoSchema = z.enum(['быстрый', 'средний', 'медленный', 'переменный']);
export type Tempo = z.infer<typeof TempoSchema>;

/** Жанровая разбивка профиля: основной жанр, рынок и ремесленные приёмы. */
const ProfileGenresSchema = z.object({
  primary: z.string().min(1),
  market: z.array(z.string()).transform(list => canonicalizeGenres(list)),
  techniques: z.array(z.string()).transform(canonicalizeTechniques),
});
export type ProfileGenres = z.infer<typeof ProfileGenresSchema>;

/**
 * Операторы стиля — ядро v5-профиля. Переиспользуются и авторами, и
 * переиспользуемыми стилевыми пресетами Библиотеки: пресет — это ровно такой же
 * набор операторов, но без привязки к конкретному писателю.
 */
const StyleOperatorsSchema = z
  .object({
    syntax: z.string().min(1),
    lexicon: z.string().min(1),
    metaphor: z.string().min(1),
    tempo: TempoSchema,
    pov: z.string().min(1),
    tonality: z.string().min(1),
    /** Образец стиля; для копирайтных авторов — пересказ (paraphrase). */
    sampleQuote: z.string().max(500).optional(),
    quoteSource: QuoteSourceSchema.optional(),
    /** Чего избегать — 3–5 пунктов, чтобы не раздувать промпт. */
    antiPatterns: z.array(z.string()).min(1).max(5),
  })
  .refine(s => !s.sampleQuote || !!s.quoteSource, {
    message: 'quoteSource обязателен, если задан sampleQuote',
    path: ['quoteSource'],
  });
export type StyleOperators = z.infer<typeof StyleOperatorsSchema>;

/** Профиль автора (v5): структурные жанры и операторы стиля. */
export const AuthorStyleV5Schema = z.object({
  rank: z.number().int().positive(),
  name: z.string().min(1),
  genres: ProfileGenresSchema,
  style: StyleOperatorsSchema,
  notable_works: z.array(z.string()),
});
export type AuthorStyleV5 = z.infer<typeof AuthorStyleV5Schema>;

/** Единственный формат профиля каталога. */
export const AuthorStyleProfileSchema = AuthorStyleV5Schema;
export type AuthorStyleProfile = z.infer<typeof AuthorStyleProfileSchema>;

/**
 * Переиспользуемый стилевой пресет Библиотеки: именованный набор операторов без
 * привязки к автору. В селекторе стиля применяется к книге как синтетический
 * профиль (см. `syntheticProfileFromPreset`).
 */
export const AuthorStylePresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Подсказка-жанр: попадает в жанровые чипы и в синтетический профиль. */
  genre: z.string().optional(),
  style: StyleOperatorsSchema,
});
export type AuthorStylePreset = z.infer<typeof AuthorStylePresetSchema>;

