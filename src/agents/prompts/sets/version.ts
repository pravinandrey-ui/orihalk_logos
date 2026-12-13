/**
 * Версии наборов промптов.
 *
 * `base` — версия существующих дефолтов (`DEFAULT_PROMPTS_VERSION`), она же
 * версия в README. У каждого набора своя версия: правка его текстов бампает
 * только её. Отпечатки наборов лежат отдельными файлами
 * (`promptFingerprint.baseline.json`, `promptSetFingerprint.<setId>.json`),
 * поэтому правка одного набора не «двигает» страж другого.
 *
 * Жанровые наборы стартуют с 1 — они появились целиком.
 */
import type { PromptSetId } from './types';
import { DEFAULT_PROMPTS_VERSION } from '../version';

export const PROMPT_SET_VERSIONS: Record<PromptSetId, number> = {
  base: DEFAULT_PROMPTS_VERSION,
  // 13 — «Придумать с ИИ» для сборника: механизм, правила, цена и игра.
  collection: 13,
  // 3 → 4: единая сенсорная формулировка и язык вывода; версия поднимается у
  // всех наборов, потому что текст собирает общий composer.
  // 2 → 3 (итерация 177): критик всех жанровых наборов собирается одним
  // composer'ом (`sets/shared/genreCritic.ts` + `CRITIC_FORMAT_BLOCK`), поэтому
  // одна правка — поле `planCompliance` и упоминание блока «[ПЛАН ГЛАВЫ]» —
  // меняет текст сразу у всех наборов, и версии поднимаются вместе с ней.
  darkFantasy: 4,
  epicFantasy: 4,
  urbanFantasy: 4,
  hardSciFi: 4,
  spaceOpera: 4,
  cyberpunk: 4,
  postApocalypse: 4,
  litRPG: 4,
  detective: 4,
  thriller: 4,
  horror: 4,
  romance: 4,
  historical: 4,
  easternFantasy: 4,
  ya: 4,
  children: 1,
  military: 1,
  hopepunk: 1,
};
