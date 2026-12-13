import { z } from 'zod';
import { enumOf, optionalEnumOf, optionalNumber, stringArray } from './schemaCoercion';
import { AUDIENCE_AGES, tolerateString } from './schemaCommon';

/**
 * Ответ мета-агента «Идея книги»: идея для мастера настройки.
 *
 * Схема намеренно терпимая: строки приводятся, списки читаются из строки через
 * разделители, числа — из строки. Финальную согласованность (жанры из списка,
 * границы объёма, теги предупреждений) наводит `normalizeBookIdea` — здесь важно
 * не потерять ответ целиком, а не отклонить его.
 */
export const BookIdeaResultSchema = z.object({
  title: tolerateString(''),
  kind: enumOf(['book', 'story', 'collection'] as const, 'book'),
  logline: tolerateString(''),
  synopsis: tolerateString(''),
  genres: stringArray(),
  age: optionalEnumOf(AUDIENCE_AGES),
  tone: tolerateString(''),
  chapterCount: optionalNumber(),
  chapterWordMin: optionalNumber(),
  chapterWordMax: optionalNumber(),
  contentWarnings: stringArray(),
  /**
   * Замысел приходит тем же ответом, что и идея: конфликт, арка, финал,
   * повороты, крючки, персонажи и локации. Поля необязательные — старые
   * ответы (и ответы чата без замысла) читаются как раньше, без группы
   * «Замысел» в превью. Согласованность разделов и `raw` собирает
   * `normalizeBookIdea`.
   */
  brief: z
    .object({
      conflict: tolerateString('').optional(),
      mechanism: tolerateString('').optional(),
      rules: tolerateString('').optional(),
      cost: tolerateString('').optional(),
      game: tolerateString('').optional(),
      arc: tolerateString('').optional(),
      finale: tolerateString('').optional(),
      turningPoints: stringArray().optional(),
      hooks: stringArray().optional(),
      characters: stringArray().optional(),
      locations: stringArray().optional(),
    })
    .optional(),
  /**
   * Профиль стиля v5 приходит в том же ответе. Здесь он читается **терпимо**
   * (объект как есть): строгую проверку делает `normalizeBookIdea` через
   * `AuthorStyleV5Schema`. Битый стиль не должен ронять всю идею — он просто
   * отбрасывается с пометкой в `fixes`.
   */
  style: z.record(z.string(), z.unknown()).optional(),
});

export type InferredBookIdeaResult = z.infer<typeof BookIdeaResultSchema>;
